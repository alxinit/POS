use sqlx::{Row, SqlitePool, sqlite::SqliteRow};

use crate::models::sales::{
    PaymentRecord, SaleItemRecord, SaleRecord, SaleReturnItemRecord, SaleReturnPaymentRecord,
    SaleReturnRecord,
};

pub async fn list_sales(
    pool: &SqlitePool,
    user_id: &str,
    include_all: bool,
) -> Result<Vec<SaleRecord>, String> {
    let rows = sqlx::query(
        "SELECT id FROM sales \
         WHERE (? = 1 OR user_id = ?) \
         ORDER BY created_at DESC, id DESC LIMIT 200",
    )
    .bind(include_all)
    .bind(user_id)
    .fetch_all(pool)
    .await
    .map_err(|_| "No se pudo consultar el historial de ventas.".to_owned())?;

    let mut sales = Vec::with_capacity(rows.len());
    for row in rows {
        let sale_id: String = row
            .try_get("id")
            .map_err(|_| "No se pudo leer una venta.".to_owned())?;
        sales.push(
            find_sale(pool, &sale_id)
                .await?
                .ok_or_else(|| "No se pudo cargar el detalle de una venta.".to_owned())?,
        );
    }
    Ok(sales)
}

pub async fn find_sale(pool: &SqlitePool, sale_id: &str) -> Result<Option<SaleRecord>, String> {
    let row = sqlx::query(
        "SELECT sales.id, COALESCE(sales.receipt_number, sales.id) AS receipt_number, \
         sales.user_id, users.display_name AS user_name, sales.customer_id, \
         COALESCE(sales.customer_name, customers.name) AS customer_name, \
         sales.cash_session_id, sales.status, sales.subtotal_cents, sales.discount_cents, \
         sales.tax_cents, sales.total_cents, sales.created_at, sales.return_status \
         FROM sales JOIN users ON users.id = sales.user_id \
         LEFT JOIN customers ON customers.id = sales.customer_id \
         WHERE sales.id = ?",
    )
    .bind(sale_id)
    .fetch_optional(pool)
    .await
    .map_err(|_| "No se pudo consultar la venta.".to_owned())?;
    let Some(row) = row else {
        return Ok(None);
    };

    let items = sqlx::query(
        "SELECT id, product_id, product_name, sku, quantity, unit_price_cents, \
         discount_cents, tax_cents, line_total_cents, price_includes_tax, \
         quantity_returned_units \
         FROM sale_items WHERE sale_id = ? ORDER BY rowid",
    )
    .bind(sale_id)
    .fetch_all(pool)
    .await
    .map_err(|_| "No se pudieron consultar los productos de la venta.".to_owned())?
    .into_iter()
    .map(row_to_item)
    .collect::<Result<Vec<_>, _>>()?;
    let payment_rows = sqlx::query(
        "SELECT method, amount_cents, cash_received_cents, change_cents, reference \
         FROM payments WHERE sale_id = ? ORDER BY created_at, id",
    )
    .bind(sale_id)
    .fetch_all(pool)
    .await
    .map_err(|_| "No se pudo consultar el pago de la venta.".to_owned())?
    .into_iter()
    .map(row_to_payment)
    .collect::<Result<Vec<_>, _>>()?;
    if payment_rows.is_empty() {
        return Err("La venta no tiene pagos registrados.".to_owned());
    }
    let returns = list_returns(pool, sale_id).await?;

    Ok(Some(SaleRecord {
        id: get(&row, "id")?,
        receipt_number: get(&row, "receipt_number")?,
        user_id: get(&row, "user_id")?,
        user_name: get(&row, "user_name")?,
        customer_id: get(&row, "customer_id")?,
        customer_name: get(&row, "customer_name")?,
        cash_session_id: get(&row, "cash_session_id")?,
        status: get(&row, "status")?,
        return_status: get(&row, "return_status")?,
        subtotal_cents: get(&row, "subtotal_cents")?,
        discount_cents: get(&row, "discount_cents")?,
        tax_cents: get(&row, "tax_cents")?,
        total_cents: get(&row, "total_cents")?,
        created_at: get(&row, "created_at")?,
        items,
        payments: payment_rows,
        returns,
    }))
}

