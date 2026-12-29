use sqlx::{Row, SqlitePool, sqlite::SqliteRow};

use crate::models::products::{ProductOption, ProductRecord, ProductSettings, TaxRateOption};

const PRODUCT_SELECT: &str = "
    SELECT
        products.id,
        products.name,
        products.sku,
        products.barcode,
        products.description,
        products.category_id,
        categories.name AS category_name,
        products.brand_id,
        brands.name AS brand_name,
        products.cost_cents,
        products.price_cents,
        COALESCE(inventory.quantity, 0) AS quantity,
        COALESCE(inventory.minimum_quantity, 0) AS minimum_quantity,
        products.unit,
        products.tax_rate_id,
        products.tax_rate_basis_points,
        products.price_includes_tax,
        products.active
    FROM products
    LEFT JOIN categories ON categories.id = products.category_id
    LEFT JOIN brands ON brands.id = products.brand_id
    LEFT JOIN inventory ON inventory.product_id = products.id
";

pub async fn list_products(
    pool: &SqlitePool,
    search: &str,
    include_inactive: bool,
) -> Result<Vec<ProductRecord>, String> {
    let search = search.trim();
    let sql = format!(
        "{PRODUCT_SELECT}
         WHERE (? = 1 OR products.active = 1)
           AND (? = '' OR products.name LIKE '%' || ? || '%' COLLATE NOCASE
                OR products.sku LIKE '%' || ? || '%' COLLATE NOCASE
                OR products.barcode LIKE '%' || ? || '%' COLLATE NOCASE)
         ORDER BY products.name COLLATE NOCASE"
    );
    let rows = sqlx::query(&sql)
        .bind(include_inactive)
        .bind(search)
        .bind(search)
        .bind(search)
        .bind(search)
        .fetch_all(pool)
        .await
        .map_err(|_| "No se pudo consultar el catálogo de productos.".to_owned())?;

    rows.into_iter().map(row_to_product).collect()
}

pub async fn find_product(
    pool: &SqlitePool,
    product_id: &str,
) -> Result<Option<ProductRecord>, String> {
    let sql = format!("{PRODUCT_SELECT} WHERE products.id = ?");
    let row = sqlx::query(&sql)
        .bind(product_id)
        .fetch_optional(pool)
        .await
        .map_err(|_| "No se pudo consultar el producto.".to_owned())?;

    row.map(row_to_product).transpose()
}

pub async fn list_categories(pool: &SqlitePool) -> Result<Vec<ProductOption>, String> {
    list_named_options(
        pool,
        "SELECT id, name FROM categories WHERE active = 1 ORDER BY name COLLATE NOCASE",
        "No se pudieron consultar las categorías.",
    )
    .await
}

pub async fn list_brands(pool: &SqlitePool) -> Result<Vec<ProductOption>, String> {
    list_named_options(
        pool,
        "SELECT id, name FROM brands WHERE active = 1 ORDER BY name COLLATE NOCASE",
        "No se pudieron consultar las marcas.",
    )
    .await
}

