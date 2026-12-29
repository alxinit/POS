use serde::{Deserialize, Serialize};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetupRequest {
    pub business: BusinessProfileInput,
    pub industries: Vec<IndustryInput>,
    pub tax: TaxSettingsInput,
    pub inventory: InventorySettingsInput,
    pub receipt: ReceiptSettingsInput,
    pub administrator: AdministratorInput,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BusinessProfileInput {
    pub commercial_name: String,
    pub legal_name: Option<String>,
    pub tax_id: Option<String>,
    pub phone: Option<String>,
    pub email: Option<String>,
    pub address: Option<String>,
    pub postal_code: Option<String>,
    pub city: Option<String>,
    pub state: Option<String>,
    pub country_code: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IndustryInput {
    pub code: String,
    pub custom_name: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TaxSettingsInput {
    pub country_code: String,
    pub currency_code: String,
    pub taxes_enabled: bool,
    pub prices_include_tax: bool,
    pub default_tax_rate_basis_points: i64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InventorySettingsInput {
    pub tracking_enabled: bool,
    pub default_unit: String,
    pub low_stock_alerts_enabled: bool,
    pub allow_negative_stock: bool,
    pub barcode_format: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReceiptSettingsInput {
    pub logo_path: Option<String>,
    pub logo_data_uri: Option<String>,
    pub header_message: Option<String>,
    pub footer_message: Option<String>,
    pub paper_width_mm: i64,
    pub printer_name: Option<String>,
    pub auto_print: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AdministratorInput {
    pub name: String,
    pub username: String,
    pub password: String,
    pub password_confirmation: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SetupResult {
    pub administrator_id: String,
    pub administrator_username: String,
}