async fn list_returns(pool: &SqlitePool, sale_id: &str) -> Result<Vec<SaleReturnRecord>, String> {
    let mut returns = Vec::new();
    let reversals = sqlx::query(
        "SELECT sale_reversals.id, sale_reversals.kind, users.display_name AS user_name, \
         sale_reversals.reason, sale_reversals.amount_cents, sale_reversals.created_at \
         FROM sale_reversals JOIN users ON users.id = sale_reversals.user_id \
         WHERE sale_reversals.sale_id = ?",
    )
    .bind(sale_id)
    .fetch_all(pool)
    .await
    .map_err(|_| "No se pudo consultar el historial de reversiones.".to_owned())?;
    for row in reversals {
        let reversal_id: String = get(&row, "id")?;
        let items = sqlx::query(
            "SELECT id AS sale_item_id, product_name, sku, quantity, line_total_cents AS amount_cents, \
             discount_cents, tax_cents FROM sale_items WHERE sale_id = ? ORDER BY rowid",
        )
        .bind(sale_id)
        .fetch_all(pool)
        .await
        .map_err(|_| "No se pudieron consultar los productos revertidos.".to_owned())?
        .into_iter()
        .map(|item| {
            Ok(SaleReturnItemRecord {
                sale_item_id: get(&item, "sale_item_id")?,
                product_name: get(&item, "product_name")?,
                sku: get(&item, "sku")?,
                quantity: get(&item, "quantity")?,
                amount_cents: get(&item, "amount_cents")?,
                discount_cents: get(&item, "discount_cents")?,
                tax_cents: get(&item, "tax_cents")?,
            })
        })
        .collect::<Result<Vec<_>, String>>()?;
        let payments = sqlx::query(
            "SELECT method, amount_cents FROM sale_reversal_payments \
             WHERE reversal_id = ? ORDER BY method",
        )
        .bind(&reversal_id)
        .fetch_all(pool)
        .await
        .map_err(|_| "No se pudieron consultar los pagos revertidos.".to_owned())?
        .into_iter()
        .map(|payment| {
            Ok(SaleReturnPaymentRecord {
                method: get(&payment, "method")?,
                amount_cents: get(&payment, "amount_cents")?,
            })
        })
        .collect::<Result<Vec<_>, String>>()?;
        let amounts = sqlx::query(
            "SELECT COALESCE(SUM(discount_cents), 0) AS discount_cents, \
             COALESCE(SUM(tax_cents), 0) AS tax_cents FROM sale_items WHERE sale_id = ?",
        )
        .bind(sale_id)
        .fetch_one(pool)
        .await
        .map_err(|_| "No se pudieron consultar los importes revertidos.".to_owned())?;
        returns.push(SaleReturnRecord {
            id: reversal_id,
            kind: get(&row, "kind")?,
            user_name: get(&row, "user_name")?,
            reason: get(&row, "reason")?,
            amount_cents: get(&row, "amount_cents")?,
            discount_cents: get(&amounts, "discount_cents")?,
            tax_cents: get(&amounts, "tax_cents")?,
            created_at: get(&row, "created_at")?,
            items,
            payments,
        });
    }

    let partial_returns = sqlx::query(
        "SELECT sale_partial_returns.id, users.display_name AS user_name, \
         sale_partial_returns.reason, sale_partial_returns.amount_cents, \
         sale_partial_returns.discount_cents, sale_partial_returns.tax_cents, \
         sale_partial_returns.created_at \
         FROM sale_partial_returns JOIN users ON users.id = sale_partial_returns.user_id \
         WHERE sale_partial_returns.sale_id = ?",
    )
    .bind(sale_id)
    .fetch_all(pool)
    .await
    .map_err(|_| "No se pudo consultar el historial de devoluciones.".to_owned())?;
    for row in partial_returns {
        let return_id: String = get(&row, "id")?;
        let items = sqlx::query(
            "SELECT sale_partial_return_items.sale_item_id, sale_items.product_name, sale_items.sku, \
             sale_partial_return_items.quantity_units, sale_partial_return_items.amount_cents, \
             sale_partial_return_items.discount_cents, sale_partial_return_items.tax_cents \
             FROM sale_partial_return_items JOIN sale_items \
               ON sale_items.id = sale_partial_return_items.sale_item_id \
              AND sale_items.sale_id = sale_partial_return_items.sale_id \
             WHERE sale_partial_return_items.return_id = ? ORDER BY sale_items.rowid",
        )
        .bind(&return_id)
        .fetch_all(pool)
        .await
        .map_err(|_| "No se pudieron consultar los productos devueltos.".to_owned())?
        .into_iter()
        .map(|item| {
            let quantity_units: i64 = get(&item, "quantity_units")?;
            Ok(SaleReturnItemRecord {
                sale_item_id: get(&item, "sale_item_id")?,
                product_name: get(&item, "product_name")?,
                sku: get(&item, "sku")?,
                quantity: quantity_units as f64 / 10_000.0,
                amount_cents: get(&item, "amount_cents")?,
                discount_cents: get(&item, "discount_cents")?,
                tax_cents: get(&item, "tax_cents")?,
            })
        })
        .collect::<Result<Vec<_>, String>>()?;
        let payments = sqlx::query(
            "SELECT method, amount_cents FROM sale_partial_return_payments \
             WHERE return_id = ? ORDER BY method",
        )
        .bind(&return_id)
        .fetch_all(pool)
        .await
        .map_err(|_| "No se pudieron consultar los reembolsos por método.".to_owned())?
        .into_iter()
        .map(|payment| {
            Ok(SaleReturnPaymentRecord {
                method: get(&payment, "method")?,
                amount_cents: get(&payment, "amount_cents")?,
            })
        })
        .collect::<Result<Vec<_>, String>>()?;
        returns.push(SaleReturnRecord {
            id: return_id,
            kind: "partial".to_owned(),
            user_name: get(&row, "user_name")?,
            reason: get(&row, "reason")?,
            amount_cents: get(&row, "amount_cents")?,
            discount_cents: get(&row, "discount_cents")?,
            tax_cents: get(&row, "tax_cents")?,
            created_at: get(&row, "created_at")?,
            items,
            payments,
        });
    }
    returns.sort_by(|left, right| {
        right
            .created_at
            .cmp(&left.created_at)
            .then_with(|| right.id.cmp(&left.id))
    });
    Ok(returns)
}

