use sqlx::{Row, SqlitePool};

use crate::models::dashboard::{
    DailySales, DashboardSummary, LowStockProduct, RecentSale, TopProduct,
};

pub async fn dashboard_summary(pool: &SqlitePool) -> Result<DashboardSummary, String> {
    let stats = sqlx::query(
        "SELECT \
         (SELECT COALESCE(SUM(sales.total_cents - COALESCE((SELECT SUM(amount_cents) FROM sale_partial_returns \
              WHERE sale_partial_returns.sale_id = sales.id), 0)), 0) FROM sales \
          WHERE status = 'completed' AND date(created_at, 'localtime') = date('now', 'localtime')) AS sales_today_cents, \
         (SELECT COALESCE(SUM(sales.total_cents - COALESCE((SELECT SUM(amount_cents) FROM sale_partial_returns \
              WHERE sale_partial_returns.sale_id = sales.id), 0)), 0) FROM sales \
          WHERE status = 'completed' AND date(created_at, 'localtime') = date('now', 'localtime', '-1 day')) AS sales_yesterday_cents, \
         (SELECT COUNT(*) FROM sales \
          WHERE status = 'completed' AND date(created_at, 'localtime') = date('now', 'localtime') \
          AND total_cents > COALESCE((SELECT SUM(amount_cents) FROM sale_partial_returns \
              WHERE sale_partial_returns.sale_id = sales.id), 0)) AS transactions_today, \
         (SELECT COALESCE(SUM(MAX(0, sale_items.quantity - sale_items.quantity_returned_units / 10000.0)), 0.0) \
          FROM sale_items JOIN sales ON sales.id = sale_items.sale_id \
          WHERE sales.status = 'completed' AND date(sales.created_at, 'localtime') = date('now', 'localtime')) AS items_sold_today, \
         (SELECT COUNT(*) FROM products WHERE active = 1) AS active_products, \
         (SELECT COUNT(*) FROM customers WHERE active = 1) AS active_customers, \
         (SELECT COUNT(*) FROM inventory JOIN products ON products.id = inventory.product_id \
          JOIN inventory_settings ON inventory_settings.id = 'default' \
          WHERE products.active = 1 AND inventory_settings.tracking_enabled = 1 \
          AND inventory_settings.low_stock_alerts_enabled = 1 \
          AND inventory.quantity <= inventory.minimum_quantity) AS low_stock_count, \
         (SELECT COUNT(*) FROM cash_sessions WHERE status = 'open') AS open_cash_sessions, \
         (SELECT COALESCE(SUM(cash_sessions.opening_balance_cents + COALESCE( \
            (SELECT SUM(CASE WHEN cash_movements.movement_type IN ('sale', 'cash_in') \
                THEN cash_movements.amount_cents ELSE -cash_movements.amount_cents END) \
             FROM cash_movements WHERE cash_movements.cash_session_id = cash_sessions.id), 0)), 0) \
          FROM cash_sessions WHERE status = 'open') AS expected_cash_cents",
    )
    .fetch_one(pool)
    .await
    .map_err(|_| "No se pudieron consultar los indicadores del dashboard.".to_owned())?;

    let sales_today_cents = get(&stats, "sales_today_cents")?;
    let sales_yesterday_cents = get(&stats, "sales_yesterday_cents")?;
    let transactions_today = get(&stats, "transactions_today")?;
    let items_sold_today = get(&stats, "items_sold_today")?;
    let active_products = get(&stats, "active_products")?;
    let active_customers = get(&stats, "active_customers")?;
    let low_stock_count = get(&stats, "low_stock_count")?;
    let open_cash_sessions = get(&stats, "open_cash_sessions")?;
    let expected_cash_cents = get(&stats, "expected_cash_cents")?;

    let low_stock_products = sqlx::query(
        "SELECT products.id AS product_id, products.name, products.sku, inventory.quantity, \
         inventory.minimum_quantity, products.unit FROM inventory \
         JOIN products ON products.id = inventory.product_id \
         JOIN inventory_settings ON inventory_settings.id = 'default' \
         WHERE products.active = 1 AND inventory_settings.tracking_enabled = 1 \
         AND inventory_settings.low_stock_alerts_enabled = 1 \
         AND inventory.quantity <= inventory.minimum_quantity \
         ORDER BY inventory.quantity ASC, products.name COLLATE NOCASE LIMIT 8",
    )
    .fetch_all(pool)
    .await
    .map_err(|_| "No se pudieron consultar las alertas de existencias.".to_owned())?
    .into_iter()
    .map(|row| {
        Ok(LowStockProduct {
            product_id: get(&row, "product_id")?,
            name: get(&row, "name")?,
            sku: get(&row, "sku")?,
            quantity: get(&row, "quantity")?,
            minimum_quantity: get(&row, "minimum_quantity")?,
            unit: get(&row, "unit")?,
        })
    })
    .collect::<Result<Vec<_>, String>>()?;

    let recent_sales = sqlx::query(
        "SELECT sales.id, COALESCE(sales.receipt_number, sales.id) AS receipt_number, \
        COALESCE(sales.customer_name, customers.name) AS customer_name, \
        sales.total_cents - COALESCE((SELECT SUM(amount_cents) FROM sale_partial_returns \
            WHERE sale_partial_returns.sale_id = sales.id), 0) AS total_cents, \
        sales.created_at, SUM(CASE WHEN sale_items.quantity_returned_units < CAST(ROUND(sale_items.quantity * 10000) AS INTEGER) \
            THEN 1 ELSE 0 END) AS item_count \
         FROM sales LEFT JOIN customers ON customers.id = sales.customer_id \
         LEFT JOIN sale_items ON sale_items.sale_id = sales.id \
         WHERE sales.status = 'completed' GROUP BY sales.id \
         ORDER BY sales.created_at DESC, sales.id DESC LIMIT 6",
    )
    .fetch_all(pool)
    .await
    .map_err(|_| "No se pudieron consultar las ventas recientes.".to_owned())?
    .into_iter()
    .map(|row| {
        Ok(RecentSale {
            id: get(&row, "id")?,
            receipt_number: get(&row, "receipt_number")?,
            customer_name: get(&row, "customer_name")?,
            total_cents: get(&row, "total_cents")?,
            created_at: get(&row, "created_at")?,
            item_count: get(&row, "item_count")?,
        })
    })
    .collect::<Result<Vec<_>, String>>()?;

    let sales_by_day = sqlx::query(
        "WITH RECURSIVE days(day, day_index) AS ( \
            SELECT date('now', 'localtime', '-6 days'), 0 \
            UNION ALL SELECT date(day, '+1 day'), day_index + 1 FROM days WHERE day_index < 6 \
         ) \
         SELECT days.day, COALESCE(SUM(sales.total_cents - COALESCE((SELECT SUM(amount_cents) \
             FROM sale_partial_returns WHERE sale_partial_returns.sale_id = sales.id), 0)), 0) AS total_cents \
         FROM days LEFT JOIN sales ON date(sales.created_at, 'localtime') = days.day \
           AND sales.status = 'completed' \
         GROUP BY days.day ORDER BY days.day",
    )
    .fetch_all(pool)
    .await
    .map_err(|_| "No se pudo consultar la evolución de ventas.".to_owned())?
    .into_iter()
    .map(|row| {
        Ok(DailySales {
            day: get(&row, "day")?,
            total_cents: get(&row, "total_cents")?,
        })
    })
    .collect::<Result<Vec<_>, String>>()?;

    let top_products = sqlx::query(
        "SELECT products.id AS product_id, products.name, \
         SUM(MAX(0, sale_items.quantity - sale_items.quantity_returned_units / 10000.0)) AS quantity_sold \
         FROM sale_items JOIN sales ON sales.id = sale_items.sale_id \
         JOIN products ON products.id = sale_items.product_id \
         WHERE sales.status = 'completed' \
         AND datetime(sales.created_at, 'localtime') >= datetime('now', 'localtime', '-30 days') \
         GROUP BY products.id HAVING quantity_sold > 0 \
         ORDER BY quantity_sold DESC, products.name COLLATE NOCASE LIMIT 5",
    )
    .fetch_all(pool)
    .await
    .map_err(|_| "No se pudieron consultar los productos más vendidos.".to_owned())?
    .into_iter()
    .map(|row| {
        Ok(TopProduct {
            product_id: get(&row, "product_id")?,
            name: get(&row, "name")?,
            quantity_sold: get(&row, "quantity_sold")?,
        })
    })
    .collect::<Result<Vec<_>, String>>()?;

    Ok(DashboardSummary {
        sales_today_cents,
        sales_yesterday_cents,
        transactions_today,
        items_sold_today,
        active_products,
        active_customers,
        low_stock_count,
        low_stock_products,
        recent_sales,
        sales_by_day,
        top_products,
        open_cash_sessions,
        expected_cash_cents,
    })
}

