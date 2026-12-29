use std::collections::HashSet;

use sqlx::{SqliteConnection, SqlitePool};
use uuid::Uuid;

use crate::{
    models::{
        auth::{AuthSessionStore, AuthenticatedUser},
        purchases::{PurchaseDetails, PurchaseRecord, PurchaseRequest, PurchaseResult},
    },
    repositories::purchases as purchase_repository,
    services::auth::authorize,
};

pub async fn list_purchases(
    pool: &SqlitePool,
    sessions: &AuthSessionStore,
    session_token: &str,
    search: &str,
) -> Result<Vec<PurchaseRecord>, String> {
    authorize(pool, sessions, session_token, "purchases:manage").await?;
    purchase_repository::list_purchases(pool, search).await
}

pub async fn get_purchase(
    pool: &SqlitePool,
    sessions: &AuthSessionStore,
    session_token: &str,
    purchase_id: &str,
) -> Result<PurchaseDetails, String> {
    authorize(pool, sessions, session_token, "purchases:manage").await?;
    if purchase_id.trim().is_empty() {
        return Err("El identificador de la compra no es válido.".to_owned());
    }
    purchase_repository::find_purchase(pool, purchase_id)
        .await?
        .ok_or_else(|| "No se encontró la compra.".to_owned())
}

