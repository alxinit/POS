use sqlx::{SqliteConnection, SqlitePool};
use uuid::Uuid;

use crate::{
    models::{
        auth::{AuthSessionStore, AuthenticatedUser},
        settings::{SettingsRecord, SettingsRequest},
    },
    repositories::settings as settings_repository,
    services::{auth::authorize, receipt::validate_logo_data_uri},
};

pub async fn get_settings(
    pool: &SqlitePool,
    sessions: &AuthSessionStore,
    session_token: &str,
) -> Result<SettingsRecord, String> {
    authorize(pool, sessions, session_token, "settings:manage").await?;
    settings_repository::get_settings(pool).await
}

pub async fn update_settings(
    pool: &SqlitePool,
    sessions: &AuthSessionStore,
    session_token: &str,
    request: SettingsRequest,
) -> Result<SettingsRecord, String> {
    let user = authorize(pool, sessions, session_token, "settings:manage").await?;
    let request = validate_request(request)?;
    let mut transaction = pool
        .begin()
        .await
        .map_err(|_| "No se pudo iniciar la actualización de configuración.".to_owned())?;
    let business_result = sqlx::query(
        "UPDATE business_profile SET commercial_name = ?, legal_name = ?, tax_id = ?, \
         phone = ?, email = ?, address = ?, postal_code = ?, city = ?, state = ?, \
         country_code = ?, updated_at = CURRENT_TIMESTAMP WHERE id = 'default'",
    )
    .bind(&request.business.commercial_name)
    .bind(&request.business.legal_name)
    .bind(&request.business.tax_id)
    .bind(&request.business.phone)
    .bind(&request.business.email)
    .bind(&request.business.address)
    .bind(&request.business.postal_code)
    .bind(&request.business.city)
    .bind(&request.business.state)
    .bind(&request.business.country_code)
    .execute(&mut *transaction)
    .await
    .map_err(|_| "No se pudo guardar la información del negocio.".to_owned())?;
    let tax_result = sqlx::query(
        "UPDATE tax_settings SET country_code = ?, currency_code = ?, taxes_enabled = ?, \
         prices_include_tax = ?, default_tax_rate_basis_points = ? WHERE id = 'default'",
    )
    .bind(&request.tax.country_code)
    .bind(&request.tax.currency_code)
    .bind(request.tax.taxes_enabled)
    .bind(request.tax.prices_include_tax)
    .bind(request.tax.default_tax_rate_basis_points)
    .execute(&mut *transaction)
    .await
    .map_err(|_| "No se pudo guardar la configuración fiscal.".to_owned())?;
    let standard_tax_result = sqlx::query(
        "UPDATE tax_rates SET rate_basis_points = ?, active = ? WHERE code = 'standard'",
    )
    .bind(request.tax.default_tax_rate_basis_points)
    .bind(request.tax.taxes_enabled)
    .execute(&mut *transaction)
    .await
    .map_err(|_| "No se pudo actualizar la tasa general.".to_owned())?;
    let inventory_result = sqlx::query(
        "UPDATE inventory_settings SET tracking_enabled = ?, default_unit = ?, \
         low_stock_alerts_enabled = ?, allow_negative_stock = ?, barcode_format = ? \
         WHERE id = 'default'",
    )
    .bind(request.inventory.tracking_enabled)
    .bind(&request.inventory.default_unit)
    .bind(request.inventory.low_stock_alerts_enabled)
    .bind(request.inventory.allow_negative_stock)
    .bind(&request.inventory.barcode_format)
    .execute(&mut *transaction)
    .await
    .map_err(|_| "No se pudo guardar la configuración de inventario.".to_owned())?;
    let receipt_result = sqlx::query(
        "UPDATE receipt_settings SET logo_path = ?, logo_data_uri = ?, header_message = ?, footer_message = ?, \
         paper_width_mm = ?, printer_name = ?, auto_print = ? WHERE id = 'default'",
    )
    .bind(&request.receipt.logo_path)
    .bind(&request.receipt.logo_data_uri)
    .bind(&request.receipt.header_message)
    .bind(&request.receipt.footer_message)
    .bind(request.receipt.paper_width_mm)
    .bind(&request.receipt.printer_name)
    .bind(request.receipt.auto_print)
    .execute(&mut *transaction)
    .await
    .map_err(|_| "No se pudo guardar la configuración del ticket.".to_owned())?;
    if business_result.rows_affected() != 1
        || tax_result.rows_affected() != 1
        || standard_tax_result.rows_affected() != 1
        || inventory_result.rows_affected() != 1
        || receipt_result.rows_affected() != 1
    {
        return Err(
            "La configuración inicial está incompleta; no se aplicaron los cambios.".to_owned(),
        );
    }
    record_audit(&mut transaction, &user).await?;
    transaction
        .commit()
        .await
        .map_err(|_| "No se pudieron confirmar los cambios de configuración.".to_owned())?;
    settings_repository::get_settings(pool).await
}

