use sqlx::{Row, SqlitePool, sqlite::SqliteRow};

use crate::models::inventory::InventoryMovementRecord;

pub async fn list_movements(
    pool: &SqlitePool,
    search: &str,
) -> Result<Vec<InventoryMovementRecord>, String> {
    let search = search.trim();
    let rows = sqlx::query(
        "SELECT inventory_movements.id, inventory_movements.product_id, products.name AS product_name, \
         products.sku, inventory_movements.movement_type, inventory_movements.quantity, \
         inventory_movements.unit_cost_cents, inventory_movements.notes, users.display_name AS user_name, \
         inventory_movements.created_at FROM inventory_movements \
         JOIN products ON products.id = inventory_movements.product_id \
         LEFT JOIN users ON users.id = inventory_movements.user_id \
         WHERE (? = '' OR products.name LIKE '%' || ? || '%' COLLATE NOCASE \
              OR products.sku LIKE '%' || ? || '%' COLLATE NOCASE \
              OR inventory_movements.notes LIKE '%' || ? || '%' COLLATE NOCASE) \
         ORDER BY inventory_movements.created_at DESC, inventory_movements.rowid DESC LIMIT 200",
    )
    .bind(search)
    .bind(search)
    .bind(search)
    .bind(search)
    .fetch_all(pool)
    .await
    .map_err(|_| "No se pudo consultar el historial de inventario.".to_owned())?;
    rows.into_iter().map(row_to_movement).collect()
}

pub async fn find_movement_by_key(
    pool: &SqlitePool,
    idempotency_key: &str,
) -> Result<Option<(String, String, InventoryMovementRecord)>, String> {
    let row = sqlx::query(
        "SELECT inventory_movements.user_id, inventory_movements.request_payload, \
         inventory_movements.id, inventory_movements.product_id, products.name AS product_name, \
         products.sku, inventory_movements.movement_type, inventory_movements.quantity, \
         inventory_movements.unit_cost_cents, inventory_movements.notes, users.display_name AS user_name, \
         inventory_movements.created_at FROM inventory_movements \
         JOIN products ON products.id = inventory_movements.product_id \
         LEFT JOIN users ON users.id = inventory_movements.user_id \
         WHERE inventory_movements.idempotency_key = ?",
    )
    .bind(idempotency_key)
    .fetch_optional(pool)
    .await
    .map_err(|_| "No se pudo comprobar la clave del ajuste.".to_owned())?;
    row.map(|row| {
        Ok((
            get(&row, "user_id")?,
            get(&row, "request_payload")?,
            row_to_movement(row)?,
        ))
    })
    .transpose()
}

pub async fn find_movement(
    pool: &SqlitePool,
    movement_id: &str,
) -> Result<Option<InventoryMovementRecord>, String> {
    let row = sqlx::query(
        "SELECT inventory_movements.id, inventory_movements.product_id, products.name AS product_name, \
         products.sku, inventory_movements.movement_type, inventory_movements.quantity, \
         inventory_movements.unit_cost_cents, inventory_movements.notes, users.display_name AS user_name, \
         inventory_movements.created_at FROM inventory_movements \
         JOIN products ON products.id = inventory_movements.product_id \
         LEFT JOIN users ON users.id = inventory_movements.user_id WHERE inventory_movements.id = ?",
    )
    .bind(movement_id)
    .fetch_optional(pool)
    .await
    .map_err(|_| "No se pudo consultar el movimiento de inventario.".to_owned())?;
    row.map(row_to_movement).transpose()
}

fn row_to_movement(row: SqliteRow) -> Result<InventoryMovementRecord, String> {
    Ok(InventoryMovementRecord {
        id: get(&row, "id")?,
        product_id: get(&row, "product_id")?,
        product_name: get(&row, "product_name")?,
        sku: get(&row, "sku")?,
        movement_type: get(&row, "movement_type")?,
        quantity: get(&row, "quantity")?,
        unit_cost_cents: get(&row, "unit_cost_cents")?,
        notes: get(&row, "notes")?,
        user_name: get(&row, "user_name")?,
        created_at: get(&row, "created_at")?,
    })
}

fn get<T>(row: &SqliteRow, column: &str) -> Result<T, String>
where
    for<'r> T: sqlx::Decode<'r, sqlx::Sqlite> + sqlx::Type<sqlx::Sqlite>,
{
    row.try_get(column)
        .map_err(|_| "No se pudo leer el movimiento de inventario.".to_owned())
}
