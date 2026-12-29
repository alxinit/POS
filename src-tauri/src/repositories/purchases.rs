use sqlx::{Row, SqlitePool, sqlite::SqliteRow};

use crate::models::purchases::{
    PurchaseDetails, PurchaseItemRecord, PurchaseRecord, PurchaseResult,
};

pub async fn list_purchases(
    pool: &SqlitePool,
    search: &str,
) -> Result<Vec<PurchaseRecord>, String> {
    let search = search.trim();
    let rows = sqlx::query(
        "SELECT purchases.id, purchases.supplier_id, suppliers.name AS supplier_name, \
         users.display_name AS user_name, purchases.status, purchases.subtotal_cents, \
         purchases.total_cents, purchases.notes, purchases.created_at, \
         (SELECT COUNT(*) FROM purchase_items WHERE purchase_items.purchase_id = purchases.id) AS item_count \
         FROM purchases LEFT JOIN suppliers ON suppliers.id = purchases.supplier_id \
         JOIN users ON users.id = purchases.user_id \
         WHERE (? = '' OR COALESCE(suppliers.name, '') LIKE '%' || ? || '%' COLLATE NOCASE \
              OR purchases.notes LIKE '%' || ? || '%' COLLATE NOCASE \
              OR EXISTS (SELECT 1 FROM purchase_items \
                         JOIN products ON products.id = purchase_items.product_id \
                         WHERE purchase_items.purchase_id = purchases.id \
                         AND (products.name LIKE '%' || ? || '%' COLLATE NOCASE \
                              OR products.sku LIKE '%' || ? || '%' COLLATE NOCASE))) \
         ORDER BY purchases.created_at DESC, purchases.id DESC LIMIT 200",
    )
    .bind(search)
    .bind(search)
    .bind(search)
    .bind(search)
    .bind(search)
    .fetch_all(pool)
    .await
    .map_err(|_| "No se pudo consultar el historial de compras.".to_owned())?;
    rows.into_iter().map(row_to_purchase).collect()
}

pub async fn find_purchase(
    pool: &SqlitePool,
    purchase_id: &str,
) -> Result<Option<PurchaseDetails>, String> {
    let row = sqlx::query(
        "SELECT purchases.id, purchases.supplier_id, suppliers.name AS supplier_name, \
         users.display_name AS user_name, purchases.status, purchases.subtotal_cents, \
         purchases.total_cents, purchases.notes, purchases.created_at, \
         (SELECT COUNT(*) FROM purchase_items WHERE purchase_items.purchase_id = purchases.id) AS item_count \
         FROM purchases LEFT JOIN suppliers ON suppliers.id = purchases.supplier_id \
         JOIN users ON users.id = purchases.user_id WHERE purchases.id = ?",
    )
    .bind(purchase_id)
    .fetch_optional(pool)
    .await
    .map_err(|_| "No se pudo consultar la compra.".to_owned())?;
    let Some(row) = row else {
        return Ok(None);
    };
    let purchase = row_to_purchase(row)?;
    let rows = sqlx::query(
        "SELECT purchase_items.id, purchase_items.product_id, products.name AS product_name, \
         products.sku, purchase_items.quantity, purchase_items.unit_cost_cents, \
         purchase_items.line_total_cents FROM purchase_items \
         JOIN products ON products.id = purchase_items.product_id \
         WHERE purchase_items.purchase_id = ? ORDER BY products.name COLLATE NOCASE",
    )
    .bind(purchase_id)
    .fetch_all(pool)
    .await
    .map_err(|_| "No se pudieron consultar los productos de la compra.".to_owned())?;
    let items = rows
        .into_iter()
        .map(row_to_item)
        .collect::<Result<_, _>>()?;
    Ok(Some(PurchaseDetails { purchase, items }))
}

pub async fn find_by_idempotency_key(
    pool: &SqlitePool,
    idempotency_key: &str,
) -> Result<Option<(String, String, String)>, String> {
    sqlx::query("SELECT id, user_id, request_payload FROM purchases WHERE idempotency_key = ?")
        .bind(idempotency_key)
        .fetch_optional(pool)
        .await
        .map_err(|_| "No se pudo comprobar la clave de la compra.".to_owned())?
        .map(|row| {
            Ok((
                row.try_get("id")
                    .map_err(|_| "No se pudo leer la compra.".to_owned())?,
                row.try_get("user_id")
                    .map_err(|_| "No se pudo leer la compra.".to_owned())?,
                row.try_get("request_payload")
                    .map_err(|_| "No se pudo leer la compra.".to_owned())?,
            ))
        })
        .transpose()
}

fn row_to_purchase(row: SqliteRow) -> Result<PurchaseRecord, String> {
    Ok(PurchaseRecord {
        id: row
            .try_get("id")
            .map_err(|_| "No se pudo leer una compra.".to_owned())?,
        supplier_id: row
            .try_get("supplier_id")
            .map_err(|_| "No se pudo leer el proveedor de la compra.".to_owned())?,
        supplier_name: row
            .try_get("supplier_name")
            .map_err(|_| "No se pudo leer el proveedor de la compra.".to_owned())?,
        user_name: row
            .try_get("user_name")
            .map_err(|_| "No se pudo leer al usuario de la compra.".to_owned())?,
        status: row
            .try_get("status")
            .map_err(|_| "No se pudo leer el estado de la compra.".to_owned())?,
        subtotal_cents: row
            .try_get("subtotal_cents")
            .map_err(|_| "No se pudo leer el total de la compra.".to_owned())?,
        total_cents: row
            .try_get("total_cents")
            .map_err(|_| "No se pudo leer el total de la compra.".to_owned())?,
        notes: row
            .try_get("notes")
            .map_err(|_| "No se pudieron leer las notas de la compra.".to_owned())?,
        created_at: row
            .try_get("created_at")
            .map_err(|_| "No se pudo leer la fecha de la compra.".to_owned())?,
        item_count: row
            .try_get("item_count")
            .map_err(|_| "No se pudo leer el número de productos de la compra.".to_owned())?,
    })
}

fn row_to_item(row: SqliteRow) -> Result<PurchaseItemRecord, String> {
    Ok(PurchaseItemRecord {
        id: row
            .try_get("id")
            .map_err(|_| "No se pudo leer un producto de la compra.".to_owned())?,
        product_id: row
            .try_get("product_id")
            .map_err(|_| "No se pudo leer un producto de la compra.".to_owned())?,
        product_name: row
            .try_get("product_name")
            .map_err(|_| "No se pudo leer un producto de la compra.".to_owned())?,
        sku: row
            .try_get("sku")
            .map_err(|_| "No se pudo leer un producto de la compra.".to_owned())?,
        quantity: row
            .try_get("quantity")
            .map_err(|_| "No se pudo leer un producto de la compra.".to_owned())?,
        unit_cost_cents: row
            .try_get("unit_cost_cents")
            .map_err(|_| "No se pudo leer el costo del producto.".to_owned())?,
        line_total_cents: row
            .try_get("line_total_cents")
            .map_err(|_| "No se pudo leer el total de un producto.".to_owned())?,
    })
}

pub async fn as_result(pool: &SqlitePool, purchase_id: &str) -> Result<PurchaseResult, String> {
    let details = find_purchase(pool, purchase_id)
        .await?
        .ok_or_else(|| "La compra se registró, pero no se pudo volver a consultar.".to_owned())?;
    Ok(PurchaseResult {
        purchase: details.purchase,
        items: details.items,
    })
}