pub async fn receive_purchase(
    pool: &SqlitePool,
    sessions: &AuthSessionStore,
    session_token: &str,
    request: PurchaseRequest,
) -> Result<PurchaseResult, String> {
    let user = authorize(pool, sessions, session_token, "purchases:manage").await?;
    let request = validate_request(request)?;
    let request_payload =
        serde_json::to_string(&request).map_err(|_| "No se pudo validar la compra.".to_owned())?;
    if let Some(result) =
        existing_result(pool, &request.idempotency_key, &user, &request_payload).await?
    {
        return Ok(result);
    }

    let calculated_lines = calculate_lines(&request)?;
    let subtotal_cents = calculated_lines.iter().try_fold(0_i64, |total, line| {
        total
            .checked_add(line.line_total_cents)
            .ok_or_else(|| "El total de la compra excede el límite permitido.".to_owned())
    })?;
    let purchase_id = Uuid::new_v4().to_string();
    let mut transaction = pool
        .begin()
        .await
        .map_err(|_| "No se pudo iniciar la recepción de la compra.".to_owned())?;

    if let Some((existing_id, existing_user, existing_payload)) =
        sqlx::query_as::<_, (String, String, String)>(
            "SELECT id, user_id, request_payload FROM purchases WHERE idempotency_key = ?",
        )
        .bind(&request.idempotency_key)
        .fetch_optional(&mut *transaction)
        .await
        .map_err(|_| "No se pudo comprobar la clave de la compra.".to_owned())?
    {
        transaction
            .commit()
            .await
            .map_err(|_| "No se pudo comprobar la compra existente.".to_owned())?;
        return repeat_result(
            pool,
            &existing_id,
            &existing_user,
            &existing_payload,
            &user,
            &request_payload,
        )
        .await;
    }

    let tracking_enabled: bool =
        sqlx::query_scalar("SELECT tracking_enabled FROM inventory_settings WHERE id = 'default'")
            .fetch_optional(&mut *transaction)
            .await
            .map_err(|_| "No se pudo consultar la configuración de inventario.".to_owned())?
            .ok_or_else(|| "Falta completar la configuración inicial.".to_owned())?;
    if !tracking_enabled {
        return Err(
            "Activa el seguimiento de inventario para recibir compras y actualizar existencias."
                .to_owned(),
        );
    }
    if let Some(supplier_id) = &request.supplier_id {
        let supplier_is_active: bool =
            sqlx::query_scalar("SELECT active FROM suppliers WHERE id = ?")
                .bind(supplier_id)
                .fetch_optional(&mut *transaction)
                .await
                .map_err(|_| "No se pudo validar el proveedor.".to_owned())?
                .ok_or_else(|| "El proveedor no existe o está inactivo.".to_owned())?;
        if !supplier_is_active {
            return Err("El proveedor no existe o está inactivo.".to_owned());
        }
    }

    for item in &request.items {
        let product_exists: bool = sqlx::query_scalar(
            "SELECT EXISTS (SELECT 1 FROM products JOIN inventory ON inventory.product_id = products.id \
             WHERE products.id = ? AND products.active = 1)",
        )
        .bind(&item.product_id)
        .fetch_one(&mut *transaction)
        .await
        .map_err(|_| "No se pudo validar un producto de la compra.".to_owned())?;
        if !product_exists {
            return Err(
                "Un producto de la compra no existe, está inactivo o no tiene inventario."
                    .to_owned(),
            );
        }
    }

    sqlx::query(
        "INSERT INTO purchases (id, supplier_id, user_id, status, subtotal_cents, total_cents, notes, idempotency_key, request_payload) \
         VALUES (?, ?, ?, 'received', ?, ?, ?, ?, ?)",
    )
    .bind(&purchase_id)
    .bind(&request.supplier_id)
    .bind(&user.id)
    .bind(subtotal_cents)
    .bind(subtotal_cents)
    .bind(&request.notes)
    .bind(&request.idempotency_key)
    .bind(&request_payload)
    .execute(&mut *transaction)
    .await
    .map_err(|_| "No se pudo guardar la compra; comprueba si la solicitud ya fue recibida.".to_owned())?;

    for line in calculated_lines {
        let item_id = Uuid::new_v4().to_string();
        sqlx::query(
            "INSERT INTO purchase_items (id, purchase_id, product_id, quantity, unit_cost_cents, line_total_cents) \
             VALUES (?, ?, ?, ?, ?, ?)",
        )
        .bind(&item_id)
        .bind(&purchase_id)
        .bind(&line.product_id)
        .bind(line.quantity)
        .bind(line.unit_cost_cents)
        .bind(line.line_total_cents)
        .execute(&mut *transaction)
        .await
        .map_err(|_| "No se pudo guardar un producto de la compra.".to_owned())?;

        let update = sqlx::query(
            "UPDATE inventory SET quantity = quantity + ?, updated_at = CURRENT_TIMESTAMP \
             WHERE product_id = ?",
        )
        .bind(line.quantity)
        .bind(&line.product_id)
        .execute(&mut *transaction)
        .await
        .map_err(|_| "No se pudo actualizar la existencia recibida.".to_owned())?;
        if update.rows_affected() != 1 {
            return Err("No se encontró el inventario de un producto recibido.".to_owned());
        }
        sqlx::query(
            "UPDATE products SET cost_cents = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
        )
        .bind(line.unit_cost_cents)
        .bind(&line.product_id)
        .execute(&mut *transaction)
        .await
        .map_err(|_| "No se pudo actualizar el costo del producto.".to_owned())?;
        sqlx::query(
            "INSERT INTO inventory_movements \
             (id, product_id, user_id, movement_type, quantity, unit_cost_cents, reference_type, reference_id, notes) \
             VALUES (?, ?, ?, 'purchase', ?, ?, 'purchase', ?, ?)",
        )
        .bind(Uuid::new_v4().to_string())
        .bind(&line.product_id)
        .bind(&user.id)
        .bind(line.quantity)
        .bind(line.unit_cost_cents)
        .bind(&purchase_id)
        .bind(&request.notes)
        .execute(&mut *transaction)
        .await
        .map_err(|_| "No se pudo registrar la entrada de inventario de la compra.".to_owned())?;
    }
    record_audit(&mut transaction, &user, &purchase_id).await?;
    transaction
        .commit()
        .await
        .map_err(|_| "No se pudo confirmar la recepción de la compra.".to_owned())?;

    purchase_repository::as_result(pool, &purchase_id).await
}

async fn existing_result(
    pool: &SqlitePool,
    idempotency_key: &str,
    user: &AuthenticatedUser,
    request_payload: &str,
) -> Result<Option<PurchaseResult>, String> {
    let Some((purchase_id, existing_user, existing_payload)) =
        purchase_repository::find_by_idempotency_key(pool, idempotency_key).await?
    else {
        return Ok(None);
    };
    Ok(Some(
        repeat_result(
            pool,
            &purchase_id,
            &existing_user,
            &existing_payload,
            user,
            request_payload,
        )
        .await?,
    ))
}

async fn repeat_result(
    pool: &SqlitePool,
    purchase_id: &str,
    existing_user_id: &str,
    existing_payload: &str,
    user: &AuthenticatedUser,
    request_payload: &str,
) -> Result<PurchaseResult, String> {
    if existing_user_id != user.id || existing_payload != request_payload {
        return Err("La clave de compra ya se utilizó con otros datos.".to_owned());
    }
    purchase_repository::as_result(pool, purchase_id).await
}

struct CalculatedLine {
    product_id: String,
    quantity: f64,
    unit_cost_cents: i64,
    line_total_cents: i64,
}

