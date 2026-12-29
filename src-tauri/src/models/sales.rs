use serde::{Deserialize, Serialize};

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SaleLineRequest {
    pub product_id: String,
    pub quantity: f64,
    pub discount_cents: i64,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PaymentRequest {
    pub method: String,
    pub amount_cents: i64,
    pub cash_received_cents: Option<i64>,
    pub reference: Option<String>,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateSaleRequest {
    pub idempotency_key: String,
    pub items: Vec<SaleLineRequest>,
    pub sale_discount_cents: i64,
    pub payments: Vec<PaymentRequest>,
    pub customer_id: Option<String>,
    pub customer_name: Option<String>,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReverseSaleRequest {
    pub idempotency_key: String,
    pub kind: String,
    pub reason: String,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReturnSaleLineRequest {
    pub sale_item_id: String,
    pub quantity: f64,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReturnSaleRequest {
    pub idempotency_key: String,
    pub reason: String,
    pub items: Vec<ReturnSaleLineRequest>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SaleItemRecord {
    pub id: String,
    pub product_id: String,
    pub product_name: String,
    pub sku: String,
    pub quantity: f64,
    pub unit_price_cents: i64,
    pub discount_cents: i64,
    pub tax_cents: i64,
    pub line_total_cents: i64,
    pub price_includes_tax: Option<bool>,
    pub returned_quantity: f64,
    pub remaining_quantity: f64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PaymentRecord {
    pub method: String,
    pub amount_cents: i64,
    pub cash_received_cents: Option<i64>,
    pub change_cents: i64,
    pub reference: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SaleReturnItemRecord {
    pub sale_item_id: String,
    pub product_name: String,
    pub sku: String,
    pub quantity: f64,
    pub amount_cents: i64,
    pub discount_cents: i64,
    pub tax_cents: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SaleReturnPaymentRecord {
    pub method: String,
    pub amount_cents: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SaleReturnRecord {
    pub id: String,
    pub kind: String,
    pub user_name: String,
    pub reason: String,
    pub amount_cents: i64,
    pub discount_cents: i64,
    pub tax_cents: i64,
    pub created_at: String,
    pub items: Vec<SaleReturnItemRecord>,
    pub payments: Vec<SaleReturnPaymentRecord>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SaleRecord {
    pub id: String,
    pub receipt_number: String,
    pub user_id: String,
    pub user_name: String,
    pub customer_id: Option<String>,
    pub customer_name: Option<String>,
    pub cash_session_id: Option<String>,
    pub status: String,
    pub return_status: String,
    pub subtotal_cents: i64,
    pub discount_cents: i64,
    pub tax_cents: i64,
    pub total_cents: i64,
    pub created_at: String,
    pub items: Vec<SaleItemRecord>,
    pub payments: Vec<PaymentRecord>,
    pub returns: Vec<SaleReturnRecord>,
}