pub async fn product_settings(pool: &SqlitePool) -> Result<ProductSettings, String> {
    let settings = sqlx::query(
        "SELECT inventory_settings.tracking_enabled, inventory_settings.allow_negative_stock, tax_settings.taxes_enabled, \
         tax_settings.prices_include_tax, tax_settings.default_tax_rate_basis_points, \
         tax_settings.currency_code, business_profile.commercial_name, business_profile.tax_id AS business_tax_id, \
         business_profile.phone AS business_phone, business_profile.address AS business_address, \
         business_profile.postal_code AS business_postal_code, business_profile.city AS business_city, \
         business_profile.state AS business_state, receipt_settings.logo_data_uri, \
         receipt_settings.header_message, receipt_settings.footer_message, receipt_settings.paper_width_mm, \
         receipt_settings.printer_name, receipt_settings.auto_print \
         FROM inventory_settings JOIN tax_settings ON tax_settings.id = 'default' \
         JOIN business_profile ON business_profile.id = 'default' \
         JOIN receipt_settings ON receipt_settings.id = 'default' \
         WHERE inventory_settings.id = 'default'",
    )
    .fetch_optional(pool)
    .await
    .map_err(|_| "No se pudo consultar la configuración inicial.".to_owned())?
    .ok_or_else(|| "Falta completar la configuración inicial.".to_owned())?;
    let tracking_enabled: bool = settings
        .try_get("tracking_enabled")
        .map_err(|_| "No se pudo consultar la configuración de inventario.".to_owned())?;
    let allow_negative_stock: bool = settings
        .try_get("allow_negative_stock")
        .map_err(|_| "No se pudo consultar la configuración de inventario.".to_owned())?;
    let taxes_enabled: bool = settings
        .try_get("taxes_enabled")
        .map_err(|_| "No se pudo consultar la configuración fiscal.".to_owned())?;
    let prices_include_tax: bool = settings
        .try_get("prices_include_tax")
        .map_err(|_| "No se pudo consultar la configuración fiscal.".to_owned())?;
    let default_tax_rate_basis_points: i64 = settings
        .try_get("default_tax_rate_basis_points")
        .map_err(|_| "No se pudo consultar la configuración fiscal.".to_owned())?;
    let currency_code: String = settings
        .try_get("currency_code")
        .map_err(|_| "No se pudo consultar la moneda.".to_owned())?;
    let business_name: String = settings
        .try_get("commercial_name")
        .map_err(|_| "No se pudo consultar el nombre del negocio.".to_owned())?;
    let business_tax_id: Option<String> = settings
        .try_get("business_tax_id")
        .map_err(|_| "No se pudo consultar la identificación fiscal del negocio.".to_owned())?;
    let business_phone: Option<String> = settings
        .try_get("business_phone")
        .map_err(|_| "No se pudo consultar el teléfono del negocio.".to_owned())?;
    let business_address: Option<String> = settings
        .try_get("business_address")
        .map_err(|_| "No se pudo consultar el domicilio del negocio.".to_owned())?;
    let business_postal_code: Option<String> = settings
        .try_get("business_postal_code")
        .map_err(|_| "No se pudo consultar el código postal del negocio.".to_owned())?;
    let business_city: Option<String> = settings
        .try_get("business_city")
        .map_err(|_| "No se pudo consultar la ciudad del negocio.".to_owned())?;
    let business_state: Option<String> = settings
        .try_get("business_state")
        .map_err(|_| "No se pudo consultar el estado del negocio.".to_owned())?;
    let receipt_logo_data_uri: Option<String> = settings
        .try_get("logo_data_uri")
        .map_err(|_| "No se pudo consultar el logotipo del ticket.".to_owned())?;
    let receipt_header_message: Option<String> = settings
        .try_get("header_message")
        .map_err(|_| "No se pudo consultar el encabezado del ticket.".to_owned())?;
    let receipt_footer_message: Option<String> = settings
        .try_get("footer_message")
        .map_err(|_| "No se pudo consultar el mensaje final del ticket.".to_owned())?;
    let receipt_paper_width_mm: i64 = settings
        .try_get("paper_width_mm")
        .map_err(|_| "No se pudo consultar el ancho del ticket.".to_owned())?;
    let receipt_printer_name: Option<String> = settings
        .try_get("printer_name")
        .map_err(|_| "No se pudo consultar la impresora.".to_owned())?;
    let receipt_auto_print: bool = settings
        .try_get("auto_print")
        .map_err(|_| "No se pudo consultar la impresión automática.".to_owned())?;

    let rows = sqlx::query(
        "SELECT id, name, rate_basis_points, is_exempt \
         FROM tax_rates WHERE active = 1 ORDER BY rate_basis_points DESC, name COLLATE NOCASE",
    )
    .fetch_all(pool)
    .await
    .map_err(|_| "No se pudieron consultar las tasas de impuesto.".to_owned())?;

    let tax_rates = rows
        .into_iter()
        .map(|row| {
            Ok(TaxRateOption {
                id: row
                    .try_get("id")
                    .map_err(|_| "No se pudo leer una tasa fiscal.")?,
                name: row
                    .try_get("name")
                    .map_err(|_| "No se pudo leer una tasa fiscal.")?,
                rate_basis_points: row
                    .try_get("rate_basis_points")
                    .map_err(|_| "No se pudo leer una tasa fiscal.")?,
                is_exempt: row
                    .try_get("is_exempt")
                    .map_err(|_| "No se pudo leer una tasa fiscal.")?,
            })
        })
        .collect::<Result<Vec<_>, &str>>()
        .map_err(str::to_owned)?;

    Ok(ProductSettings {
        inventory_tracking_enabled: tracking_enabled,
        allow_negative_stock,
        taxes_enabled,
        prices_include_tax,
        default_tax_rate_basis_points,
        currency_code,
        business_name,
        business_tax_id,
        business_phone,
        business_address,
        business_postal_code,
        business_city,
        business_state,
        receipt_logo_data_uri,
        receipt_header_message,
        receipt_footer_message,
        receipt_paper_width_mm,
        receipt_printer_name,
        receipt_auto_print,
        tax_rates,
    })
}