pub async fn find_idempotent_sale(
    pool: &SqlitePool,
    idempotency_key: &str,
) -> Result<Option<(String, String, String)>, String> {
    sqlx::query("SELECT id, user_id, request_payload FROM sales WHERE idempotency_key = ?")
        .bind(idempotency_key)
        .fetch_optional(pool)
        .await
        .map_err(|_| "No se pudo comprobar la clave de la venta.".to_owned())?
        .map(|row| {
            Ok((
                get(&row, "id")?,
                get(&row, "user_id")?,
                get(&row, "request_payload")?,
            ))
        })
        .transpose()
}

fn row_to_item(row: SqliteRow) -> Result<SaleItemRecord, String> {
    Ok(SaleItemRecord {
        id: get(&row, "id")?,
        product_id: get(&row, "product_id")?,
        product_name: get(&row, "product_name")?,
        sku: get(&row, "sku")?,
        quantity: get(&row, "quantity")?,
        unit_price_cents: get(&row, "unit_price_cents")?,
        discount_cents: get(&row, "discount_cents")?,
        tax_cents: get(&row, "tax_cents")?,
        line_total_cents: get(&row, "line_total_cents")?,
        price_includes_tax: get(&row, "price_includes_tax")?,
        returned_quantity: get::<i64>(&row, "quantity_returned_units")? as f64 / 10_000.0,
        remaining_quantity: {
            let quantity: f64 = get(&row, "quantity")?;
            let total_units = (quantity * 10_000.0).round() as i64;
            let returned_units: i64 = get(&row, "quantity_returned_units")?;
            total_units.saturating_sub(returned_units).max(0) as f64 / 10_000.0
        },
    })
}

fn row_to_payment(row: SqliteRow) -> Result<PaymentRecord, String> {
    Ok(PaymentRecord {
        method: get(&row, "method")?,
        amount_cents: get(&row, "amount_cents")?,
        cash_received_cents: get(&row, "cash_received_cents")?,
        change_cents: get(&row, "change_cents")?,
        reference: get(&row, "reference")?,
    })
}

fn get<T>(row: &SqliteRow, column: &str) -> Result<T, String>
where
    for<'r> T: sqlx::Decode<'r, sqlx::Sqlite> + sqlx::Type<sqlx::Sqlite>,
{
    row.try_get(column)
        .map_err(|_| "No se pudo leer el detalle de la venta.".to_owned())
}
