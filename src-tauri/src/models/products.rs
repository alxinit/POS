use serde::{Deserialize, Serialize};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProductDraft {
    pub name: String,
    pub sku: String,
    pub barcode: Option<String>,
    pub description: Option<String>,
    pub category_id: Option<String>,
    pub brand_id: Option<String>,
    pub cost_cents: i64,
    pub price_cents: i64,
    pub tax_rate_id: String,
    pub price_includes_tax: bool,
    pub unit: String,
    pub minimum_quantity: f64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateProductRequest {
    #[serde(flatten)]
    pub product: ProductDraft,
    pub initial_quantity: f64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateProductRequest {
    pub product_id: String,
    #[serde(flatten)]
    pub product: ProductDraft,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProductRecord {
    pub id: String,
    pub name: String,
    pub sku: String,
    pub barcode: Option<String>,
    pub description: Option<String>,
    pub category_id: Option<String>,
    pub category_name: Option<String>,
    pub brand_id: Option<String>,
    pub brand_name: Option<String>,
    pub cost_cents: Option<i64>,
    pub price_cents: i64,
    pub quantity: f64,
    pub minimum_quantity: f64,
    pub unit: String,
    pub tax_rate_id: Option<String>,
    pub tax_rate_basis_points: i64,
    pub price_includes_tax: bool,
    pub active: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProductOption {
    pub id: String,
    pub name: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TaxRateOption {
    pub id: String,
    pub name: String,
    pub rate_basis_points: i64,
    pub is_exempt: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProductSettings {
    pub inventory_tracking_enabled: bool,
    pub allow_negative_stock: bool,
    pub taxes_enabled: bool,
    pub prices_include_tax: bool,
    pub default_tax_rate_basis_points: i64,
    pub currency_code: String,
    pub business_name: String,
    pub business_tax_id: Option<String>,
    pub business_phone: Option<String>,
    pub business_address: Option<String>,
    pub business_postal_code: Option<String>,
    pub business_city: Option<String>,
    pub business_state: Option<String>,
    pub receipt_logo_data_uri: Option<String>,
    pub receipt_header_message: Option<String>,
    pub receipt_footer_message: Option<String>,
    pub receipt_paper_width_mm: i64,
    pub receipt_printer_name: Option<String>,
    pub receipt_auto_print: bool,
    pub tax_rates: Vec<TaxRateOption>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NamedEntityRequest {
    pub name: String,
}
