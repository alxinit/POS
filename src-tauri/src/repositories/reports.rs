use sqlx::{Row, SqlitePool, sqlite::SqliteRow};

use crate::models::reports::{DailySalesTotal, PaymentMethodTotal, ReportTopProduct, SalesReport};

pub async fn sales_report(pool: &SqlitePool, range_days: i64) -> Result<SalesReport, String> {
    let days_back = range_days - 1;
    let summary = sqlx::query(
        "SELECT \
         COALESCE(SUM(sales.total_cents - COALESCE((SELECT SUM(sale_partial_returns.amount_cents) \
             FROM sale_partial_returns WHERE sale_partial_returns.sale_id = sales.id), 0)), 0) AS sales_total_cents, \
         COUNT(DISTINCT CASE WHEN sales.total_cents > COALESCE((SELECT SUM(sale_partial_returns.amount_cents) \
             FROM sale_partial_returns WHERE sale_partial_returns.sale_id = sales.id), 0) THEN sales.id END) AS transactions, \
         COALESCE((SELECT SUM(MAX(0, sale_items.quantity - sale_items.quantity_returned_units / 10000.0)) \
                   FROM sale_items JOIN sales AS item_sales ON item_sales.id = sale_items.sale_id \
                   WHERE item_sales.status = 'completed' \
                   AND date(item_sales.created_at, 'localtime') >= date('now', 'localtime', printf('-%d days', ?))), 0) AS units_sold, \
         COALESCE(SUM(sales.discount_cents - COALESCE((SELECT SUM(sale_partial_returns.discount_cents) \
             FROM sale_partial_returns WHERE sale_partial_returns.sale_id = sales.id), 0)), 0) AS discounts_cents, \
         COALESCE(SUM(sales.tax_cents - COALESCE((SELECT SUM(sale_partial_returns.tax_cents) \
             FROM sale_partial_returns WHERE sale_partial_returns.sale_id = sales.id), 0)), 0) AS taxes_cents, \
         (SELECT COUNT(*) FROM sales AS missing_cost_sales \
          WHERE missing_cost_sales.status = 'completed' \
          AND date(missing_cost_sales.created_at, 'localtime') >= date('now', 'localtime', printf('-%d days', ?)) \
          AND EXISTS (SELECT 1 FROM sale_items WHERE sale_items.sale_id = missing_cost_sales.id \
                      AND sale_items.unit_cost_cents IS NULL)) AS sales_without_cost_snapshot, \
         CASE WHEN EXISTS (SELECT 1 FROM sales AS incomplete_sales \
                           JOIN sale_items ON sale_items.sale_id = incomplete_sales.id \
                           WHERE incomplete_sales.status = 'completed' \
                           AND date(incomplete_sales.created_at, 'localtime') >= date('now', 'localtime', printf('-%d days', ?)) \
                           AND sale_items.unit_cost_cents IS NULL) THEN NULL \
              ELSE COALESCE((SELECT SUM(sale_items.line_total_cents - sale_items.tax_cents \
                                        - CAST(ROUND(sale_items.unit_cost_cents * sale_items.quantity) AS INTEGER)) \
                             FROM sale_items JOIN sales AS profit_sales ON profit_sales.id = sale_items.sale_id \
                             WHERE profit_sales.status = 'completed' \
                             AND date(profit_sales.created_at, 'localtime') >= date('now', 'localtime', printf('-%d days', ?))) \
                       - COALESCE((SELECT SUM(returned_line.amount_cents - returned_line.tax_cents \
                                  - CAST(ROUND(returned_sale_items.unit_cost_cents * returned_line.quantity_units / 10000.0) AS INTEGER)) \
                                  FROM (SELECT sale_id, sale_item_id, SUM(amount_cents) AS amount_cents, \
                                               SUM(tax_cents) AS tax_cents, SUM(quantity_units) AS quantity_units \
                                        FROM sale_partial_return_items \
                                        GROUP BY sale_id, sale_item_id) AS returned_line \
                                  JOIN sale_items AS returned_sale_items ON returned_sale_items.id = returned_line.sale_item_id \
                                  JOIN sales AS returned_sales ON returned_sales.id = returned_line.sale_id \
                                  WHERE returned_sales.status = 'completed' \
                                  AND date(returned_sales.created_at, 'localtime') >= date('now', 'localtime', printf('-%d days', ?))), 0), 0) \
         END AS estimated_profit_cents \
         FROM sales WHERE sales.status = 'completed' \
         AND date(sales.created_at, 'localtime') >= date('now', 'localtime', printf('-%d days', ?))",
    )
    .bind(days_back)
    .bind(days_back)
    .bind(days_back)
    .bind(days_back)
    .bind(days_back)
    .bind(days_back)
    .fetch_one(pool)
    .await
    .map_err(|_| "No se pudieron consultar los indicadores del reporte.".to_owned())?;

    let daily_sales = sqlx::query(
        "WITH RECURSIVE days(day, day_index) AS ( \
            SELECT date('now', 'localtime', printf('-%d days', ?)), 0 \
            UNION ALL SELECT date(day, '+1 day'), day_index + 1 FROM days WHERE day_index < ? \
         ) \
         SELECT days.day, COALESCE(SUM(sales.total_cents - COALESCE((SELECT SUM(sale_partial_returns.amount_cents) \
                    FROM sale_partial_returns WHERE sale_partial_returns.sale_id = sales.id), 0)), 0) AS total_cents, \
                COUNT(CASE WHEN sales.total_cents > COALESCE((SELECT SUM(sale_partial_returns.amount_cents) \
                    FROM sale_partial_returns WHERE sale_partial_returns.sale_id = sales.id), 0) THEN sales.id END) AS transactions \
         FROM days LEFT JOIN sales ON date(sales.created_at, 'localtime') = days.day \
           AND sales.status = 'completed' \
         GROUP BY days.day ORDER BY days.day",
    )
    .bind(days_back)
    .bind(days_back)
    .fetch_all(pool)
    .await
    .map_err(|_| "No se pudo consultar la evolución de ventas.".to_owned())?
    .into_iter()
    .map(row_to_daily)
    .collect::<Result<Vec<_>, String>>()?;

    let payment_methods = sqlx::query(
        "SELECT payments.method, SUM(payments.amount_cents - COALESCE((SELECT SUM(return_payments.amount_cents) \
         FROM sale_partial_return_payments AS return_payments \
         JOIN sale_partial_returns AS return_records ON return_records.id = return_payments.return_id \
         WHERE return_records.sale_id = sales.id AND return_payments.method = payments.method), 0)) AS amount_cents, \
         COUNT(DISTINCT CASE WHEN payments.amount_cents > COALESCE((SELECT SUM(return_payments.amount_cents) \
             FROM sale_partial_return_payments AS return_payments \
             JOIN sale_partial_returns AS return_records ON return_records.id = return_payments.return_id \
             WHERE return_records.sale_id = sales.id AND return_payments.method = payments.method), 0) \
             THEN sales.id END) AS transactions \
         FROM payments JOIN sales ON sales.id = payments.sale_id \
         WHERE sales.status = 'completed' \
         AND date(sales.created_at, 'localtime') >= date('now', 'localtime', printf('-%d days', ?)) \
         GROUP BY payments.method HAVING amount_cents > 0 ORDER BY amount_cents DESC",
    )
    .bind(days_back)
    .fetch_all(pool)
    .await
    .map_err(|_| "No se pudieron consultar los métodos de pago.".to_owned())?
    .into_iter()
    .map(row_to_payment)
    .collect::<Result<Vec<_>, String>>()?;

    let top_products = sqlx::query(
        "SELECT products.id AS product_id, products.name, products.sku, \
         SUM(MAX(0, sale_items.quantity - sale_items.quantity_returned_units / 10000.0)) AS quantity_sold, \
         SUM(sale_items.line_total_cents - COALESCE((SELECT SUM(return_items.amount_cents) \
             FROM sale_partial_return_items AS return_items \
             JOIN sale_partial_returns AS return_records ON return_records.id = return_items.return_id \
             WHERE return_records.sale_id = sales.id AND return_items.sale_item_id = sale_items.id), 0)) AS revenue_cents \
         FROM sale_items JOIN sales ON sales.id = sale_items.sale_id \
         JOIN products ON products.id = sale_items.product_id \
         WHERE sales.status = 'completed' \
         AND date(sales.created_at, 'localtime') >= date('now', 'localtime', printf('-%d days', ?)) \
         GROUP BY products.id HAVING quantity_sold > 0 ORDER BY quantity_sold DESC, revenue_cents DESC \
         LIMIT 10",
    )
    .bind(days_back)
    .fetch_all(pool)
    .await
    .map_err(|_| "No se pudieron consultar los productos más vendidos.".to_owned())?
    .into_iter()
    .map(row_to_top_product)
    .collect::<Result<Vec<_>, String>>()?;

    Ok(SalesReport {
        range_days,
        sales_total_cents: get(&summary, "sales_total_cents")?,
        transactions: get(&summary, "transactions")?,
        units_sold: get(&summary, "units_sold")?,
        discounts_cents: get(&summary, "discounts_cents")?,
        taxes_cents: get(&summary, "taxes_cents")?,
        estimated_profit_cents: get(&summary, "estimated_profit_cents")?,
        sales_without_cost_snapshot: get(&summary, "sales_without_cost_snapshot")?,
        daily_sales,
        payment_methods,
        top_products,
    })
}

fn row_to_daily(row: SqliteRow) -> Result<DailySalesTotal, String> {
    Ok(DailySalesTotal {
        day: get(&row, "day")?,
        total_cents: get(&row, "total_cents")?,
        transactions: get(&row, "transactions")?,
    })
}

fn row_to_payment(row: SqliteRow) -> Result<PaymentMethodTotal, String> {
    Ok(PaymentMethodTotal {
        method: get(&row, "method")?,
        amount_cents: get(&row, "amount_cents")?,
        transactions: get(&row, "transactions")?,
    })
}

fn row_to_top_product(row: SqliteRow) -> Result<ReportTopProduct, String> {
    Ok(ReportTopProduct {
        product_id: get(&row, "product_id")?,
        name: get(&row, "name")?,
        sku: get(&row, "sku")?,
        quantity_sold: get(&row, "quantity_sold")?,
        revenue_cents: get(&row, "revenue_cents")?,
    })
}

fn get<T>(row: &SqliteRow, column: &str) -> Result<T, String>
where
    for<'r> T: sqlx::Decode<'r, sqlx::Sqlite> + sqlx::Type<sqlx::Sqlite>,
{
    row.try_get(column)
        .map_err(|_| "No se pudieron leer los datos del reporte.".to_owned())
}