fn calculate_lines(request: &PurchaseRequest) -> Result<Vec<CalculatedLine>, String> {
    request
        .items
        .iter()
        .map(|item| {
            let scaled_quantity = (item.quantity * 10_000.0).round();
            let scaled_quantity_i64 = scaled_quantity as i64;
            let extended_cents = scaled_quantity_i64
                .checked_mul(item.unit_cost_cents)
                .and_then(|extended| extended.checked_add(5_000))
                .ok_or_else(|| {
                    "El importe de un producto excede el límite permitido.".to_owned()
                })?
                / 10_000;
            Ok(CalculatedLine {
                product_id: item.product_id.clone(),
                quantity: item.quantity,
                unit_cost_cents: item.unit_cost_cents,
                line_total_cents: extended_cents,
            })
        })
        .collect()
}

fn validate_request(mut request: PurchaseRequest) -> Result<PurchaseRequest, String> {
    if !(16..=64).contains(&request.idempotency_key.len())
        || !request
            .idempotency_key
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-')
    {
        return Err("La clave de compra no es válida.".to_owned());
    }
    if request.items.is_empty() || request.items.len() > 100 {
        return Err("La compra debe incluir entre 1 y 100 productos.".to_owned());
    }
    request.supplier_id = request.supplier_id.and_then(|id| {
        let id = id.trim().to_owned();
        (!id.is_empty()).then_some(id)
    });
    if request
        .supplier_id
        .as_deref()
        .is_some_and(|supplier_id| supplier_id.len() > 64)
    {
        return Err("El proveedor seleccionado no es válido.".to_owned());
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
    let mut product_ids = HashSet::with_capacity(request.items.len());
    for item in &mut request.items {
        item.product_id = item.product_id.trim().to_owned();
        if item.product_id.is_empty() || item.product_id.len() > 64 {
            return Err("Un producto seleccionado no es válido.".to_owned());
        }
        if !product_ids.insert(item.product_id.clone()) {
            return Err("Agrega cada producto una sola vez y modifica su cantidad.".to_owned());
        }
        if !item.quantity.is_finite() || item.quantity <= 0.0 || item.quantity > 1_000_000.0 {
            return Err("Cada cantidad debe ser mayor que cero y no exceder 1,000,000.".to_owned());
        }
        let scaled_quantity = item.quantity * 10_000.0;
        if (scaled_quantity - scaled_quantity.round()).abs() > 0.000_001 {
            return Err("Las cantidades admiten hasta cuatro decimales.".to_owned());
        }
        if !(0..=100_000_000).contains(&item.unit_cost_cents) {
            return Err("El costo unitario debe estar entre $0 y $1,000,000.00.".to_owned());
        }
    }
    Ok(request)
}

async fn record_audit(
    connection: &mut SqliteConnection,
    user: &AuthenticatedUser,
    purchase_id: &str,
) -> Result<(), String> {
    sqlx::query(
        "INSERT INTO audit_log (id, user_id, action, entity_type, entity_id) \
         VALUES (?, ?, 'purchase.received', 'purchase', ?)",
    )
    .bind(Uuid::new_v4().to_string())
    .bind(&user.id)
    .bind(purchase_id)
    .execute(connection)
    .await
    .map_err(|_| "No se pudo registrar la auditoría de la compra.".to_owned())?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::purchases::{PurchaseItemRequest, PurchaseRequest};

    fn request(quantity: f64, unit_cost_cents: i64) -> PurchaseRequest {
        PurchaseRequest {
            idempotency_key: "purchase-request-key-0001".to_owned(),
            supplier_id: Some(" supplier-1 ".to_owned()),
            notes: Some("  recepción  ".to_owned()),
            items: vec![PurchaseItemRequest {
                product_id: " product-1 ".to_owned(),
                quantity,
                unit_cost_cents,
            }],
        }
    }

    #[test]
    fn purchase_validation_normalizes_and_rejects_invalid_lines() {
        let normalized = validate_request(request(1.2345, 2500)).unwrap();
        assert_eq!(normalized.items[0].product_id, "product-1");
        assert_eq!(normalized.supplier_id.as_deref(), Some("supplier-1"));
        assert_eq!(normalized.notes.as_deref(), Some("recepción"));
        let lines = calculate_lines(&normalized).unwrap();
        assert_eq!(lines[0].line_total_cents, 3086);
        assert!(validate_request(request(0.0, 2500)).is_err());
        assert!(validate_request(request(1.00001, 2500)).is_err());
        assert!(validate_request(request(1.0, -1)).is_err());
    }
}