fn validate_request(mut request: SettingsRequest) -> Result<SettingsRequest, String> {
    request.business.commercial_name = request.business.commercial_name.trim().to_owned();
    if request.business.commercial_name.is_empty()
        || request.business.commercial_name.chars().count() > 120
    {
        return Err("El nombre comercial debe tener entre 1 y 120 caracteres.".to_owned());
    }
    request.business.country_code = normalize_code(
        &request.business.country_code,
        2,
        "El código de país del negocio",
    )?;
    request.business.legal_name = clean_optional(request.business.legal_name);
    request.business.tax_id = clean_optional(request.business.tax_id);
    request.business.phone = clean_optional(request.business.phone);
    request.business.email = clean_optional(request.business.email);
    request.business.address = clean_optional(request.business.address);
    request.business.postal_code = clean_optional(request.business.postal_code);
    request.business.city = clean_optional(request.business.city);
    request.business.state = clean_optional(request.business.state);
    validate_optional(&request.business.legal_name, 180, "La razón social")?;
    validate_optional(&request.business.tax_id, 32, "La identificación fiscal")?;
    validate_optional(&request.business.phone, 32, "El teléfono")?;
    validate_optional(&request.business.email, 254, "El correo")?;
    validate_optional(&request.business.address, 240, "La dirección")?;
    validate_optional(&request.business.postal_code, 16, "El código postal")?;
    validate_optional(&request.business.city, 100, "La ciudad")?;
    validate_optional(&request.business.state, 100, "El estado")?;
    if request.business.email.as_deref().is_some_and(|email| {
        email.chars().any(char::is_whitespace)
            || !email
                .split_once('@')
                .is_some_and(|(local, domain)| !local.is_empty() && domain.contains('.'))
    }) {
        return Err("El correo del negocio no es válido.".to_owned());
    }

    request.tax.country_code =
        normalize_code(&request.tax.country_code, 2, "El código fiscal del país")?;
    request.tax.currency_code =
        normalize_code(&request.tax.currency_code, 3, "El código de moneda")?;
    if !(0..=10_000).contains(&request.tax.default_tax_rate_basis_points) {
        return Err("La tasa de impuesto debe estar entre 0 y 100%.".to_owned());
    }
    request.inventory.default_unit = request.inventory.default_unit.trim().to_owned();
    if request.inventory.default_unit.is_empty()
        || request.inventory.default_unit.chars().count() > 32
        || !matches!(
            request.inventory.barcode_format.as_str(),
            "EAN-13" | "UPC-A" | "Code 128" | "Otro"
        )
    {
        return Err("La unidad o el formato de código de barras no es válido.".to_owned());
    }

    request.receipt.logo_path = clean_optional(request.receipt.logo_path);
    validate_logo_data_uri(&request.receipt.logo_data_uri)?;
    request.receipt.header_message = clean_optional(request.receipt.header_message);
    request.receipt.footer_message = clean_optional(request.receipt.footer_message);
    request.receipt.printer_name = clean_optional(request.receipt.printer_name);
    validate_optional(&request.receipt.logo_path, 512, "La ruta del logotipo")?;
    validate_optional(
        &request.receipt.header_message,
        120,
        "El encabezado del ticket",
    )?;
    validate_optional(
        &request.receipt.footer_message,
        240,
        "El mensaje final del ticket",
    )?;
    validate_optional(&request.receipt.printer_name, 128, "El nombre de impresora")?;
    if !matches!(request.receipt.paper_width_mm, 58 | 80) {
        return Err("El ancho del ticket debe ser 58 u 80 mm.".to_owned());
    }
    Ok(request)
}

