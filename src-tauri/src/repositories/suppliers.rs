use sqlx::{Row, SqlitePool, sqlite::SqliteRow};

use crate::models::suppliers::SupplierRecord;

pub async fn list_suppliers(
    pool: &SqlitePool,
    search: &str,
    include_inactive: bool,
) -> Result<Vec<SupplierRecord>, String> {
    let search = search.trim();
    let rows = sqlx::query(
        "SELECT suppliers.id, suppliers.name, suppliers.email, suppliers.phone, suppliers.tax_id, \
         suppliers.address, suppliers.notes, suppliers.active, suppliers.created_at, \
         COUNT(CASE WHEN purchases.status = 'received' THEN purchases.id END) AS purchase_count, \
         COALESCE(SUM(CASE WHEN purchases.status = 'received' THEN purchases.total_cents ELSE 0 END), 0) \
           AS total_purchase_cents \
         FROM suppliers LEFT JOIN purchases ON purchases.supplier_id = suppliers.id \
         WHERE (? = 1 OR suppliers.active = 1) \
         AND (? = '' OR suppliers.name LIKE '%' || ? || '%' COLLATE NOCASE \
              OR suppliers.email LIKE '%' || ? || '%' COLLATE NOCASE \
              OR suppliers.phone LIKE '%' || ? || '%' COLLATE NOCASE \
              OR suppliers.tax_id LIKE '%' || ? || '%' COLLATE NOCASE \
              OR suppliers.address LIKE '%' || ? || '%' COLLATE NOCASE) \
         GROUP BY suppliers.id ORDER BY suppliers.name COLLATE NOCASE LIMIT 500",
    )
    .bind(include_inactive)
    .bind(search)
    .bind(search)
    .bind(search)
    .bind(search)
    .bind(search)
    .bind(search)
    .fetch_all(pool)
    .await
    .map_err(|_| "No se pudo consultar el directorio de proveedores.".to_owned())?;
    rows.into_iter().map(row_to_supplier).collect()
}

pub async fn find_supplier(
    pool: &SqlitePool,
    supplier_id: &str,
) -> Result<Option<SupplierRecord>, String> {
    let row = sqlx::query(
        "SELECT suppliers.id, suppliers.name, suppliers.email, suppliers.phone, suppliers.tax_id, \
         suppliers.address, suppliers.notes, suppliers.active, suppliers.created_at, \
         COUNT(CASE WHEN purchases.status = 'received' THEN purchases.id END) AS purchase_count, \
         COALESCE(SUM(CASE WHEN purchases.status = 'received' THEN purchases.total_cents ELSE 0 END), 0) \
           AS total_purchase_cents \
         FROM suppliers LEFT JOIN purchases ON purchases.supplier_id = suppliers.id \
         WHERE suppliers.id = ? GROUP BY suppliers.id",
    )
    .bind(supplier_id)
    .fetch_optional(pool)
    .await
    .map_err(|_| "No se pudo consultar el proveedor.".to_owned())?;
    row.map(row_to_supplier).transpose()
}

fn row_to_supplier(row: SqliteRow) -> Result<SupplierRecord, String> {
    Ok(SupplierRecord {
        id: row
            .try_get("id")
            .map_err(|_| "No se pudo leer un proveedor.".to_owned())?,
        name: row
            .try_get("name")
            .map_err(|_| "No se pudo leer un proveedor.".to_owned())?,
        email: row
            .try_get("email")
            .map_err(|_| "No se pudo leer un proveedor.".to_owned())?,
        phone: row
            .try_get("phone")
            .map_err(|_| "No se pudo leer un proveedor.".to_owned())?,
        tax_id: row
            .try_get("tax_id")
            .map_err(|_| "No se pudo leer un proveedor.".to_owned())?,
        address: row
            .try_get("address")
            .map_err(|_| "No se pudo leer un proveedor.".to_owned())?,
        notes: row
            .try_get("notes")
            .map_err(|_| "No se pudo leer un proveedor.".to_owned())?,
        active: row
            .try_get("active")
            .map_err(|_| "No se pudo leer un proveedor.".to_owned())?,
        created_at: row
            .try_get("created_at")
            .map_err(|_| "No se pudo leer un proveedor.".to_owned())?,
        purchase_count: row
            .try_get("purchase_count")
            .map_err(|_| "No se pudo leer el historial de compras.".to_owned())?,
        total_purchase_cents: row
            .try_get("total_purchase_cents")
            .map_err(|_| "No se pudo leer el historial de compras.".to_owned())?,
    })
}
