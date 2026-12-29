use sqlx::{Row, SqliteConnection, SqlitePool};
use uuid::Uuid;

use crate::{
    models::{
        auth::{AuthSessionStore, AuthenticatedUser},
        sales::{
            CreateSaleRequest, PaymentRequest, ReturnSaleRequest, ReverseSaleRequest, SaleRecord,
        },
    },
    repositories::sales as sales_repository,
    services::auth::authorize,
};

struct CalculatedLine {
    product_id: String,
    product_name: String,
    sku: String,
    quantity: f64,
    unit_price_cents: i64,
    unit_cost_cents: i64,
    raw_subtotal_cents: i64,
    line_discount_cents: i64,
    allocated_sale_discount_cents: i64,
    tax_rate_basis_points: i64,
    price_includes_tax: bool,
    tax_cents: i64,
    line_total_cents: i64,
}

struct PartialReturnLine {
    sale_item_id: String,
    product_id: String,
    product_name: String,
    unit_cost_cents: Option<i64>,
    quantity_units: i64,
    amount_cents: i64,
    discount_cents: i64,
    tax_cents: i64,
}

pub async fn create_sale(
    pool: &SqlitePool,
    sessions: &AuthSessionStore,
    session_token: &str,
    request: CreateSaleRequest,
) -> Result<SaleRecord, String> {
    let user = authorize(pool, sessions, session_token, "sales:create").await?;
    validate_request(&request)?;
    let request_payload = serde_json::to_string(&request)
        .map_err(|_| "No se pudo validar la solicitud de venta.".to_owned())?;

    if let Some((sale_id, user_id, existing_payload)) =
        sales_repository::find_idempotent_sale(pool, &request.idempotency_key).await?
    {
        if user_id == user.id && existing_payload == request_payload {
            return sales_repository::find_sale(pool, &sale_id)
                .await?
                .ok_or_else(|| "La venta ya registrada no pudo consultarse.".to_owned());
        }
        return Err("La clave de operación ya se usó con otros datos.".to_owned());
    }

    let mut transaction = pool
        .begin()
        .await
        .map_err(|_| "No se pudo iniciar la venta.".to_owned())?;

    let cash_session_id: Option<String> = sqlx::query_scalar(
        "SELECT id FROM cash_sessions \
             WHERE user_id = ? AND status = 'open' \
             ORDER BY opened_at DESC, id DESC LIMIT 1",
    )
    .bind(&user.id)
    .fetch_optional(&mut *transaction)
    .await
    .map_err(|_| "No se pudo comprobar el turno de caja.".to_owned())?;
    let cash_session_id = cash_session_id
        .ok_or_else(|| "Abre tu turno de caja antes de registrar una venta.".to_owned())?;

    let settings = sqlx::query(
        "SELECT tax_settings.taxes_enabled, inventory_settings.tracking_enabled, \
         inventory_settings.allow_negative_stock \
         FROM tax_settings JOIN inventory_settings \
           ON inventory_settings.id = 'default' \
         WHERE tax_settings.id = 'default'",
    )
    .fetch_optional(&mut *transaction)
    .await
    .map_err(|_| "No se pudo consultar la configuración de ventas.".to_owned())?
    .ok_or_else(|| "Falta completar la configuración inicial.".to_owned())?;
    let taxes_enabled: bool = settings
        .try_get("taxes_enabled")
        .map_err(|_| "No se pudo consultar la configuración fiscal.".to_owned())?;
    let inventory_tracking: bool = settings
        .try_get("tracking_enabled")
        .map_err(|_| "No se pudo consultar la configuración de inventario.".to_owned())?;
    let allow_negative_stock: bool = settings
        .try_get("allow_negative_stock")
        .map_err(|_| "No se pudo consultar la configuración de inventario.".to_owned())?;

    if let Some(customer_id) = request.customer_id.as_deref() {
        let active_customer: bool = sqlx::query_scalar(
            "SELECT EXISTS(SELECT 1 FROM customers WHERE id = ? AND active = 1)",
        )
        .bind(customer_id)
        .fetch_one(&mut *transaction)
        .await
        .map_err(|_| "No se pudo comprobar el cliente.".to_owned())?;
        if !active_customer {
            return Err("El cliente seleccionado no está disponible.".to_owned());
        }
    }

    let mut lines = Vec::with_capacity(request.items.len());
    for item in &request.items {
        let product = sqlx::query(
            "SELECT products.name, products.sku, products.price_cents, products.cost_cents, \
             products.tax_rate_basis_points, products.price_includes_tax, products.active, \
             COALESCE(inventory.quantity, 0) AS quantity \
             FROM products LEFT JOIN inventory ON inventory.product_id = products.id \
             WHERE products.id = ?",
        )
        .bind(&item.product_id)
        .fetch_optional(&mut *transaction)
        .await
        .map_err(|_| "No se pudo consultar un producto de la venta.".to_owned())?
        .ok_or_else(|| "Uno de los productos ya no existe.".to_owned())?;

        let active: bool = product
            .try_get("active")
            .map_err(|_| "No se pudo comprobar un producto.".to_owned())?;
        if !active {
            return Err("Uno de los productos está inactivo.".to_owned());
        }
        let product_name: String = product
            .try_get("name")
            .map_err(|_| "No se pudo leer un producto.".to_owned())?;
        let sku: String = product
            .try_get("sku")
            .map_err(|_| "No se pudo leer un producto.".to_owned())?;
        let unit_price_cents: i64 = product
            .try_get("price_cents")
            .map_err(|_| "No se pudo leer el precio de un producto.".to_owned())?;
        let unit_cost_cents: i64 = product
            .try_get("cost_cents")
            .map_err(|_| "No se pudo leer el costo de un producto.".to_owned())?;
        let tax_rate_basis_points: i64 = product
            .try_get("tax_rate_basis_points")
            .map_err(|_| "No se pudo leer el impuesto de un producto.".to_owned())?;
        let price_includes_tax: bool = product
            .try_get("price_includes_tax")
            .map_err(|_| "No se pudo leer el impuesto de un producto.".to_owned())?;
        let stock: f64 = product
            .try_get("quantity")
            .map_err(|_| "No se pudo leer la existencia de un producto.".to_owned())?;
        let raw_subtotal_cents = extended_price(unit_price_cents, item.quantity)?;
        if item.discount_cents > raw_subtotal_cents {
            return Err(format!("El descuento excede el importe de {product_name}."));
        }
        if inventory_tracking && !allow_negative_stock && stock < item.quantity {
            return Err(format!("Existencia insuficiente para {product_name}."));
        }

        lines.push(CalculatedLine {
            product_id: item.product_id.clone(),
            product_name,
            sku,
            quantity: item.quantity,
            unit_price_cents,
            unit_cost_cents,
            raw_subtotal_cents,
            line_discount_cents: item.discount_cents,
            allocated_sale_discount_cents: 0,
            tax_rate_basis_points: if taxes_enabled {
                tax_rate_basis_points
            } else {
                0
            },
            price_includes_tax,
            tax_cents: 0,
            line_total_cents: 0,
        });
    }

    if request.sale_discount_cents > 0 && user.role != "admin" {
        return Err("Sólo un administrador puede aplicar descuentos.".to_owned());
    }
    if request.items.iter().any(|item| item.discount_cents > 0) && user.role != "admin" {
        return Err("Sólo un administrador puede aplicar descuentos.".to_owned());
    }

    let subtotal_cents = sum(lines.iter().map(|line| line.raw_subtotal_cents))?;
    let line_discount_cents = sum(lines.iter().map(|line| line.line_discount_cents))?;
    let remaining_before_sale_discount = subtotal_cents
        .checked_sub(line_discount_cents)
        .ok_or_else(|| "El descuento excede el subtotal.".to_owned())?;
    if request.sale_discount_cents > remaining_before_sale_discount {
        return Err("El descuento de venta excede el subtotal disponible.".to_owned());
    }
    allocate_sale_discount(
        &mut lines,
        request.sale_discount_cents,
        remaining_before_sale_discount,
    )?;
    for line in &mut lines {
        let net_cents = line
            .raw_subtotal_cents
            .checked_sub(line.line_discount_cents)
            .and_then(|amount| amount.checked_sub(line.allocated_sale_discount_cents))
            .ok_or_else(|| "El descuento excede el importe de un producto.".to_owned())?;
        line.tax_cents = calculate_tax(
            net_cents,
            line.tax_rate_basis_points,
            line.price_includes_tax,
        )?;
        line.line_total_cents = if line.price_includes_tax {
            net_cents
        } else {
            net_cents
                .checked_add(line.tax_cents)
                .ok_or_else(|| "El total de un producto excede el rango permitido.".to_owned())?
        };
    }

    let discount_cents = line_discount_cents
        .checked_add(request.sale_discount_cents)
        .ok_or_else(|| "El descuento excede el rango permitido.".to_owned())?;
    let tax_cents = sum(lines.iter().map(|line| line.tax_cents))?;
    let total_cents = sum(lines.iter().map(|line| line.line_total_cents))?;
    if total_cents <= 0 {
        return Err("El total de la venta debe ser mayor a cero.".to_owned());
    }

    validate_payment_total(&request.payments, total_cents)?;

    let sale_id = Uuid::new_v4().to_string();
    let date_stamp: String = sqlx::query_scalar("SELECT strftime('%Y%m%d', 'now', 'localtime')")
        .fetch_one(&mut *transaction)
        .await
        .map_err(|_| "No se pudo generar el folio de venta.".to_owned())?;
    let receipt_number = format!("MP-{date_stamp}-{}", &sale_id[..8].to_uppercase());
    let customer_name = cleaned(&request.customer_name);

    sqlx::query(
        "INSERT INTO sales \
         (id, receipt_number, request_payload, idempotency_key, user_id, customer_id, customer_name, \
          cash_session_id, subtotal_cents, discount_cents, tax_cents, total_cents) \
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&sale_id)
    .bind(&receipt_number)
    .bind(&request_payload)
    .bind(&request.idempotency_key)
    .bind(&user.id)
    .bind(cleaned(&request.customer_id))
    .bind(customer_name)
    .bind(&cash_session_id)
    .bind(subtotal_cents)
    .bind(discount_cents)
    .bind(tax_cents)
    .bind(total_cents)
    .execute(&mut *transaction)
    .await
    .map_err(|_| "No se pudo registrar la venta.".to_owned())?;

    for line in &lines {
        let item_id = Uuid::new_v4().to_string();
        let total_line_discount = line
            .line_discount_cents
            .checked_add(line.allocated_sale_discount_cents)
            .ok_or_else(|| "El descuento del producto excede el rango permitido.".to_owned())?;
        sqlx::query(
            "INSERT INTO sale_items \
             (id, sale_id, product_id, product_name, sku, quantity, unit_price_cents, \
              unit_cost_cents, discount_cents, tax_cents, line_total_cents, price_includes_tax) \
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(&item_id)
        .bind(&sale_id)
        .bind(&line.product_id)
        .bind(&line.product_name)
        .bind(&line.sku)
        .bind(line.quantity)
        .bind(line.unit_price_cents)
        .bind(line.unit_cost_cents)
        .bind(total_line_discount)
        .bind(line.tax_cents)
        .bind(line.line_total_cents)
        .bind(line.price_includes_tax)
        .execute(&mut *transaction)
        .await
        .map_err(|_| "No se pudo guardar el detalle de la venta.".to_owned())?;

        if inventory_tracking {
            let result = sqlx::query(
                "UPDATE inventory SET quantity = quantity - ?, updated_at = CURRENT_TIMESTAMP \
                 WHERE product_id = ? AND (? = 1 OR quantity >= ?)",
            )
            .bind(line.quantity)
            .bind(&line.product_id)
            .bind(allow_negative_stock)
            .bind(line.quantity)
            .execute(&mut *transaction)
            .await
            .map_err(|_| "No se pudo actualizar la existencia de un producto.".to_owned())?;
            if result.rows_affected() != 1 {
                return Err(format!(
                    "Existencia insuficiente para {}.",
                    line.product_name
                ));
            }

            sqlx::query(
                "INSERT INTO inventory_movements \
                 (id, product_id, user_id, movement_type, quantity, unit_cost_cents, reference_type, reference_id, notes) \
                 VALUES (?, ?, ?, 'sale', ?, ?, 'sale', ?, 'Salida por venta')",
            )
            .bind(Uuid::new_v4().to_string())
            .bind(&line.product_id)
            .bind(&user.id)
            .bind(line.quantity)
            .bind(line.unit_cost_cents)
            .bind(&sale_id)
            .execute(&mut *transaction)
            .await
            .map_err(|_| "No se pudo registrar el movimiento de inventario.".to_owned())?;
        }
    }

    for payment in &request.payments {
        let change_cents = payment
            .cash_received_cents
            .map(|received| received - payment.amount_cents)
            .unwrap_or(0);
        sqlx::query(
            "INSERT INTO payments \
             (id, sale_id, method, amount_cents, cash_received_cents, change_cents, reference) \
             VALUES (?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(Uuid::new_v4().to_string())
        .bind(&sale_id)
        .bind(&payment.method)
        .bind(payment.amount_cents)
        .bind(payment.cash_received_cents)
        .bind(change_cents)
        .bind(cleaned(&payment.reference))
        .execute(&mut *transaction)
        .await
        .map_err(|_| "No se pudo registrar un pago.".to_owned())?;

        if payment.method == "cash" {
            sqlx::query(
                "INSERT INTO cash_movements \
                 (id, cash_session_id, user_id, movement_type, amount_cents, sale_id, notes, idempotency_key) \
                 VALUES (?, ?, ?, 'sale', ?, ?, ?, ?)",
            )
            .bind(Uuid::new_v4().to_string())
            .bind(&cash_session_id)
            .bind(&user.id)
            .bind(payment.amount_cents)
            .bind(&sale_id)
            .bind(format!("Venta {receipt_number}"))
            .bind(format!("sale-{}", request.idempotency_key))
            .execute(&mut *transaction)
            .await
            .map_err(|_| "No se pudo asociar el pago en efectivo con la caja.".to_owned())?;
        }
    }

    record_audit(&mut transaction, &user, "sale.completed", "sale", &sale_id).await?;
    transaction
        .commit()
        .await
        .map_err(|_| "No se pudo confirmar la venta.".to_owned())?;

    sales_repository::find_sale(pool, &sale_id)
        .await?
        .ok_or_else(|| "La venta se registró, pero no se pudo volver a consultar.".to_owned())
}

pub async fn list_sales(
    pool: &SqlitePool,
    sessions: &AuthSessionStore,
    session_token: &str,
) -> Result<Vec<SaleRecord>, String> {
    let user = sessions.get_user(session_token)?;
    let include_all = user.role == "admin";
    authorize(
        pool,
        sessions,
        session_token,
        if include_all {
            "sales:read-all"
        } else {
            "sales:read-own"
        },
    )
    .await?;
    sales_repository::list_sales(pool, &user.id, include_all).await
}

pub async fn get_sale(
    pool: &SqlitePool,
    sessions: &AuthSessionStore,
    session_token: &str,
    sale_id: &str,
) -> Result<SaleRecord, String> {
    let user = sessions.get_user(session_token)?;
    let include_all = user.role == "admin";
    authorize(
        pool,
        sessions,
        session_token,
        if include_all {
            "sales:read-all"
        } else {
            "sales:read-own"
        },
    )
    .await?;
    let sale = sales_repository::find_sale(pool, sale_id)
        .await?
        .ok_or_else(|| "La venta no existe.".to_owned())?;
    if !include_all && sale.user_id != user.id {
        return Err("No puedes consultar la venta de otra persona.".to_owned());
    }
    Ok(sale)
}

pub async fn reverse_sale(
    pool: &SqlitePool,
    sessions: &AuthSessionStore,
    session_token: &str,
    sale_id: &str,
    request: ReverseSaleRequest,
) -> Result<SaleRecord, String> {
    let user = authorize(pool, sessions, session_token, "sales:refund").await?;
    validate_reversal(sale_id, &request)?;
    let request_payload = serde_json::to_string(&request)
        .map_err(|_| "No se pudo validar la solicitud de devolución.".to_owned())?;

    if let Some((existing_sale_id, existing_payload)) =
        find_reversal_by_key(pool, &request.idempotency_key).await?
    {
        if existing_sale_id == sale_id && existing_payload == request_payload {
            return sales_repository::find_sale(pool, sale_id)
                .await?
                .ok_or_else(|| "La venta ya devuelta no pudo consultarse.".to_owned());
        }
        return Err("La clave ya se usó para otra devolución.".to_owned());
    }

    let mut transaction = pool
        .begin()
        .await
        .map_err(|_| "No se pudo iniciar la devolución.".to_owned())?;
    let sale = sqlx::query(
        "SELECT status, return_status, total_cents, cash_session_id, \
         COALESCE(receipt_number, id) AS receipt_number \
         FROM sales WHERE id = ?",
    )
    .bind(sale_id)
    .fetch_optional(&mut *transaction)
    .await
    .map_err(|_| "No se pudo consultar la venta.".to_owned())?
    .ok_or_else(|| "La venta no existe.".to_owned())?;
    let status: String = sale
        .try_get("status")
        .map_err(|_| "No se pudo leer el estado de la venta.".to_owned())?;
    let return_status: String = sale
        .try_get("return_status")
        .map_err(|_| "No se pudo leer el estado de devolución.".to_owned())?;
    if status != "completed" || return_status != "active" {
        if return_status == "partial" {
            return Err(
                "La venta ya tiene una devolución parcial. Devuelve las cantidades restantes desde la opción de devolución parcial."
                    .to_owned(),
            );
        }
        return Err("La venta ya fue cancelada o devuelta.".to_owned());
    }
    let total_cents: i64 = sale
        .try_get("total_cents")
        .map_err(|_| "No se pudo leer el total de la venta.".to_owned())?;
    let original_cash_session_id: Option<String> = sale
        .try_get("cash_session_id")
        .map_err(|_| "No se pudo leer la caja de la venta.".to_owned())?;
    let receipt_number: String = sale
        .try_get("receipt_number")
        .map_err(|_| "No se pudo leer el folio de la venta.".to_owned())?;

    let payments = sqlx::query("SELECT method, amount_cents FROM payments WHERE sale_id = ?")
        .bind(sale_id)
        .fetch_all(&mut *transaction)
        .await
        .map_err(|_| "No se pudieron consultar los pagos de la venta.".to_owned())?;
    let payment_amounts = payments
        .iter()
        .map(|payment| {
            payment
                .try_get::<i64, _>("amount_cents")
                .map_err(|_| "No se pudo leer un importe de pago.".to_owned())
        })
        .collect::<Result<Vec<_>, _>>()?;
    let payment_total = sum(payment_amounts.into_iter())?;
    if payment_total != total_cents || payments.is_empty() {
        return Err("Los pagos de la venta no coinciden con el total registrado.".to_owned());
    }

    let mut has_cash_payment = false;
    for payment in &payments {
        let method: String = payment
            .try_get("method")
            .map_err(|_| "No se pudo leer un método de pago.".to_owned())?;
        let amount_cents: i64 = payment
            .try_get("amount_cents")
            .map_err(|_| "No se pudo leer un importe de pago.".to_owned())?;
        if !matches!(method.as_str(), "cash" | "card" | "transfer") || amount_cents <= 0 {
            return Err("La venta contiene un pago no válido para devolución.".to_owned());
        }
        has_cash_payment |= method == "cash";
    }
    let reversal_cash_session_id = if has_cash_payment {
        let original_cash_session_id = original_cash_session_id
            .as_deref()
            .ok_or_else(|| "La venta no tiene una caja asociada al pago en efectivo.".to_owned())?;
        let register_id: String =
            sqlx::query_scalar("SELECT register_id FROM cash_sessions WHERE id = ?")
                .bind(original_cash_session_id)
                .fetch_optional(&mut *transaction)
                .await
                .map_err(|_| "No se pudo consultar la caja original.".to_owned())?
                .ok_or_else(|| "La caja original de la venta ya no existe.".to_owned())?;
        Some(
            sqlx::query_scalar::<_, String>(
                "SELECT id FROM cash_sessions WHERE register_id = ? AND status = 'open'",
            )
            .bind(register_id)
            .fetch_optional(&mut *transaction)
            .await
            .map_err(|_| "No se pudo buscar un turno abierto para el reembolso.".to_owned())?
            .ok_or_else(|| {
                "Abre un turno en la caja original antes de devolver efectivo.".to_owned()
            })?,
        )
    } else {
        None
    };

    let inventory_tracking: bool =
        sqlx::query_scalar("SELECT tracking_enabled FROM inventory_settings WHERE id = 'default'")
            .fetch_optional(&mut *transaction)
            .await
            .map_err(|_| "No se pudo consultar la configuración de inventario.".to_owned())?
            .ok_or_else(|| "Falta completar la configuración de inventario.".to_owned())?;

    let reversal_id = Uuid::new_v4().to_string();
    let new_status = if request.kind == "void" {
        "voided"
    } else {
        "refunded"
    };
    sqlx::query(
        "INSERT INTO sale_reversals \
         (id, sale_id, user_id, cash_session_id, kind, amount_cents, reason, idempotency_key, request_payload) \
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&reversal_id)
    .bind(sale_id)
    .bind(&user.id)
    .bind(&reversal_cash_session_id)
    .bind(&request.kind)
    .bind(total_cents)
    .bind(request.reason.trim())
    .bind(&request.idempotency_key)
    .bind(&request_payload)
    .execute(&mut *transaction)
    .await
    .map_err(|_| "No se pudo registrar la devolución; verifica el estado de la venta.".to_owned())?;

    for (index, payment) in payments.iter().enumerate() {
        let method: String = payment
            .try_get("method")
            .map_err(|_| "No se pudo leer un método de pago.".to_owned())?;
        let amount_cents: i64 = payment
            .try_get("amount_cents")
            .map_err(|_| "No se pudo leer un importe de pago.".to_owned())?;
        sqlx::query(
            "INSERT INTO sale_reversal_payments (id, reversal_id, method, amount_cents) \
             VALUES (?, ?, ?, ?)",
        )
        .bind(Uuid::new_v4().to_string())
        .bind(&reversal_id)
        .bind(&method)
        .bind(amount_cents)
        .execute(&mut *transaction)
        .await
        .map_err(|_| "No se pudo guardar el detalle del reembolso.".to_owned())?;
        if method == "cash" {
            let cash_session_id = reversal_cash_session_id.as_deref().ok_or_else(|| {
                "No se encontró un turno abierto para devolver efectivo.".to_owned()
            })?;
            sqlx::query(
                "INSERT INTO cash_movements \
                 (id, cash_session_id, user_id, movement_type, amount_cents, sale_id, notes, idempotency_key) \
                 VALUES (?, ?, ?, 'cash_out', ?, ?, ?, ?)",
            )
            .bind(Uuid::new_v4().to_string())
            .bind(cash_session_id)
            .bind(&user.id)
            .bind(amount_cents)
            .bind(sale_id)
            .bind(format!("Reembolso de venta {receipt_number}"))
            .bind(format!("reversal-{}-{index}", request.idempotency_key))
            .execute(&mut *transaction)
            .await
            .map_err(|_| "No se pudo registrar la salida de efectivo del reembolso.".to_owned())?;
        }
    }

    if inventory_tracking {
        let items = sqlx::query(
            "SELECT product_id, quantity, unit_cost_cents, product_name \
             FROM sale_items WHERE sale_id = ? ORDER BY rowid",
        )
        .bind(sale_id)
        .fetch_all(&mut *transaction)
        .await
        .map_err(|_| "No se pudieron consultar los productos de la venta.".to_owned())?;
        for item in items {
            let product_id: String = item
                .try_get("product_id")
                .map_err(|_| "No se pudo leer un producto devuelto.".to_owned())?;
            let quantity: f64 = item
                .try_get("quantity")
                .map_err(|_| "No se pudo leer la cantidad devuelta.".to_owned())?;
            let unit_cost_cents: Option<i64> = item
                .try_get("unit_cost_cents")
                .map_err(|_| "No se pudo leer el costo histórico del producto.".to_owned())?;
            let product_name: String = item
                .try_get("product_name")
                .map_err(|_| "No se pudo leer un producto devuelto.".to_owned())?;
            let update = sqlx::query(
                "UPDATE inventory SET quantity = quantity + ?, updated_at = CURRENT_TIMESTAMP \
                 WHERE product_id = ?",
            )
            .bind(quantity)
            .bind(&product_id)
            .execute(&mut *transaction)
            .await
            .map_err(|_| "No se pudo reintegrar la existencia devuelta.".to_owned())?;
            if update.rows_affected() != 1 {
                return Err(format!(
                    "No existe inventario para reintegrar {product_name}."
                ));
            }
            sqlx::query(
                "INSERT INTO inventory_movements \
                 (id, product_id, user_id, movement_type, quantity, unit_cost_cents, reference_type, reference_id, notes) \
                 VALUES (?, ?, ?, 'return', ?, ?, 'sale_reversal', ?, ?)",
            )
            .bind(Uuid::new_v4().to_string())
            .bind(product_id)
            .bind(&user.id)
            .bind(quantity)
            .bind(unit_cost_cents)
            .bind(&reversal_id)
            .bind(format!("Reintegro de venta {receipt_number}"))
            .execute(&mut *transaction)
            .await
            .map_err(|_| "No se pudo registrar el movimiento de devolución.".to_owned())?;
        }
    }

    let return_status = if request.kind == "void" {
        "voided"
    } else {
        "returned"
    };
    sqlx::query(
        "UPDATE sale_items SET quantity_returned_units = CAST(ROUND(quantity * 10000) AS INTEGER) \
         WHERE sale_id = ? AND quantity_returned_units = 0",
    )
    .bind(sale_id)
    .execute(&mut *transaction)
    .await
    .map_err(|_| "No se pudieron actualizar las cantidades devueltas.".to_owned())?;
    let update = sqlx::query(
        "UPDATE sales SET status = ?, return_status = ? \
         WHERE id = ? AND status = 'completed' AND return_status = 'active'",
    )
    .bind(new_status)
    .bind(return_status)
    .bind(sale_id)
    .execute(&mut *transaction)
    .await
    .map_err(|_| "No se pudo actualizar el estado de la venta.".to_owned())?;
    if update.rows_affected() != 1 {
        return Err("La venta ya fue cancelada o devuelta.".to_owned());
    }

    record_audit(
        &mut transaction,
        &user,
        if request.kind == "void" {
            "sale.voided"
        } else {
            "sale.refunded"
        },
        "sale",
        sale_id,
    )
    .await?;
    transaction
        .commit()
        .await
        .map_err(|_| "No se pudo confirmar la devolución.".to_owned())?;

    sales_repository::find_sale(pool, sale_id)
        .await?
        .ok_or_else(|| "La venta se devolvió, pero no se pudo volver a consultar.".to_owned())
}

pub async fn return_sale(
    pool: &SqlitePool,
    sessions: &AuthSessionStore,
    session_token: &str,
    sale_id: &str,
    request: ReturnSaleRequest,
) -> Result<SaleRecord, String> {
    let user = authorize(pool, sessions, session_token, "sales:refund").await?;
    validate_partial_return(sale_id, &request)?;
    let request_payload = serde_json::to_string(&request)
        .map_err(|_| "No se pudo validar la solicitud de devolución.".to_owned())?;

    if let Some((existing_sale_id, existing_payload)) =
        find_partial_return_by_key(pool, &request.idempotency_key).await?
    {
        if existing_sale_id == sale_id && existing_payload == request_payload {
            return sales_repository::find_sale(pool, sale_id)
                .await?
                .ok_or_else(|| "La devolución ya registrada no pudo consultarse.".to_owned());
        }
        return Err("La clave ya se usó para otra devolución.".to_owned());
    }

    let mut transaction = pool
        .begin()
        .await
        .map_err(|_| "No se pudo iniciar la devolución.".to_owned())?;
    let sale = sqlx::query(
        "SELECT status, return_status, total_cents, cash_session_id, \
         COALESCE(receipt_number, id) AS receipt_number \
         FROM sales WHERE id = ?",
    )
    .bind(sale_id)
    .fetch_optional(&mut *transaction)
    .await
    .map_err(|_| "No se pudo consultar la venta.".to_owned())?
    .ok_or_else(|| "La venta no existe.".to_owned())?;
    let status: String = sale
        .try_get("status")
        .map_err(|_| "No se pudo leer el estado de la venta.".to_owned())?;
    let return_status: String = sale
        .try_get("return_status")
        .map_err(|_| "No se pudo leer el estado de devolución.".to_owned())?;
    if status != "completed" || !matches!(return_status.as_str(), "active" | "partial") {
        return Err("La venta ya fue cancelada o devuelta por completo.".to_owned());
    }
    let sale_total_cents: i64 = sale
        .try_get("total_cents")
        .map_err(|_| "No se pudo leer el total de la venta.".to_owned())?;
    let original_cash_session_id: Option<String> = sale
        .try_get("cash_session_id")
        .map_err(|_| "No se pudo leer la caja de la venta.".to_owned())?;
    let receipt_number: String = sale
        .try_get("receipt_number")
        .map_err(|_| "No se pudo leer el folio de la venta.".to_owned())?;

    let prior_returned_cents: i64 = sqlx::query_scalar(
        "SELECT COALESCE(SUM(amount_cents), 0) FROM sale_partial_returns WHERE sale_id = ?",
    )
    .bind(sale_id)
    .fetch_one(&mut *transaction)
    .await
    .map_err(|_| "No se pudieron consultar las devoluciones previas.".to_owned())?;
    let remaining_sale_cents = sale_total_cents
        .checked_sub(prior_returned_cents)
        .ok_or_else(|| "El historial de devoluciones excede el total de la venta.".to_owned())?;

    let original_payment_rows = sqlx::query(
        "SELECT method, SUM(amount_cents) AS amount_cents FROM payments \
         WHERE sale_id = ? GROUP BY method ORDER BY method",
    )
    .bind(sale_id)
    .fetch_all(&mut *transaction)
    .await
    .map_err(|_| "No se pudieron consultar los pagos originales.".to_owned())?;
    let original_payments = original_payment_rows
        .iter()
        .map(|row| {
            Ok((
                row.try_get::<String, _>("method")
                    .map_err(|_| "No se pudo leer un método de pago.".to_owned())?,
                row.try_get::<i64, _>("amount_cents")
                    .map_err(|_| "No se pudo leer un importe de pago.".to_owned())?,
            ))
        })
        .collect::<Result<Vec<_>, String>>()?;
    if original_payments.is_empty()
        || sum(original_payments.iter().map(|(_, amount)| *amount))? != sale_total_cents
    {
        return Err("Los pagos originales no coinciden con el total de la venta.".to_owned());
    }

    let prior_payment_rows = sqlx::query(
        "SELECT sale_partial_return_payments.method, \
         SUM(sale_partial_return_payments.amount_cents) AS amount_cents \
         FROM sale_partial_return_payments \
         JOIN sale_partial_returns ON sale_partial_returns.id = sale_partial_return_payments.return_id \
         WHERE sale_partial_returns.sale_id = ? \
         GROUP BY sale_partial_return_payments.method",
    )
    .bind(sale_id)
    .fetch_all(&mut *transaction)
    .await
    .map_err(|_| "No se pudieron consultar los reembolsos previos.".to_owned())?;
    let prior_payments = prior_payment_rows
        .iter()
        .map(|row| {
            Ok((
                row.try_get::<String, _>("method")
                    .map_err(|_| "No se pudo leer un método reembolsado.".to_owned())?,
                row.try_get::<i64, _>("amount_cents")
                    .map_err(|_| "No se pudo leer un importe reembolsado.".to_owned())?,
            ))
        })
        .collect::<Result<Vec<_>, String>>()?;
    let payment_balances = original_payments
        .iter()
        .map(|(method, amount)| {
            let prior = prior_payments
                .iter()
                .filter(|(prior_method, _)| prior_method == method)
                .map(|(_, prior_amount)| *prior_amount)
                .try_fold(0_i64, |total, value| total.checked_add(value))
                .ok_or_else(|| {
                    "El historial de reembolsos excede el rango permitido.".to_owned()
                })?;
            let remaining = amount
                .checked_sub(prior)
                .ok_or_else(|| "Los reembolsos exceden un método de pago original.".to_owned())?;
            if remaining < 0 {
                return Err("Los reembolsos exceden un método de pago original.".to_owned());
            }
            Ok((method.clone(), remaining))
        })
        .collect::<Result<Vec<_>, String>>()?;
    if sum(payment_balances.iter().map(|(_, amount)| *amount))? != remaining_sale_cents {
        return Err("El saldo reembolsable no coincide con los pagos originales.".to_owned());
    }

    let mut returned_lines = Vec::with_capacity(request.items.len());
    for requested_item in &request.items {
        let quantity_units = quantity_to_units(requested_item.quantity)?;
        let row = sqlx::query(
            "SELECT id, product_id, product_name, quantity, unit_cost_cents, \
             quantity_returned_units, discount_cents, tax_cents, line_total_cents \
             FROM sale_items WHERE id = ? AND sale_id = ?",
        )
        .bind(&requested_item.sale_item_id)
        .bind(sale_id)
        .fetch_optional(&mut *transaction)
        .await
        .map_err(|_| "No se pudo consultar una línea de la venta.".to_owned())?
        .ok_or_else(|| "Uno de los productos no pertenece a esta venta.".to_owned())?;
        let total_quantity: f64 = row
            .try_get("quantity")
            .map_err(|_| "No se pudo leer la cantidad original.".to_owned())?;
        let total_units = quantity_to_units(total_quantity)?;
        let returned_units: i64 = row
            .try_get("quantity_returned_units")
            .map_err(|_| "No se pudo leer la cantidad devuelta.".to_owned())?;
        let remaining_units = total_units
            .checked_sub(returned_units)
            .ok_or_else(|| "El historial de cantidades devueltas no es válido.".to_owned())?;
        if quantity_units > remaining_units {
            return Err(
                "La cantidad supera las unidades aún disponibles para devolución.".to_owned(),
            );
        }
        let new_returned_units = returned_units
            .checked_add(quantity_units)
            .ok_or_else(|| "La cantidad devuelta excede el rango permitido.".to_owned())?;
        let line_total_cents: i64 = row
            .try_get("line_total_cents")
            .map_err(|_| "No se pudo leer el importe original del producto.".to_owned())?;
        let discount_cents: i64 = row
            .try_get("discount_cents")
            .map_err(|_| "No se pudo leer el descuento original del producto.".to_owned())?;
        let tax_cents: i64 = row
            .try_get("tax_cents")
            .map_err(|_| "No se pudo leer el impuesto original del producto.".to_owned())?;
        let amount_to_refund =
            cumulative_allocation(line_total_cents, new_returned_units, total_units)?
                .checked_sub(cumulative_allocation(
                    line_total_cents,
                    returned_units,
                    total_units,
                )?)
                .ok_or_else(|| "No se pudo calcular el importe reembolsable.".to_owned())?;
        let returned_discount =
            cumulative_allocation(discount_cents, new_returned_units, total_units)?
                .checked_sub(cumulative_allocation(
                    discount_cents,
                    returned_units,
                    total_units,
                )?)
                .ok_or_else(|| "No se pudo calcular el descuento devuelto.".to_owned())?;
        let returned_tax = cumulative_allocation(tax_cents, new_returned_units, total_units)?
            .checked_sub(cumulative_allocation(
                tax_cents,
                returned_units,
                total_units,
            )?)
            .ok_or_else(|| "No se pudo calcular el impuesto devuelto.".to_owned())?;
        let update = sqlx::query(
            "UPDATE sale_items SET quantity_returned_units = quantity_returned_units + ? \
             WHERE id = ? AND sale_id = ? \
             AND quantity_returned_units + ? <= CAST(ROUND(quantity * 10000) AS INTEGER)",
        )
        .bind(quantity_units)
        .bind(&requested_item.sale_item_id)
        .bind(sale_id)
        .bind(quantity_units)
        .execute(&mut *transaction)
        .await
        .map_err(|_| "No se pudo reservar la cantidad para devolver.".to_owned())?;
        if update.rows_affected() != 1 {
            return Err("La cantidad ya fue devuelta o excede el saldo de la línea.".to_owned());
        }

        returned_lines.push(PartialReturnLine {
            sale_item_id: requested_item.sale_item_id.clone(),
            product_id: row
                .try_get("product_id")
                .map_err(|_| "No se pudo leer el producto devuelto.".to_owned())?,
            product_name: row
                .try_get("product_name")
                .map_err(|_| "No se pudo leer el producto devuelto.".to_owned())?,
            unit_cost_cents: row
                .try_get("unit_cost_cents")
                .map_err(|_| "No se pudo leer el costo histórico.".to_owned())?,
            quantity_units,
            amount_cents: amount_to_refund,
            discount_cents: returned_discount,
            tax_cents: returned_tax,
        });
    }

    let amount_cents = sum(returned_lines.iter().map(|line| line.amount_cents))?;
    let discount_cents = sum(returned_lines.iter().map(|line| line.discount_cents))?;
    let tax_cents = sum(returned_lines.iter().map(|line| line.tax_cents))?;
    if amount_cents > remaining_sale_cents {
        return Err("El reembolso excede el importe aún reembolsable.".to_owned());
    }
    let return_payments = allocate_refund_payments(&payment_balances, amount_cents)?;
    let cash_refund = return_payments
        .iter()
        .find(|(method, _)| method == "cash")
        .map(|(_, amount)| *amount)
        .unwrap_or(0);
    let return_cash_session_id = if cash_refund > 0 {
        let original_cash_session_id = original_cash_session_id
            .as_deref()
            .ok_or_else(|| "La venta no tiene una caja asociada al pago en efectivo.".to_owned())?;
        let register_id: String =
            sqlx::query_scalar("SELECT register_id FROM cash_sessions WHERE id = ?")
                .bind(original_cash_session_id)
                .fetch_optional(&mut *transaction)
                .await
                .map_err(|_| "No se pudo consultar la caja original.".to_owned())?
                .ok_or_else(|| "La caja original de la venta ya no existe.".to_owned())?;
        Some(
            sqlx::query_scalar::<_, String>(
                "SELECT id FROM cash_sessions WHERE register_id = ? AND status = 'open'",
            )
            .bind(register_id)
            .fetch_optional(&mut *transaction)
            .await
            .map_err(|_| "No se pudo buscar un turno abierto para el reembolso.".to_owned())?
            .ok_or_else(|| {
                "Abre un turno en la caja original antes de devolver efectivo.".to_owned()
            })?,
        )
    } else {
        None
    };
    let inventory_tracking: bool =
        sqlx::query_scalar("SELECT tracking_enabled FROM inventory_settings WHERE id = 'default'")
            .fetch_optional(&mut *transaction)
            .await
            .map_err(|_| "No se pudo consultar la configuración de inventario.".to_owned())?
            .ok_or_else(|| "Falta completar la configuración de inventario.".to_owned())?;

    let return_id = Uuid::new_v4().to_string();
    sqlx::query(
        "INSERT INTO sale_partial_returns \
         (id, sale_id, user_id, cash_session_id, amount_cents, discount_cents, tax_cents, \
          reason, idempotency_key, request_payload) \
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&return_id)
    .bind(sale_id)
    .bind(&user.id)
    .bind(&return_cash_session_id)
    .bind(amount_cents)
    .bind(discount_cents)
    .bind(tax_cents)
    .bind(request.reason.trim())
    .bind(&request.idempotency_key)
    .bind(&request_payload)
    .execute(&mut *transaction)
    .await
    .map_err(|_| "No se pudo registrar la devolución; verifica la clave y el estado.".to_owned())?;

    for line in &returned_lines {
        sqlx::query(
            "INSERT INTO sale_partial_return_items \
             (id, return_id, sale_id, sale_item_id, quantity_units, amount_cents, discount_cents, tax_cents) \
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(Uuid::new_v4().to_string())
        .bind(&return_id)
        .bind(sale_id)
        .bind(&line.sale_item_id)
        .bind(line.quantity_units)
        .bind(line.amount_cents)
        .bind(line.discount_cents)
        .bind(line.tax_cents)
        .execute(&mut *transaction)
        .await
        .map_err(|_| "No se pudo guardar el detalle de productos devueltos.".to_owned())?;
        if inventory_tracking {
            let quantity = line.quantity_units as f64 / 10_000.0;
            let update = sqlx::query(
                "UPDATE inventory SET quantity = quantity + ?, updated_at = CURRENT_TIMESTAMP \
                 WHERE product_id = ?",
            )
            .bind(quantity)
            .bind(&line.product_id)
            .execute(&mut *transaction)
            .await
            .map_err(|_| "No se pudo reintegrar la existencia devuelta.".to_owned())?;
            if update.rows_affected() != 1 {
                return Err(format!(
                    "No existe inventario para reintegrar {}.",
                    line.product_name
                ));
            }
            sqlx::query(
                "INSERT INTO inventory_movements \
                 (id, product_id, user_id, movement_type, quantity, unit_cost_cents, \
                  reference_type, reference_id, notes) \
                 VALUES (?, ?, ?, 'return', ?, ?, 'sale_partial_return', ?, ?)",
            )
            .bind(Uuid::new_v4().to_string())
            .bind(&line.product_id)
            .bind(&user.id)
            .bind(quantity)
            .bind(line.unit_cost_cents)
            .bind(&return_id)
            .bind(format!("Devolución de venta {receipt_number}"))
            .execute(&mut *transaction)
            .await
            .map_err(|_| "No se pudo registrar el movimiento de devolución.".to_owned())?;
        }
    }

    for (index, (method, amount)) in return_payments.iter().enumerate() {
        sqlx::query(
            "INSERT INTO sale_partial_return_payments (id, return_id, method, amount_cents) \
             VALUES (?, ?, ?, ?)",
        )
        .bind(Uuid::new_v4().to_string())
        .bind(&return_id)
        .bind(method)
        .bind(amount)
        .execute(&mut *transaction)
        .await
        .map_err(|_| "No se pudo guardar el método del reembolso.".to_owned())?;
        if method == "cash" {
            let cash_session_id = return_cash_session_id.as_deref().ok_or_else(|| {
                "No se encontró un turno abierto para devolver efectivo.".to_owned()
            })?;
            sqlx::query(
                "INSERT INTO cash_movements \
                 (id, cash_session_id, user_id, movement_type, amount_cents, sale_id, notes, idempotency_key) \
                 VALUES (?, ?, ?, 'cash_out', ?, ?, ?, ?)",
            )
            .bind(Uuid::new_v4().to_string())
            .bind(cash_session_id)
            .bind(&user.id)
            .bind(amount)
            .bind(sale_id)
            .bind(format!("Devolución de venta {receipt_number}"))
            .bind(format!("partial-return-{}-{index}", request.idempotency_key))
            .execute(&mut *transaction)
            .await
            .map_err(|_| "No se pudo registrar la salida de efectivo del reembolso.".to_owned())?;
        }
    }

    let remaining_lines: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM sale_items \
         WHERE sale_id = ? \
         AND quantity_returned_units < CAST(ROUND(quantity * 10000) AS INTEGER)",
    )
    .bind(sale_id)
    .fetch_one(&mut *transaction)
    .await
    .map_err(|_| "No se pudo comprobar el saldo de cantidades.".to_owned())?;
    let new_return_status = if remaining_lines == 0 {
        "returned"
    } else {
        "partial"
    };
    let update = sqlx::query(
        "UPDATE sales SET return_status = ?, \
         status = CASE WHEN ? = 'returned' THEN 'refunded' ELSE status END \
         WHERE id = ? AND status = 'completed' AND return_status IN ('active', 'partial')",
    )
    .bind(new_return_status)
    .bind(new_return_status)
    .bind(sale_id)
    .execute(&mut *transaction)
    .await
    .map_err(|_| "No se pudo actualizar el estado de la venta.".to_owned())?;
    if update.rows_affected() != 1 {
        return Err("La venta ya fue cancelada o devuelta por completo.".to_owned());
    }

    record_audit(
        &mut transaction,
        &user,
        if new_return_status == "returned" {
            "sale.refunded"
        } else {
            "sale.partially_refunded"
        },
        "sale",
        sale_id,
    )
    .await?;
    transaction
        .commit()
        .await
        .map_err(|_| "No se pudo confirmar la devolución.".to_owned())?;

    sales_repository::find_sale(pool, sale_id)
        .await?
        .ok_or_else(|| "La devolución se registró, pero no se pudo volver a consultar.".to_owned())
}

async fn find_reversal_by_key(
    pool: &SqlitePool,
    idempotency_key: &str,
) -> Result<Option<(String, String)>, String> {
    sqlx::query("SELECT sale_id, request_payload FROM sale_reversals WHERE idempotency_key = ?")
        .bind(idempotency_key)
        .fetch_optional(pool)
        .await
        .map_err(|_| "No se pudo comprobar la clave de devolución.".to_owned())?
        .map(|row| {
            Ok((
                row.try_get("sale_id")
                    .map_err(|_| "No se pudo leer la devolución.".to_owned())?,
                row.try_get("request_payload")
                    .map_err(|_| "No se pudo leer la devolución.".to_owned())?,
            ))
        })
        .transpose()
}

async fn find_partial_return_by_key(
    pool: &SqlitePool,
    idempotency_key: &str,
) -> Result<Option<(String, String)>, String> {
    sqlx::query(
        "SELECT sale_id, request_payload FROM sale_partial_returns WHERE idempotency_key = ?",
    )
    .bind(idempotency_key)
    .fetch_optional(pool)
    .await
    .map_err(|_| "No se pudo comprobar la clave de devolución.".to_owned())?
    .map(|row| {
        Ok((
            row.try_get("sale_id")
                .map_err(|_| "No se pudo leer la devolución.".to_owned())?,
            row.try_get("request_payload")
                .map_err(|_| "No se pudo leer la devolución.".to_owned())?,
        ))
    })
    .transpose()
}

fn validate_reversal(sale_id: &str, request: &ReverseSaleRequest) -> Result<(), String> {
    if sale_id.trim().is_empty() {
        return Err("La venta seleccionada no es válida.".to_owned());
    }
    if !matches!(request.kind.as_str(), "void" | "refund") {
        return Err("El tipo de operación no es válido.".to_owned());
    }
    if !(16..=64).contains(&request.idempotency_key.len())
        || !request
            .idempotency_key
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-')
    {
        return Err("La clave de devolución no es válida.".to_owned());
    }
    if request.reason.trim().is_empty() || request.reason.chars().count() > 500 {
        return Err("Indica un motivo de hasta 500 caracteres.".to_owned());
    }
    Ok(())
}

fn validate_partial_return(sale_id: &str, request: &ReturnSaleRequest) -> Result<(), String> {
    if sale_id.trim().is_empty() {
        return Err("La venta seleccionada no es válida.".to_owned());
    }
    if !(16..=64).contains(&request.idempotency_key.len())
        || !request
            .idempotency_key
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-')
    {
        return Err("La clave de devolución no es válida.".to_owned());
    }
    if request.reason.trim().is_empty() || request.reason.chars().count() > 500 {
        return Err("Indica un motivo de hasta 500 caracteres.".to_owned());
    }
    if request.items.is_empty() || request.items.len() > 100 {
        return Err("Selecciona entre uno y 100 productos para devolver.".to_owned());
    }
    let mut item_ids = request
        .items
        .iter()
        .map(|item| item.sale_item_id.as_str())
        .collect::<Vec<_>>();
    if item_ids.iter().any(|item_id| item_id.trim().is_empty()) {
        return Err("Una línea de devolución no tiene un identificador válido.".to_owned());
    }
    item_ids.sort_unstable();
    if item_ids.windows(2).any(|pair| pair[0] == pair[1]) {
        return Err("Cada producto debe aparecer una sola vez por devolución.".to_owned());
    }
    for item in &request.items {
        quantity_to_units(item.quantity)?;
    }
    Ok(())
}

fn quantity_to_units(quantity: f64) -> Result<i64, String> {
    if !quantity.is_finite() || quantity <= 0.0 || quantity > 1_000_000.0 {
        return Err("La cantidad devuelta no es válida.".to_owned());
    }
    let scaled_quantity = quantity * 10_000.0;
    if (scaled_quantity - scaled_quantity.round()).abs() > 0.000_001 {
        return Err("Las cantidades admiten hasta cuatro decimales.".to_owned());
    }
    i64::try_from(scaled_quantity.round() as i128)
        .map_err(|_| "La cantidad devuelta excede el rango permitido.".to_owned())
}

fn cumulative_allocation(
    amount_cents: i64,
    cumulative_units: i64,
    total_units: i64,
) -> Result<i64, String> {
    if amount_cents < 0
        || total_units <= 0
        || cumulative_units < 0
        || cumulative_units > total_units
    {
        return Err("Los importes históricos de la línea no son válidos.".to_owned());
    }
    if cumulative_units == total_units {
        return Ok(amount_cents);
    }
    let numerator = i128::from(amount_cents) * i128::from(cumulative_units);
    let rounded = (numerator + i128::from(total_units / 2)) / i128::from(total_units);
    i64::try_from(rounded)
        .map_err(|_| "El importe reembolsable excede el rango permitido.".to_owned())
}

fn allocate_refund_payments(
    payment_balances: &[(String, i64)],
    amount_cents: i64,
) -> Result<Vec<(String, i64)>, String> {
    if amount_cents < 0 {
        return Err("El importe del reembolso no es válido.".to_owned());
    }
    if amount_cents == 0 {
        return Ok(Vec::new());
    }
    let available_cents = sum(payment_balances.iter().map(|(_, amount)| *amount))?;
    if available_cents <= 0 || amount_cents > available_cents {
        return Err("El reembolso excede los pagos aún disponibles.".to_owned());
    }

    let mut allocated = 0_i64;
    let mut shares = Vec::with_capacity(payment_balances.len());
    for (index, (method, balance)) in payment_balances.iter().enumerate() {
        if !matches!(method.as_str(), "cash" | "card" | "transfer") || *balance < 0 {
            return Err("El historial contiene un método o saldo de pago inválido.".to_owned());
        }
        let numerator = i128::from(amount_cents) * i128::from(*balance);
        let share = i64::try_from(numerator / i128::from(available_cents))
            .map_err(|_| "El importe reembolsable excede el rango permitido.".to_owned())?;
        allocated = allocated
            .checked_add(share)
            .ok_or_else(|| "El importe reembolsable excede el rango permitido.".to_owned())?;
        shares.push((
            index,
            method.clone(),
            share,
            numerator % i128::from(available_cents),
        ));
    }
    let remaining_cents = usize::try_from(amount_cents - allocated)
        .map_err(|_| "El importe reembolsable excede el rango permitido.".to_owned())?;
    shares.sort_by(|left, right| {
        right
            .3
            .cmp(&left.3)
            .then_with(|| left.1.cmp(&right.1))
            .then_with(|| left.0.cmp(&right.0))
    });
    for share in shares.iter_mut().take(remaining_cents) {
        share.2 += 1;
    }
    let mut result = shares
        .into_iter()
        .filter(|(_, _, amount, _)| *amount > 0)
        .map(|(_, method, amount, _)| (method, amount))
        .collect::<Vec<_>>();
    result.sort_by(|left, right| left.0.cmp(&right.0));
    if sum(result.iter().map(|(_, amount)| *amount))? != amount_cents {
        return Err("No se pudo asignar el reembolso a los métodos originales.".to_owned());
    }
    Ok(result)
}

fn validate_request(request: &CreateSaleRequest) -> Result<(), String> {
    if !(16..=64).contains(&request.idempotency_key.len())
        || !request
            .idempotency_key
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-')
    {
        return Err("La clave de la venta no es válida.".to_owned());
    }
    if request.items.is_empty() || request.items.len() > 100 {
        return Err("La venta debe incluir entre 1 y 100 productos.".to_owned());
    }
    if request.payments.is_empty() || request.payments.len() > 3 {
        return Err("La venta debe incluir entre uno y tres pagos.".to_owned());
    }
    let mut payment_methods = Vec::with_capacity(request.payments.len());
    for payment in &request.payments {
        if !matches!(payment.method.as_str(), "cash" | "card" | "transfer")
            || payment.amount_cents <= 0
            || payment_methods.contains(&payment.method.as_str())
        {
            return Err("Los métodos y montos de pago no son válidos.".to_owned());
        }
        payment_methods.push(payment.method.as_str());
        match (payment.method.as_str(), payment.cash_received_cents) {
            ("cash", Some(received)) if received >= payment.amount_cents => {}
            ("cash", _) => {
                return Err("Indica efectivo suficiente para el pago en efectivo.".to_owned());
            }
            (_, None) => {}
            (_, Some(_)) => {
                return Err("El efectivo recibido sólo aplica a pagos en efectivo.".to_owned());
            }
        }
        if payment.cash_received_cents.is_some_and(|amount| amount < 0) {
            return Err("El efectivo recibido no puede ser negativo.".to_owned());
        }
        if payment
            .reference
            .as_deref()
            .is_some_and(|reference| reference.chars().count() > 128)
        {
            return Err("La referencia de pago excede el máximo de 128 caracteres.".to_owned());
        }
    }
    if request
        .items
        .iter()
        .any(|item| item.product_id.trim().is_empty())
    {
        return Err("Uno de los productos no tiene un identificador válido.".to_owned());
    }
    for item in &request.items {
        if !item.quantity.is_finite()
            || item.quantity <= 0.0
            || item.quantity > 1_000_000.0
            || item.discount_cents < 0
        {
            return Err("La cantidad o el descuento de un producto no son válidos.".to_owned());
        }
        let scaled_quantity = item.quantity * 10_000.0;
        if (scaled_quantity - scaled_quantity.round()).abs() > 0.000_001 {
            return Err("Las cantidades admiten hasta cuatro decimales.".to_owned());
        }
    }
    let mut product_ids = request
        .items
        .iter()
        .map(|item| item.product_id.as_str())
        .collect::<Vec<_>>();
    product_ids.sort_unstable();
    if product_ids.windows(2).any(|pair| pair[0] == pair[1]) {
        return Err("Cada producto debe aparecer una sola vez en la venta.".to_owned());
    }
    if request.sale_discount_cents < 0 {
        return Err("El descuento de venta no puede ser negativo.".to_owned());
    }
    if request
        .customer_name
        .as_deref()
        .is_some_and(|name| name.chars().count() > 120)
    {
        return Err("El nombre del cliente excede el máximo de 120 caracteres.".to_owned());
    }
    if request
        .customer_id
        .as_deref()
        .is_some_and(|customer_id| customer_id.trim().is_empty())
    {
        return Err("El cliente seleccionado no es válido.".to_owned());
    }
    Ok(())
}

fn validate_payment_total(payments: &[PaymentRequest], total_cents: i64) -> Result<(), String> {
    let paid_cents = sum(payments.iter().map(|payment| payment.amount_cents))?;
    if total_cents <= 0 || paid_cents != total_cents {
        return Err("La suma de los pagos debe coincidir con el total de la venta.".to_owned());
    }
    Ok(())
}

fn extended_price(unit_price_cents: i64, quantity: f64) -> Result<i64, String> {
    let scaled_quantity = (quantity * 10_000.0).round() as i128;
    let extended = (i128::from(unit_price_cents) * scaled_quantity + 5_000) / 10_000;
    i64::try_from(extended)
        .map_err(|_| "El importe del producto excede el rango permitido.".to_owned())
}

fn calculate_tax(
    net_cents: i64,
    rate_basis_points: i64,
    price_includes_tax: bool,
) -> Result<i64, String> {
    if rate_basis_points == 0 || net_cents == 0 {
        return Ok(0);
    }
    let (numerator, denominator) = if price_includes_tax {
        (
            i128::from(net_cents) * i128::from(rate_basis_points),
            10_000 + i128::from(rate_basis_points),
        )
    } else {
        (
            i128::from(net_cents) * i128::from(rate_basis_points),
            10_000,
        )
    };
    i64::try_from((numerator + denominator / 2) / denominator)
        .map_err(|_| "El impuesto excede el rango permitido.".to_owned())
}

fn allocate_sale_discount(
    lines: &mut [CalculatedLine],
    discount_cents: i64,
    total_available_cents: i64,
) -> Result<(), String> {
    if discount_cents == 0 {
        return Ok(());
    }
    if total_available_cents <= 0 || discount_cents > total_available_cents {
        return Err("El descuento de venta excede el importe disponible.".to_owned());
    }

    let mut allocated = 0_i64;
    let mut remainders = Vec::with_capacity(lines.len());
    for (index, line) in lines.iter_mut().enumerate() {
        let available = line.raw_subtotal_cents - line.line_discount_cents;
        let numerator = i128::from(discount_cents) * i128::from(available);
        let share = i64::try_from(numerator / i128::from(total_available_cents))
            .map_err(|_| "El descuento excede el rango permitido.".to_owned())?;
        let remainder = numerator % i128::from(total_available_cents);
        line.allocated_sale_discount_cents = share;
        allocated = allocated
            .checked_add(share)
            .ok_or_else(|| "El descuento excede el rango permitido.".to_owned())?;
        remainders.push((index, remainder));
    }

    let remaining_cents = usize::try_from(discount_cents - allocated)
        .map_err(|_| "El descuento excede el rango permitido.".to_owned())?;
    remainders.sort_by(|left, right| right.1.cmp(&left.1).then_with(|| left.0.cmp(&right.0)));
    for (index, _) in remainders.into_iter().take(remaining_cents) {
        lines[index].allocated_sale_discount_cents += 1;
    }
    Ok(())
}

fn sum(mut values: impl Iterator<Item = i64>) -> Result<i64, String> {
    values.try_fold(0_i64, |total, value| {
        total
            .checked_add(value)
            .ok_or_else(|| "El total de la venta excede el rango permitido.".to_owned())
    })
}

async fn record_audit(
    connection: &mut SqliteConnection,
    user: &AuthenticatedUser,
    action: &str,
    entity_type: &str,
    entity_id: &str,
) -> Result<(), String> {
    sqlx::query(
        "INSERT INTO audit_log (id, user_id, action, entity_type, entity_id) VALUES (?, ?, ?, ?, ?)",
    )
    .bind(Uuid::new_v4().to_string())
    .bind(&user.id)
    .bind(action)
    .bind(entity_type)
    .bind(entity_id)
    .execute(connection)
    .await
    .map_err(|_| "No se pudo registrar la auditoría de la venta.".to_owned())?;
    Ok(())
}

fn cleaned(value: &Option<String>) -> Option<String> {
    value
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_owned)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::sales::SaleLineRequest;

    #[test]
    fn inclusive_and_exclusive_tax_round_to_cents() {
        assert_eq!(calculate_tax(11600, 1600, true).unwrap(), 1600);
        assert_eq!(calculate_tax(10000, 1600, false).unwrap(), 1600);
        assert_eq!(calculate_tax(10001, 1600, false).unwrap(), 1600);
    }

    #[test]
    fn sale_discount_is_allocated_exactly_to_lines() {
        let mut lines = vec![
            CalculatedLine {
                product_id: "a".to_owned(),
                product_name: "A".to_owned(),
                sku: "A".to_owned(),
                quantity: 1.0,
                unit_price_cents: 100,
                unit_cost_cents: 0,
                raw_subtotal_cents: 100,
                line_discount_cents: 0,
                allocated_sale_discount_cents: 0,
                tax_rate_basis_points: 0,
                price_includes_tax: false,
                tax_cents: 0,
                line_total_cents: 0,
            },
            CalculatedLine {
                product_id: "b".to_owned(),
                product_name: "B".to_owned(),
                sku: "B".to_owned(),
                quantity: 1.0,
                unit_price_cents: 200,
                unit_cost_cents: 0,
                raw_subtotal_cents: 200,
                line_discount_cents: 0,
                allocated_sale_discount_cents: 0,
                tax_rate_basis_points: 0,
                price_includes_tax: false,
                tax_cents: 0,
                line_total_cents: 0,
            },
        ];
        allocate_sale_discount(&mut lines, 50, 300).unwrap();
        assert_eq!(
            lines
                .iter()
                .map(|line| line.allocated_sale_discount_cents)
                .sum::<i64>(),
            50
        );
    }

    #[test]
    fn split_payments_must_be_valid_and_match_the_sale_total() {
        let request = |payments| CreateSaleRequest {
            idempotency_key: "valid-idempotency-key".to_owned(),
            items: vec![SaleLineRequest {
                product_id: "product".to_owned(),
                quantity: 1.0,
                discount_cents: 0,
            }],
            sale_discount_cents: 0,
            payments,
            customer_id: None,
            customer_name: None,
        };
        let split = vec![
            PaymentRequest {
                method: "cash".to_owned(),
                amount_cents: 300,
                cash_received_cents: Some(500),
                reference: None,
            },
            PaymentRequest {
                method: "card".to_owned(),
                amount_cents: 700,
                cash_received_cents: None,
                reference: Some("AUTH-42".to_owned()),
            },
        ];
        assert!(validate_request(&request(split)).is_ok());
        assert!(
            validate_payment_total(
                &[
                    PaymentRequest {
                        method: "cash".to_owned(),
                        amount_cents: 300,
                        cash_received_cents: Some(500),
                        reference: None,
                    },
                    PaymentRequest {
                        method: "card".to_owned(),
                        amount_cents: 700,
                        cash_received_cents: None,
                        reference: None,
                    },
                ],
                1_000,
            )
            .is_ok()
        );
        assert!(
            validate_payment_total(
                &[
                    PaymentRequest {
                        method: "cash".to_owned(),
                        amount_cents: 300,
                        cash_received_cents: Some(500),
                        reference: None,
                    },
                    PaymentRequest {
                        method: "card".to_owned(),
                        amount_cents: 700,
                        cash_received_cents: None,
                        reference: None,
                    },
                ],
                1_001,
            )
            .is_err()
        );
        assert!(
            validate_request(&request(vec![
                PaymentRequest {
                    method: "cash".to_owned(),
                    amount_cents: 300,
                    cash_received_cents: Some(500),
                    reference: None,
                },
                PaymentRequest {
                    method: "cash".to_owned(),
                    amount_cents: 700,
                    cash_received_cents: Some(700),
                    reference: None,
                },
            ]))
            .is_err()
        );
    }

    #[test]
    fn reversal_requests_require_a_reason_valid_key_and_supported_kind() {
        let request = |kind: &str, reason: &str, idempotency_key: &str| ReverseSaleRequest {
            idempotency_key: idempotency_key.to_owned(),
            kind: kind.to_owned(),
            reason: reason.to_owned(),
        };
        assert!(
            validate_reversal(
                "sale-id",
                &request("refund", "Producto devuelto", "refund-key-123456")
            )
            .is_ok()
        );
        assert!(
            validate_reversal("sale-id", &request("refund", "   ", "refund-key-123456")).is_err()
        );
        assert!(
            validate_reversal(
                "sale-id",
                &request("partial", "Motivo", "refund-key-123456")
            )
            .is_err()
        );
        assert!(validate_reversal("sale-id", &request("void", "Motivo", "invalid key")).is_err());
    }

    #[test]
    fn partial_refunds_allocate_historical_cents_and_split_payments_deterministically() {
        let refund_parts =
            [1_i64, 2, 3].map(|units| cumulative_allocation(1001, units, 3).unwrap());
        assert_eq!(
            [
                refund_parts[0],
                refund_parts[1] - refund_parts[0],
                refund_parts[2] - refund_parts[1],
            ],
            [334, 333, 334]
        );
        assert_eq!(
            cumulative_allocation(128, 3, 3).unwrap() - cumulative_allocation(128, 2, 3).unwrap(),
            43
        );
        assert_eq!(
            allocate_refund_payments(&[("cash".to_owned(), 500), ("card".to_owned(), 501)], 333,)
                .unwrap(),
            vec![("card".to_owned(), 167), ("cash".to_owned(), 166)]
        );
    }

    #[test]
    fn partial_return_validation_rejects_excess_precision_and_duplicate_lines() {
        assert_eq!(quantity_to_units(0.1234).unwrap(), 1234);
        assert!(quantity_to_units(0.00001).is_err());
        assert!(quantity_to_units(f64::NAN).is_err());
        let request = ReturnSaleRequest {
            idempotency_key: "partial-return-key-1234".to_owned(),
            reason: "Producto sin abrir".to_owned(),
            items: vec![
                crate::models::sales::ReturnSaleLineRequest {
                    sale_item_id: "line-1".to_owned(),
                    quantity: 1.0,
                },
                crate::models::sales::ReturnSaleLineRequest {
                    sale_item_id: "line-1".to_owned(),
                    quantity: 0.5,
                },
            ],
        };
        assert!(validate_partial_return("sale-1", &request).is_err());
    }

    #[test]
    fn partial_return_updates_sale_inventory_and_cash_atomically() {
        tauri::async_runtime::block_on(async {
            use crate::{
                database::MIGRATOR,
                models::{
                    cash::OpenCashSessionRequest,
                    sales::{PaymentRequest, ReturnSaleLineRequest, SaleLineRequest},
                },
                services::{auth, cash},
            };
            use argon2::{
                Argon2,
                password_hash::{PasswordHasher, SaltString, rand_core::OsRng},
            };
            use sqlx::{
                SqlitePool,
                sqlite::{SqliteConnectOptions, SqlitePoolOptions},
            };

            let pool: SqlitePool = SqlitePoolOptions::new()
                .max_connections(1)
                .connect_with(
                    SqliteConnectOptions::new()
                        .filename(":memory:")
                        .foreign_keys(true),
                )
                .await
                .expect("in-memory database should open");
            MIGRATOR
                .run(&pool)
                .await
                .expect("migrations should succeed");

            let salt = SaltString::generate(&mut OsRng);
            let password_hash = Argon2::default()
                .hash_password(b"StrongPasswordForTesting", &salt)
                .expect("password should be hashed")
                .to_string();
            sqlx::query(
                "INSERT INTO users (id, role_id, username, password_hash, display_name) \
                 VALUES ('return-admin', 'role-admin', 'return-admin', ?, 'Return Admin')",
            )
            .bind(password_hash)
            .execute(&pool)
            .await
            .expect("test administrator should be created");
            let sessions = AuthSessionStore::default();
            let admin = auth::login(&pool, &sessions, "return-admin", "StrongPasswordForTesting")
                .await
                .expect("test administrator should log in");

            sqlx::query(
                "INSERT INTO inventory_settings \
                 (id, tracking_enabled, default_unit, low_stock_alerts_enabled, allow_negative_stock, barcode_format) \
                 VALUES ('default', 1, 'pieza', 1, 0, 'CODE128')",
            )
            .execute(&pool)
            .await
            .expect("inventory settings should be created");
            sqlx::query(
                "INSERT INTO tax_settings \
                 (id, country_code, currency_code, taxes_enabled, prices_include_tax, default_tax_rate_basis_points) \
                 VALUES ('default', 'MX', 'MXN', 0, 0, 0)",
            )
            .execute(&pool)
            .await
            .expect("tax settings should be created");
            sqlx::query(
                "INSERT INTO cash_registers (id, name) VALUES ('return-register', 'Returns')",
            )
            .execute(&pool)
            .await
            .expect("test register should be created");
            let cash_session = cash::open_session(
                &pool,
                &sessions,
                &admin.session_token,
                OpenCashSessionRequest {
                    register_id: "return-register".to_owned(),
                    opening_balance_cents: 5_000,
                    idempotency_key: "return-cash-session-0001".to_owned(),
                },
            )
            .await
            .expect("cash session should open");

            sqlx::query(
                "INSERT INTO products (id, sku, name, cost_cents, price_cents, tax_rate_basis_points) \
                 VALUES ('return-product', 'RETURN-1', 'Return product', 400, 1_000, 0)",
            )
            .execute(&pool)
            .await
            .expect("test product should be created");
            sqlx::query(
                "INSERT INTO inventory (product_id, quantity) VALUES ('return-product', 2)",
            )
            .execute(&pool)
            .await
            .expect("test stock should be created");

            let sale = create_sale(
                &pool,
                &sessions,
                &admin.session_token,
                CreateSaleRequest {
                    idempotency_key: "return-sale-idempotency-0001".to_owned(),
                    items: vec![SaleLineRequest {
                        product_id: "return-product".to_owned(),
                        quantity: 2.0,
                        discount_cents: 0,
                    }],
                    sale_discount_cents: 0,
                    payments: vec![PaymentRequest {
                        method: "cash".to_owned(),
                        amount_cents: 2_000,
                        cash_received_cents: Some(2_000),
                        reference: None,
                    }],
                    customer_id: None,
                    customer_name: None,
                },
            )
            .await
            .expect("sale should be created");
            let return_request = || ReturnSaleRequest {
                idempotency_key: "partial-return-idempotency-0001".to_owned(),
                reason: "Producto sin abrir".to_owned(),
                items: vec![ReturnSaleLineRequest {
                    sale_item_id: sale.items[0].id.clone(),
                    quantity: 1.0,
                }],
            };

            let returned = return_sale(
                &pool,
                &sessions,
                &admin.session_token,
                &sale.id,
                return_request(),
            )
            .await
            .expect("partial return should succeed");
            assert_eq!(returned.return_status, "partial");
            assert_eq!(returned.items[0].returned_quantity, 1.0);
            assert_eq!(returned.returns[0].amount_cents, 1_000);
            assert_eq!(returned.returns[0].payments[0].method, "cash");
            assert_eq!(returned.returns[0].payments[0].amount_cents, 1_000);

            let repeated = return_sale(
                &pool,
                &sessions,
                &admin.session_token,
                &sale.id,
                return_request(),
            )
            .await
            .expect("identical retry should return the existing sale");
            assert_eq!(repeated.returns.len(), 1);
            let inventory: f64 = sqlx::query_scalar(
                "SELECT quantity FROM inventory WHERE product_id = 'return-product'",
            )
            .fetch_one(&pool)
            .await
            .expect("returned stock should be queryable");
            assert_eq!(inventory, 1.0);
            let cash_out: i64 = sqlx::query_scalar(
                "SELECT COALESCE(SUM(amount_cents), 0) FROM cash_movements \
                 WHERE cash_session_id = ? AND movement_type = 'cash_out'",
            )
            .bind(&cash_session.id)
            .fetch_one(&pool)
            .await
            .expect("cash refund should be queryable");
            assert_eq!(cash_out, 1_000);

            sqlx::query(
                "UPDATE cash_sessions SET status = 'closed', expected_balance_cents = 6_000, \
                 counted_balance_cents = 6_000, difference_cents = 0, closed_at = CURRENT_TIMESTAMP \
                 WHERE id = ?",
            )
            .bind(&cash_session.id)
            .execute(&pool)
            .await
            .expect("cash session should close");
            let rejected = return_sale(
                &pool,
                &sessions,
                &admin.session_token,
                &sale.id,
                ReturnSaleRequest {
                    idempotency_key: "partial-return-idempotency-0002".to_owned(),
                    reason: "Segundo artículo".to_owned(),
                    items: vec![ReturnSaleLineRequest {
                        sale_item_id: sale.items[0].id.clone(),
                        quantity: 1.0,
                    }],
                },
            )
            .await;
            assert!(matches!(
                rejected,
                Err(ref message) if message == "Abre un turno en la caja original antes de devolver efectivo."
            ));
            let return_count: i64 =
                sqlx::query_scalar("SELECT COUNT(*) FROM sale_partial_returns WHERE sale_id = ?")
                    .bind(&sale.id)
                    .fetch_one(&pool)
                    .await
                    .expect("return count should be queryable");
            assert_eq!(return_count, 1);
            let inventory: f64 = sqlx::query_scalar(
                "SELECT quantity FROM inventory WHERE product_id = 'return-product'",
            )
            .fetch_one(&pool)
            .await
            .expect("inventory should be queryable after a rejected return");
            assert_eq!(inventory, 1.0);

            pool.close().await;
        });
    }
}
