use sqlx::{Row, SqliteConnection, SqlitePool};
use uuid::Uuid;

use crate::{
    models::{
        auth::{AuthSessionStore, AuthenticatedUser},
        inventory::{InventoryAdjustmentRequest, InventoryAdjustmentResult},
    },
    repositories::inventory as inventory_repository,
    services::auth::authorize,
};

pub async fn list_movements(
    pool: &SqlitePool,
    sessions: &AuthSessionStore,
    session_token: &str,
    search: &str,
) -> Result<Vec<crate::models::inventory::InventoryMovementRecord>, String> {
    authorize(pool, sessions, session_token, "inventory:manage").await?;
    inventory_repository::list_movements(pool, search).await
}

pub async fn adjust_inventory(
    pool: &SqlitePool,
    sessions: &AuthSessionStore,
    session_token: &str,
    request: InventoryAdjustmentRequest,
) -> Result<InventoryAdjustmentResult, String> {
    let user = authorize(pool, sessions, session_token, "inventory:manage").await?;
    let request = validate_request(request)?;
    let request_payload = serde_json::to_string(&request)
        .map_err(|_| "No se pudo validar el ajuste de inventario.".to_owned())?;

    if let Some((existing_user_id, existing_payload, movement)) =
        inventory_repository::find_movement_by_key(pool, &request.idempotency_key).await?
    {
        if existing_user_id != user.id || existing_payload != request_payload {
            return Err("La clave del ajuste ya se usó con otros datos.".to_owned());
        }
        return current_result(pool, movement).await;
    }

    let mut transaction = pool
        .begin()
        .await
        .map_err(|_| "No se pudo iniciar el ajuste de inventario.".to_owned())?;
    let tracking_enabled: bool =
        sqlx::query_scalar("SELECT tracking_enabled FROM inventory_settings WHERE id = 'default'")
            .fetch_optional(&mut *transaction)
            .await
            .map_err(|_| "No se pudo consultar la configuración del inventario.".to_owned())?
            .ok_or_else(|| "Falta completar la configuración inicial.".to_owned())?;
    if !tracking_enabled {
        return Err(
            "El seguimiento de inventario está desactivado en la configuración.".to_owned(),
        );
    }

    let product = sqlx::query(
        "SELECT products.cost_cents FROM products \
         JOIN inventory ON inventory.product_id = products.id \
         WHERE products.id = ? AND products.active = 1",
    )
    .bind(&request.product_id)
    .fetch_optional(&mut *transaction)
    .await
    .map_err(|_| "No se pudo consultar el producto.".to_owned())?
    .ok_or_else(|| "El producto no existe, está inactivo o no tiene inventario.".to_owned())?;
    let unit_cost_cents: i64 = product
        .try_get("cost_cents")
        .map_err(|_| "No se pudo consultar el costo del producto.".to_owned())?;

    let update = if request.movement_type == "adjustment_in" {
        sqlx::query(
            "UPDATE inventory SET quantity = quantity + ?, updated_at = CURRENT_TIMESTAMP \
             WHERE product_id = ?",
        )
        .bind(request.quantity)
        .bind(&request.product_id)
        .execute(&mut *transaction)
        .await
    } else {
        sqlx::query(
            "UPDATE inventory SET quantity = quantity - ?, updated_at = CURRENT_TIMESTAMP \
             WHERE product_id = ? AND quantity >= ?",
        )
        .bind(request.quantity)
        .bind(&request.product_id)
        .bind(request.quantity)
        .execute(&mut *transaction)
        .await
    }
    .map_err(|_| "No se pudo ajustar la existencia.".to_owned())?;
    if update.rows_affected() != 1 {
        return Err("La salida supera las existencias disponibles.".to_owned());
    }

    let movement_id = Uuid::new_v4().to_string();
    sqlx::query(
        "INSERT INTO inventory_movements \
         (id, product_id, user_id, movement_type, quantity, unit_cost_cents, reference_type, \
          reference_id, notes, idempotency_key, request_payload) \
         VALUES (?, ?, ?, ?, ?, ?, 'adjustment', ?, ?, ?, ?)",
    )
    .bind(&movement_id)
    .bind(&request.product_id)
    .bind(&user.id)
    .bind(&request.movement_type)
    .bind(request.quantity)
    .bind(unit_cost_cents)
    .bind(&movement_id)
    .bind(&request.notes)
    .bind(&request.idempotency_key)
    .bind(&request_payload)
    .execute(&mut *transaction)
    .await
    .map_err(|_| "No se pudo registrar el movimiento de inventario.".to_owned())?;
    record_audit(
        &mut transaction,
        &user,
        &request.movement_type,
        &movement_id,
    )
    .await?;
    transaction
        .commit()
        .await
        .map_err(|_| "No se pudo confirmar el ajuste de inventario.".to_owned())?;

    let movement = inventory_repository::find_movement(pool, &movement_id)
        .await?
        .ok_or_else(|| "El movimiento se guardó, pero no se pudo volver a consultar.".to_owned())?;
    current_result(pool, movement).await
}