fn normalize_code(value: &str, length: usize, label: &str) -> Result<String, String> {
    let value = value.trim().to_ascii_uppercase();
    if value.len() != length || !value.bytes().all(|byte| byte.is_ascii_alphabetic()) {
        return Err(format!("{label} no es válido."));
    }
    Ok(value)
}

fn clean_optional(value: Option<String>) -> Option<String> {
    value.and_then(|text| {
        let text = text.trim().to_owned();
        (!text.is_empty()).then_some(text)
    })
}

fn validate_optional(value: &Option<String>, max_length: usize, label: &str) -> Result<(), String> {
    if value
        .as_deref()
        .is_some_and(|text| text.chars().count() > max_length)
    {
        return Err(format!(
            "{label} excede el máximo de {max_length} caracteres."
        ));
    }
    Ok(())
}

async fn record_audit(
    connection: &mut SqliteConnection,
    user: &AuthenticatedUser,
) -> Result<(), String> {
    sqlx::query(
        "INSERT INTO audit_log (id, user_id, action, entity_type, entity_id) \
         VALUES (?, ?, 'settings.updated', 'settings', 'default')",
    )
    .bind(Uuid::new_v4().to_string())
    .bind(&user.id)
    .execute(connection)
    .await
    .map_err(|_| "No se pudo registrar la auditoría de configuración.".to_owned())?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::settings::{
        BusinessSettingsInput, InventorySettingsInput, ReceiptSettingsInput, TaxSettingsInput,
    };

    fn request() -> SettingsRequest {
        SettingsRequest {
            business: BusinessSettingsInput {
                commercial_name: "  Medina  ".to_owned(),
                legal_name: None,
                tax_id: None,
                phone: None,
                email: Some("  ventas@medina.example  ".to_owned()),
                address: None,
                postal_code: None,
                city: None,
                state: None,
                country_code: "mx".to_owned(),
            },
            tax: TaxSettingsInput {
                country_code: "mx".to_owned(),
                currency_code: "mxn".to_owned(),
                taxes_enabled: true,
                prices_include_tax: true,
                default_tax_rate_basis_points: 1600,
            },
            inventory: InventorySettingsInput {
                tracking_enabled: true,
                default_unit: " pieza ".to_owned(),
                low_stock_alerts_enabled: true,
                allow_negative_stock: false,
                barcode_format: "EAN-13".to_owned(),
            },
            receipt: ReceiptSettingsInput {
                logo_path: None,
                logo_data_uri: None,
                header_message: None,
                footer_message: None,
                paper_width_mm: 80,
                printer_name: None,
                auto_print: false,
            },
        }
    }

    #[test]
    fn settings_validation_normalizes_values_and_rejects_invalid_ranges() {
        let normalized = validate_request(request()).unwrap();
        assert_eq!(normalized.business.commercial_name, "Medina");
        assert_eq!(normalized.tax.currency_code, "MXN");
        assert_eq!(normalized.inventory.default_unit, "pieza");
        let mut invalid = request();
        invalid.receipt.paper_width_mm = 76;
        assert!(validate_request(invalid).is_err());
        let mut invalid = request();
        invalid.tax.default_tax_rate_basis_points = 10_001;
        assert!(validate_request(invalid).is_err());
    }
}
