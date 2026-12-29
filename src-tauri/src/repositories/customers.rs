use sqlx::{Row, SqlitePool, sqlite::SqliteRow};

use crate::models::{
    customers::{CustomerOption, CustomerRecord},
    sales::SaleRecord,
};
use crate::repositories::sales as sales_repository;

pub async fn list_customers(
    pool: &SqlitePool,
    search: &str,
    include_inactive: bool,
) -> Result<Vec<CustomerRecord>, String> {
    let search = search.trim();
    let rows = sqlx::query(
        "SELECT customers.id, customers.name, customers.email, customers.phone, customers.address, \
         customers.tax_id, customers.notes, customers.active, customers.created_at, \
         COUNT(CASE WHEN sales.total_cents > COALESCE((SELECT SUM(amount_cents) FROM sale_partial_returns \
              WHERE sale_partial_returns.sale_id = sales.id), 0) THEN sales.id END) AS purchase_count, \
         COALESCE(SUM(sales.total_cents - COALESCE((SELECT SUM(amount_cents) FROM sale_partial_returns \
              WHERE sale_partial_returns.sale_id = sales.id), 0)), 0) AS lifetime_spent_cents \
         FROM customers LEFT JOIN sales ON sales.customer_id = customers.id AND sales.status = 'completed' \
         WHERE (? = 1 OR customers.active = 1) \
         AND (? = '' OR customers.name LIKE '%' || ? || '%' COLLATE NOCASE \
              OR customers.email LIKE '%' || ? || '%' COLLATE NOCASE \
              OR customers.phone LIKE '%' || ? || '%' COLLATE NOCASE \
              OR customers.address LIKE '%' || ? || '%' COLLATE NOCASE \
              OR customers.tax_id LIKE '%' || ? || '%' COLLATE NOCASE) \
         GROUP BY customers.id ORDER BY customers.name COLLATE NOCASE LIMIT 500",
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
    .map_err(|_| "No se pudo consultar el directorio de clientes.".to_owned())?;
    rows.into_iter().map(row_to_customer).collect()
}

pub async fn find_customer(
    pool: &SqlitePool,
    customer_id: &str,
) -> Result<Option<CustomerRecord>, String> {
    let row = sqlx::query(
        "SELECT customers.id, customers.name, customers.email, customers.phone, customers.address, \
         customers.tax_id, customers.notes, customers.active, customers.created_at, \
         COUNT(CASE WHEN sales.total_cents > COALESCE((SELECT SUM(amount_cents) FROM sale_partial_returns \
              WHERE sale_partial_returns.sale_id = sales.id), 0) THEN sales.id END) AS purchase_count, \
         COALESCE(SUM(sales.total_cents - COALESCE((SELECT SUM(amount_cents) FROM sale_partial_returns \
              WHERE sale_partial_returns.sale_id = sales.id), 0)), 0) AS lifetime_spent_cents \
         FROM customers LEFT JOIN sales ON sales.customer_id = customers.id AND sales.status = 'completed' \
         WHERE customers.id = ? GROUP BY customers.id",
    )
    .bind(customer_id)
    .fetch_optional(pool)
    .await
    .map_err(|_| "No se pudo consultar el cliente.".to_owned())?;
    row.map(row_to_customer).transpose()
}

pub async fn list_customer_sales(
    pool: &SqlitePool,
    customer_id: &str,
) -> Result<Vec<SaleRecord>, String> {
    let rows = sqlx::query(
        "SELECT id FROM sales WHERE customer_id = ? AND status IN ('completed', 'refunded', 'voided') \
         ORDER BY created_at DESC, id DESC LIMIT 100",
    )
    .bind(customer_id)
    .fetch_all(pool)
    .await
    .map_err(|_| "No se pudo consultar el historial de compras del cliente.".to_owned())?;

    let mut sales = Vec::with_capacity(rows.len());
    for row in rows {
        let sale_id: String = row
            .try_get("id")
            .map_err(|_| "No se pudo leer una compra del cliente.".to_owned())?;
        sales.push(
            sales_repository::find_sale(pool, &sale_id)
                .await?
                .ok_or_else(|| "No se pudo cargar el detalle de una compra.".to_owned())?,
        );
    }
    Ok(sales)
}

pub async fn search_pos_customers(
    pool: &SqlitePool,
    search: &str,
) -> Result<Vec<CustomerOption>, String> {
    let pattern = format!("%{}%", search.trim());
    let rows = sqlx::query(
        "SELECT id, name, phone, email FROM customers WHERE active = 1 \
         AND (name LIKE ? COLLATE NOCASE OR phone LIKE ? COLLATE NOCASE OR email LIKE ? COLLATE NOCASE) \
         ORDER BY name COLLATE NOCASE LIMIT 20",
    )
    .bind(&pattern)
    .bind(&pattern)
    .bind(&pattern)
    .fetch_all(pool)
    .await
    .map_err(|_| "No se pudo buscar clientes para la venta.".to_owned())?;
    rows.into_iter()
        .map(|row| {
            Ok(CustomerOption {
                id: row
                    .try_get("id")
                    .map_err(|_| "No se pudo leer un cliente.".to_owned())?,
                name: row
                    .try_get("name")
                    .map_err(|_| "No se pudo leer un cliente.".to_owned())?,
                phone: row
                    .try_get("phone")
                    .map_err(|_| "No se pudo leer un cliente.".to_owned())?,
                email: row
                    .try_get("email")
                    .map_err(|_| "No se pudo leer un cliente.".to_owned())?,
            })
        })
        .collect()
}

fn row_to_customer(row: SqliteRow) -> Result<CustomerRecord, String> {
    Ok(CustomerRecord {
        id: row
            .try_get("id")
            .map_err(|_| "No se pudo leer un cliente.".to_owned())?,
        name: row
            .try_get("name")
            .map_err(|_| "No se pudo leer un cliente.".to_owned())?,
        email: row
            .try_get("email")
            .map_err(|_| "No se pudo leer un cliente.".to_owned())?,
        phone: row
            .try_get("phone")
            .map_err(|_| "No se pudo leer un cliente.".to_owned())?,
        address: row
            .try_get("address")
            .map_err(|_| "No se pudo leer un cliente.".to_owned())?,
        tax_id: row
            .try_get("tax_id")
            .map_err(|_| "No se pudo leer un cliente.".to_owned())?,
        notes: row
            .try_get("notes")
            .map_err(|_| "No se pudo leer un cliente.".to_owned())?,
        active: row
            .try_get("active")
            .map_err(|_| "No se pudo leer un cliente.".to_owned())?,
        created_at: row
            .try_get("created_at")
            .map_err(|_| "No se pudo leer un cliente.".to_owned())?,
        purchase_count: row
            .try_get("purchase_count")
            .map_err(|_| "No se pudo leer el historial de compras.".to_owned())?,
        lifetime_spent_cents: row
            .try_get("lifetime_spent_cents")
            .map_err(|_| "No se pudo leer el historial de compras.".to_owned())?,
    })
}
