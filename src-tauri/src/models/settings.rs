use serde::{Deserialize, Serialize};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsRecord {
    pub business: BusinessSettings,
    pub tax: TaxSettings,
    pub inventory: InventorySettings,
    pub receipt: ReceiptSettings,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BusinessSettings {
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

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsRequest {
    pub business: BusinessSettingsInput,
    pub tax: TaxSettingsInput,
    pub inventory: InventorySettingsInput,
    pub receipt: ReceiptSettingsInput,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BusinessSettingsInput {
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

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TaxSettings {
    pub country_code: String,
    pub currency_code: String,
    pub taxes_enabled: bool,
    pub prices_include_tax: bool,
    pub default_tax_rate_basis_points: i64,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TaxSettingsInput {
    pub country_code: String,
    pub currency_code: String,
    pub taxes_enabled: bool,
    pub prices_include_tax: bool,
    pub default_tax_rate_basis_points: i64,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InventorySettings {
    pub tracking_enabled: bool,
    pub default_unit: String,
    pub low_stock_alerts_enabled: bool,
    pub allow_negative_stock: bool,
    pub barcode_format: String,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InventorySettingsInput {
    pub tracking_enabled: bool,
    pub default_unit: String,
    pub low_stock_alerts_enabled: bool,
    pub allow_negative_stock: bool,
    pub barcode_format: String,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReceiptSettings {
    pub logo_path: Option<String>,
    pub logo_data_uri: Option<String>,
    pub header_message: Option<String>,
    pub footer_message: Option<String>,
    pub paper_width_mm: i64,
    pub printer_name: Option<String>,
    pub auto_print: bool,
}

#[derive(Serialize, Deserialize)]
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