fn get<T>(row: &sqlx::sqlite::SqliteRow, column: &str) -> Result<T, String>
where
    for<'r> T: sqlx::Decode<'r, sqlx::Sqlite> + sqlx::Type<sqlx::Sqlite>,
{
    row.try_get(column).map_err(|_| {
        format!("No se pudieron leer los indicadores del dashboard (campo '{column}').")
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use sqlx::sqlite::{SqliteConnectOptions, SqlitePoolOptions};

    #[test]
    fn fresh_database_returns_an_empty_dashboard_summary() {
        tauri::async_runtime::block_on(async {
            let pool = SqlitePoolOptions::new()
                .max_connections(1)
                .connect_with(
                    SqliteConnectOptions::new()
                        .filename(":memory:")
                        .foreign_keys(true),
                )
                .await
                .expect("in-memory SQLite connection should open");
            crate::database::MIGRATOR
                .run(&pool)
                .await
                .expect("database migrations should succeed");

            let summary = dashboard_summary(&pool)
                .await
                .expect("empty database should return a dashboard summary");

            assert_eq!(summary.sales_today_cents, 0);
            assert_eq!(summary.active_products, 0);
            assert_eq!(summary.open_cash_sessions, 0);
            assert_eq!(summary.sales_by_day.len(), 7);
            assert!(summary.low_stock_products.is_empty());
            assert!(summary.recent_sales.is_empty());
            assert!(summary.top_products.is_empty());

            pool.close().await;
        });
    }
}
