use sqlx::{Row, SqlitePool};

use crate::models::settings::{
    BusinessSettings, InventorySettings, ReceiptSettings, SettingsRecord, TaxSettings,
};

pub async fn get_settings(pool: &SqlitePool) -> Result<SettingsRecord, String> {
    let row = sqlx::query(
        "SELECT business_profile.commercial_name, business_profile.legal_name, \
         business_profile.tax_id, business_profile.phone, business_profile.email, \
         business_profile.address, business_profile.postal_code, business_profile.city, \
         business_profile.state, business_profile.country_code AS business_country_code, \
         tax_settings.country_code AS tax_country_code, tax_settings.currency_code, \
         tax_settings.taxes_enabled, tax_settings.prices_include_tax, \
         tax_settings.default_tax_rate_basis_points, inventory_settings.tracking_enabled, \
         inventory_settings.default_unit, inventory_settings.low_stock_alerts_enabled, \
         inventory_settings.allow_negative_stock, inventory_settings.barcode_format, \
         receipt_settings.logo_path, receipt_settings.logo_data_uri, receipt_settings.header_message, \
         receipt_settings.footer_message, receipt_settings.paper_width_mm, \
         receipt_settings.printer_name, receipt_settings.auto_print \
         FROM business_profile CROSS JOIN tax_settings CROSS JOIN inventory_settings CROSS JOIN receipt_settings \
         WHERE business_profile.id = 'default' AND tax_settings.id = 'default' \
         AND inventory_settings.id = 'default' AND receipt_settings.id = 'default'",
    )
    .fetch_optional(pool)
    .await
    .map_err(|_| "No se pudo consultar la configuración del negocio.".to_owned())?
    .ok_or_else(|| "La configuración inicial del negocio no está completa.".to_owned())?;

    Ok(SettingsRecord {
        business: BusinessSettings {
            commercial_name: get(&row, "commercial_name")?,
            legal_name: get(&row, "legal_name")?,
            tax_id: get(&row, "tax_id")?,
            phone: get(&row, "phone")?,
            email: get(&row, "email")?,
            address: get(&row, "address")?,
            postal_code: get(&row, "postal_code")?,
            city: get(&row, "city")?,
            state: get(&row, "state")?,
            country_code: get(&row, "business_country_code")?,
        },
        tax: TaxSettings {
            country_code: get(&row, "tax_country_code")?,
            currency_code: get(&row, "currency_code")?,
            taxes_enabled: get(&row, "taxes_enabled")?,
            prices_include_tax: get(&row, "prices_include_tax")?,
            default_tax_rate_basis_points: get(&row, "default_tax_rate_basis_points")?,
        },
        inventory: InventorySettings {
            tracking_enabled: get(&row, "tracking_enabled")?,
            default_unit: get(&row, "default_unit")?,
            low_stock_alerts_enabled: get(&row, "low_stock_alerts_enabled")?,
            allow_negative_stock: get(&row, "allow_negative_stock")?,
            barcode_format: get(&row, "barcode_format")?,
        },
        receipt: ReceiptSettings {
            logo_path: get(&row, "logo_path")?,
            logo_data_uri: get(&row, "logo_data_uri")?,
            header_message: get(&row, "header_message")?,
            footer_message: get(&row, "footer_message")?,
            paper_width_mm: get(&row, "paper_width_mm")?,
            printer_name: get(&row, "printer_name")?,
            auto_print: get(&row, "auto_print")?,
        },
    })
}

fn get<T>(row: &sqlx::sqlite::SqliteRow, column: &str) -> Result<T, String>
where
    for<'r> T: sqlx::Decode<'r, sqlx::Sqlite> + sqlx::Type<sqlx::Sqlite>,
{
    row.try_get(column)
        .map_err(|_| "No se pudo leer la configuración del negocio.".to_owned())
}