async fn current_result(
    pool: &SqlitePool,
    movement: crate::models::inventory::InventoryMovementRecord,
) -> Result<InventoryAdjustmentResult, String> {
    let quantity_on_hand: f64 =
        sqlx::query_scalar("SELECT quantity FROM inventory WHERE product_id = ?")
            .bind(&movement.product_id)
            .fetch_optional(pool)
            .await
            .map_err(|_| "No se pudo consultar la existencia actual.".to_owned())?
            .ok_or_else(|| "No se encontró el inventario del producto.".to_owned())?;
    Ok(InventoryAdjustmentResult {
        movement,
        quantity_on_hand,
    })
}

fn validate_request(
    mut request: InventoryAdjustmentRequest,
) -> Result<InventoryAdjustmentRequest, String> {
    if !(16..=64).contains(&request.idempotency_key.len())
        || !request
            .idempotency_key
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-')
    {
        return Err("La clave del ajuste no es válida.".to_owned());
    }
    if request.product_id.trim().is_empty() {
        return Err("Selecciona un producto válido.".to_owned());
    }
    if request.movement_type != "adjustment_in" && request.movement_type != "adjustment_out" {
        return Err("El tipo de movimiento no es válido.".to_owned());
    }
    if !request.quantity.is_finite() || request.quantity <= 0.0 || request.quantity > 1_000_000.0 {
        return Err("La cantidad debe ser mayor que cero y no exceder 1,000,000.".to_owned());
    }
    let scaled_quantity = request.quantity * 10_000.0;
    if (scaled_quantity - scaled_quantity.round()).abs() > 0.000_001 {
        return Err("Las cantidades admiten hasta cuatro decimales.".to_owned());
    }
    request.notes = request.notes.and_then(|notes| {
        let notes = notes.trim().to_owned();
        (!notes.is_empty()).then_some(notes)
    });
    if request
        .notes
        .as_deref()
        .is_some_and(|notes| notes.chars().count() > 500)
    {
        return Err("Las notas admiten hasta 500 caracteres.".to_owned());
    }
    Ok(request)
}

async fn record_audit(
    connection: &mut SqliteConnection,
    user: &AuthenticatedUser,
    action: &str,
    movement_id: &str,
) -> Result<(), String> {
    sqlx::query(
        "INSERT INTO audit_log (id, user_id, action, entity_type, entity_id) VALUES (?, ?, ?, 'inventory_movement', ?)",
    )
    .bind(Uuid::new_v4().to_string())
    .bind(&user.id)
    .bind(action)
    .bind(movement_id)
    .execute(connection)
    .await
    .map_err(|_| "No se pudo registrar la auditoría del inventario.".to_owned())?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn adjustment_validation_rejects_invalid_quantity_and_keeps_four_decimal_support() {
        let valid = validate_request(InventoryAdjustmentRequest {
            idempotency_key: "inventory-adjustment-0001".to_owned(),
            product_id: "product-1".to_owned(),
            movement_type: "adjustment_in".to_owned(),
            quantity: 1.2345,
            notes: Some("  recepción  ".to_owned()),
        })
        .unwrap();
        assert_eq!(valid.notes.as_deref(), Some("recepción"));
        assert!(
            validate_request(InventoryAdjustmentRequest {
                idempotency_key: "inventory-adjustment-0002".to_owned(),
                product_id: "product-1".to_owned(),
                movement_type: "adjustment_out".to_owned(),
                quantity: 0.0,
                notes: None,
            })
            .is_err()
        );
    }
}
