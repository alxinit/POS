use argon2::{
    Argon2,
    password_hash::{PasswordHasher, SaltString},
};
use rand_core::OsRng;
use sqlx::SqlitePool;
use uuid::Uuid;

use crate::models::setup::SetupRequest;
use crate::services::receipt::validate_logo_data_uri;

const INDUSTRIES: &[&str] = &[
    "grocery",
    "mini_market",
    "convenience_store",
    "stationery",
    "hardware",
    "pharmacy",
    "clothing",
    "shoes",
    "electronics",
    "technology",
    "auto_parts",
    "restaurant",
    "cafe",
    "food_beverage",
    "beauty",
    "distributor",
    "wholesale",
    "other",
];

pub async fn is_setup_complete(pool: &SqlitePool) -> Result<bool, String> {
    sqlx::query_scalar::<_, String>(
        "SELECT value FROM system_settings WHERE key = 'setup_completed'",
    )
    .fetch_optional(pool)
    .await
    .map(|value| value.as_deref() == Some("true"))
    .map_err(|_| "No se pudo consultar el estado de configuración.".to_owned())
}

pub async fn complete_initial_setup(
    pool: &SqlitePool,
    request: SetupRequest,
) -> Result<crate::models::setup::SetupResult, String> {
    validate(&request)?;

    let salt = SaltString::generate(&mut OsRng);
    let password_hash = Argon2::default()
        .hash_password(request.administrator.password.as_bytes(), &salt)
        .map_err(|_| "No se pudo proteger la contraseña del administrador.".to_owned())?
        .to_string();

    let mut transaction = pool
        .begin()
        .await
        .map_err(|_| "No se pudo iniciar la configuración del negocio.".to_owned())?;

    let setup_marker: Option<String> =
        sqlx::query_scalar("SELECT value FROM system_settings WHERE key = 'setup_completed'")
            .fetch_optional(&mut *transaction)
            .await
            .map_err(|_| "No se pudo comprobar la configuración existente.".to_owned())?;
    let user_count: i64 = sqlx::query_scalar("SELECT count(*) FROM users")
        .fetch_one(&mut *transaction)
        .await
        .map_err(|_| "No se pudo comprobar el administrador inicial.".to_owned())?;

    if setup_marker.as_deref() == Some("true") || user_count != 0 {
        return Err("La configuración inicial ya fue completada.".to_owned());
    }

    sqlx::query(
        "INSERT INTO business_profile \
         (id, commercial_name, legal_name, tax_id, phone, email, address, postal_code, city, state, country_code) \
         VALUES ('default', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(request.business.commercial_name.trim())
    .bind(clean_optional(request.business.legal_name))
    .bind(clean_optional(request.business.tax_id))
    .bind(clean_optional(request.business.phone))
    .bind(clean_optional(request.business.email))
    .bind(clean_optional(request.business.address))
    .bind(clean_optional(request.business.postal_code))
    .bind(clean_optional(request.business.city))
    .bind(clean_optional(request.business.state))
    .bind(request.business.country_code.trim().to_ascii_uppercase())
    .execute(&mut *transaction)
    .await
    .map_err(|_| "No se pudo guardar la información del negocio.".to_owned())?;

    for industry in &request.industries {
        sqlx::query("INSERT INTO business_industries (industry_code, custom_name) VALUES (?, ?)")
            .bind(&industry.code)
            .bind(clean_optional(industry.custom_name.clone()))
            .execute(&mut *transaction)
            .await
            .map_err(|_| "No se pudieron guardar los giros seleccionados.".to_owned())?;

        for (index, category) in suggested_categories(&industry.code).iter().enumerate() {
            let category_id = format!("seed-{}-{index}", industry.code);
            sqlx::query("INSERT OR IGNORE INTO categories (id, name) VALUES (?, ?)")
                .bind(category_id)
                .bind(category)
                .execute(&mut *transaction)
                .await
                .map_err(|_| "No se pudieron crear las categorías iniciales.".to_owned())?;
        }
    }

    sqlx::query(
        "INSERT INTO tax_settings \
         (id, country_code, currency_code, taxes_enabled, prices_include_tax, default_tax_rate_basis_points) \
         VALUES ('default', ?, ?, ?, ?, ?)",
    )
    .bind(request.tax.country_code.trim().to_ascii_uppercase())
    .bind(request.tax.currency_code.trim().to_ascii_uppercase())
    .bind(request.tax.taxes_enabled)
    .bind(request.tax.prices_include_tax)
    .bind(request.tax.default_tax_rate_basis_points)
    .execute(&mut *transaction)
    .await
    .map_err(|_| "No se pudo guardar la configuración fiscal.".to_owned())?;

    sqlx::query(
        "INSERT INTO tax_rates (id, code, name, rate_basis_points, active) VALUES ('tax-standard', 'standard', 'General', ?, ?)",
    )
    .bind(request.tax.default_tax_rate_basis_points)
    .bind(request.tax.taxes_enabled)
    .execute(&mut *transaction)
    .await
    .map_err(|_| "No se pudo registrar la tasa de impuesto predeterminada.".to_owned())?;
    sqlx::query(
        "INSERT INTO tax_rates (id, code, name, rate_basis_points, is_exempt) VALUES ('tax-exempt', 'exempt', 'Exento', 0, 1)",
    )
    .execute(&mut *transaction)
    .await
    .map_err(|_| "No se pudo registrar la tasa exenta.".to_owned())?;

    sqlx::query(
        "INSERT INTO inventory_settings \
         (id, tracking_enabled, default_unit, low_stock_alerts_enabled, allow_negative_stock, barcode_format) \
         VALUES ('default', ?, ?, ?, ?, ?)",
    )
    .bind(request.inventory.tracking_enabled)
    .bind(request.inventory.default_unit.trim())
    .bind(request.inventory.low_stock_alerts_enabled)
    .bind(request.inventory.allow_negative_stock)
    .bind(request.inventory.barcode_format.trim())
    .execute(&mut *transaction)
    .await
    .map_err(|_| "No se pudo guardar la configuración de inventario.".to_owned())?;

    sqlx::query(
        "INSERT INTO receipt_settings \
         (id, logo_path, logo_data_uri, header_message, footer_message, paper_width_mm, printer_name, auto_print) \
         VALUES ('default', ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(clean_optional(request.receipt.logo_path))
    .bind(request.receipt.logo_data_uri)
    .bind(clean_optional(request.receipt.header_message))
    .bind(clean_optional(request.receipt.footer_message))
    .bind(request.receipt.paper_width_mm)
    .bind(clean_optional(request.receipt.printer_name))
    .bind(request.receipt.auto_print)
    .execute(&mut *transaction)
    .await
    .map_err(|_| "No se pudo guardar la configuración de tickets.".to_owned())?;

    let administrator_id = Uuid::new_v4().to_string();
    sqlx::query(
        "INSERT INTO users (id, role_id, username, password_hash, display_name) \
         VALUES (?, 'role-admin', ?, ?, ?)",
    )
    .bind(&administrator_id)
    .bind(request.administrator.username.trim())
    .bind(password_hash)
    .bind(request.administrator.name.trim())
    .execute(&mut *transaction)
    .await
    .map_err(|_| "No se pudo crear el administrador inicial.".to_owned())?;

    sqlx::query(
        "INSERT INTO audit_log (id, user_id, action, entity_type, entity_id, details) \
         VALUES (?, ?, 'setup.completed', 'business', 'default', 'Configuración inicial completada')",
    )
    .bind(Uuid::new_v4().to_string())
    .bind(&administrator_id)
    .execute(&mut *transaction)
    .await
    .map_err(|_| "No se pudo registrar la auditoría de configuración.".to_owned())?;

    sqlx::query("INSERT INTO system_settings (key, value) VALUES ('setup_completed', 'true')")
        .execute(&mut *transaction)
        .await
        .map_err(|_| "No se pudo confirmar la configuración inicial.".to_owned())?;

    transaction
        .commit()
        .await
        .map_err(|_| "No se pudieron guardar los cambios de configuración.".to_owned())?;

    Ok(crate::models::setup::SetupResult {
        administrator_id,
        administrator_username: request.administrator.username.trim().to_owned(),
    })
}

fn validate(request: &SetupRequest) -> Result<(), String> {
    let business_name = request.business.commercial_name.trim();
    if business_name.is_empty() || business_name.chars().count() > 120 {
        return Err("El nombre comercial debe tener entre 1 y 120 caracteres.".to_owned());
    }
    if !valid_code(&request.business.country_code, 2) {
        return Err("El código de país del negocio no es válido.".to_owned());
    }
    if !valid_code(&request.tax.country_code, 2) || !valid_code(&request.tax.currency_code, 3) {
        return Err("El país o la moneda no tiene un formato válido.".to_owned());
    }
    if !(0..=10_000).contains(&request.tax.default_tax_rate_basis_points) {
        return Err("La tasa de impuesto debe estar entre 0 y 100%.".to_owned());
    }
    validate_optional(
        &request.business.legal_name,
        180,
        "La razón social es demasiado larga.",
    )?;
    validate_optional(
        &request.business.tax_id,
        32,
        "La identificación fiscal es demasiado larga.",
    )?;
    validate_optional(
        &request.business.phone,
        32,
        "El teléfono es demasiado largo.",
    )?;
    validate_optional(
        &request.business.email,
        254,
        "El correo es demasiado largo.",
    )?;
    validate_optional(
        &request.business.address,
        240,
        "La dirección es demasiado larga.",
    )?;
    validate_optional(
        &request.business.postal_code,
        16,
        "El código postal es demasiado largo.",
    )?;
    validate_optional(&request.business.city, 100, "La ciudad es demasiado larga.")?;
    validate_optional(
        &request.business.state,
        100,
        "El estado es demasiado largo.",
    )?;
    if let Some(email) = request.business.email.as_deref().map(str::trim)
        && !email.is_empty()
        && (!email.contains('@') || email.chars().any(char::is_whitespace))
    {
        return Err("El correo del negocio no es válido.".to_owned());
    }
    if request.industries.is_empty() {
        return Err("Selecciona al menos un giro del negocio.".to_owned());
    }
    for industry in &request.industries {
        if !INDUSTRIES.contains(&industry.code.as_str()) {
            return Err("Uno de los giros seleccionados no es válido.".to_owned());
        }
        if industry.code == "other"
            && industry
                .custom_name
                .as_deref()
                .unwrap_or_default()
                .trim()
                .is_empty()
        {
            return Err("Escribe el giro personalizado.".to_owned());
        }
    }
    if request.inventory.default_unit.trim().is_empty()
        || request.inventory.default_unit.chars().count() > 32
        || !matches!(
            request.inventory.barcode_format.as_str(),
            "EAN-13" | "UPC-A" | "Code 128" | "Otro"
        )
    {
        return Err("La unidad o el formato de código de barras no es válido.".to_owned());
    }
    if !matches!(request.receipt.paper_width_mm, 58 | 80) {
        return Err("El ancho del ticket debe ser 58 u 80 mm.".to_owned());
    }
    validate_logo_data_uri(&request.receipt.logo_data_uri)?;
    let username = request.administrator.username.trim();
    if username.chars().count() < 3 || username.chars().count() > 100 {
        return Err("El usuario administrador debe tener entre 3 y 100 caracteres.".to_owned());
    }
    let administrator_name = request.administrator.name.trim();
    if administrator_name.is_empty() || administrator_name.chars().count() > 120 {
        return Err("Escribe el nombre del administrador.".to_owned());
    }
    if request.administrator.password.chars().count() < 12 {
        return Err(
            "La contraseña del administrador debe tener al menos 12 caracteres.".to_owned(),
        );
    }
    if request.administrator.password.chars().count() > 256 {
        return Err(
            "La contraseña del administrador excede el máximo de 256 caracteres.".to_owned(),
        );
    }
    if request.administrator.password != request.administrator.password_confirmation {
        return Err("Las contraseñas no coinciden.".to_owned());
    }
    Ok(())
}

fn valid_code(value: &str, expected_length: usize) -> bool {
    value.trim().len() == expected_length
        && value
            .trim()
            .chars()
            .all(|character| character.is_ascii_alphabetic())
}

fn validate_optional(
    value: &Option<String>,
    maximum_length: usize,
    message: &str,
) -> Result<(), String> {
    if value
        .as_deref()
        .is_some_and(|text| text.chars().count() > maximum_length)
    {
        return Err(message.to_owned());
    }
    Ok(())
}

fn clean_optional(value: Option<String>) -> Option<String> {
    value.and_then(|text| {
        let text = text.trim().to_owned();
        (!text.is_empty()).then_some(text)
    })
}

fn suggested_categories(industry: &str) -> &'static [&'static str] {
    match industry {
        "grocery" | "mini_market" | "convenience_store" => {
            &["Abarrotes", "Bebidas", "Limpieza", "Cuidado personal"]
        }
        "stationery" => &["Papelería", "Escritura", "Oficina"],
        "hardware" => &["Herramientas", "Materiales", "Plomería", "Electricidad"],
        "pharmacy" => &["Medicamentos", "Cuidado personal", "Primeros auxilios"],
        "clothing" | "shoes" => &["Ropa", "Calzado", "Accesorios"],
        "electronics" | "technology" => &["Electrónica", "Accesorios", "Componentes"],
        "auto_parts" => &["Refacciones", "Aceites y fluidos", "Accesorios"],
        "restaurant" | "cafe" | "food_beverage" => &["Alimentos", "Bebidas", "Complementos"],
        "beauty" => &["Cosméticos", "Cuidado de la piel", "Cabello"],
        "distributor" | "wholesale" => &["General", "Mayoreo"],
        _ => &["General"],
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::setup::{
        AdministratorInput, BusinessProfileInput, IndustryInput, InventorySettingsInput,
        ReceiptSettingsInput, TaxSettingsInput,
    };

    fn valid_request() -> SetupRequest {
        SetupRequest {
            business: BusinessProfileInput {
                commercial_name: "Tienda local".to_owned(),
                legal_name: None,
                tax_id: None,
                phone: None,
                email: None,
                address: None,
                postal_code: None,
                city: None,
                state: None,
                country_code: "MX".to_owned(),
            },
            industries: vec![IndustryInput {
                code: "grocery".to_owned(),
                custom_name: None,
            }],
            tax: TaxSettingsInput {
                country_code: "MX".to_owned(),
                currency_code: "MXN".to_owned(),
                taxes_enabled: true,
                prices_include_tax: false,
                default_tax_rate_basis_points: 1600,
            },
            inventory: InventorySettingsInput {
                tracking_enabled: true,
                default_unit: "pieza".to_owned(),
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
            administrator: AdministratorInput {
                name: "Administradora".to_owned(),
                username: "admin".to_owned(),
                password: "StrongPassword123".to_owned(),
                password_confirmation: "StrongPassword123".to_owned(),
            },
        }
    }

    #[test]
    fn validates_initial_setup_inputs() {
        assert!(validate(&valid_request()).is_ok());

        let mut request = valid_request();
        request.industries.clear();
        assert!(validate(&request).is_err());

        let mut request = valid_request();
        request.administrator.password_confirmation = "different".to_owned();
        assert!(validate(&request).is_err());

        let mut request = valid_request();
        request.receipt.paper_width_mm = 76;
        assert!(validate(&request).is_err());

        let mut request = valid_request();
        request.tax.default_tax_rate_basis_points = 10_001;
        assert!(validate(&request).is_err());
    }
}