async fn list_named_options(
    pool: &SqlitePool,
    sql: &str,
    error_message: &str,
) -> Result<Vec<ProductOption>, String> {
    let rows = sqlx::query(sql)
        .fetch_all(pool)
        .await
        .map_err(|_| error_message.to_owned())?;
    rows.into_iter()
        .map(|row| {
            Ok(ProductOption {
                id: row.try_get("id").map_err(|_| error_message.to_owned())?,
                name: row.try_get("name").map_err(|_| error_message.to_owned())?,
            })
        })
        .collect()
}

fn row_to_product(row: SqliteRow) -> Result<ProductRecord, String> {
    Ok(ProductRecord {
        id: row
            .try_get("id")
            .map_err(|_| "No se pudo leer un producto.".to_owned())?,
        name: row
            .try_get("name")
            .map_err(|_| "No se pudo leer un producto.".to_owned())?,
        sku: row
            .try_get("sku")
            .map_err(|_| "No se pudo leer un producto.".to_owned())?,
        barcode: row
            .try_get("barcode")
            .map_err(|_| "No se pudo leer un producto.".to_owned())?,
        description: row
            .try_get("description")
            .map_err(|_| "No se pudo leer un producto.".to_owned())?,
        category_id: row
            .try_get("category_id")
            .map_err(|_| "No se pudo leer un producto.".to_owned())?,
        category_name: row
            .try_get("category_name")
            .map_err(|_| "No se pudo leer un producto.".to_owned())?,
        brand_id: row
            .try_get("brand_id")
            .map_err(|_| "No se pudo leer un producto.".to_owned())?,
        brand_name: row
            .try_get("brand_name")
            .map_err(|_| "No se pudo leer un producto.".to_owned())?,
        cost_cents: Some(
            row.try_get("cost_cents")
                .map_err(|_| "No se pudo leer un producto.".to_owned())?,
        ),
        price_cents: row
            .try_get("price_cents")
            .map_err(|_| "No se pudo leer un producto.".to_owned())?,
        quantity: row
            .try_get("quantity")
            .map_err(|_| "No se pudo leer un producto.".to_owned())?,
        minimum_quantity: row
            .try_get("minimum_quantity")
            .map_err(|_| "No se pudo leer un producto.".to_owned())?,
        unit: row
            .try_get("unit")
            .map_err(|_| "No se pudo leer un producto.".to_owned())?,
        tax_rate_id: row
            .try_get("tax_rate_id")
            .map_err(|_| "No se pudo leer un producto.".to_owned())?,
        tax_rate_basis_points: row
            .try_get("tax_rate_basis_points")
            .map_err(|_| "No se pudo leer un producto.".to_owned())?,
        price_includes_tax: row
            .try_get("price_includes_tax")
            .map_err(|_| "No se pudo leer un producto.".to_owned())?,
        active: row
            .try_get("active")
            .map_err(|_| "No se pudo leer un producto.".to_owned())?,
    })
}
