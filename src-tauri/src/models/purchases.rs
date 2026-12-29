use serde::{Deserialize, Serialize};

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PurchaseItemRequest {
    pub product_id: String,
    pub quantity: f64,
    pub unit_cost_cents: i64,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PurchaseRequest {
    pub idempotency_key: String,
    pub supplier_id: Option<String>,
    pub notes: Option<String>,
    pub items: Vec<PurchaseItemRequest>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PurchaseRecord {
    pub id: String,
    pub supplier_id: Option<String>,
    pub supplier_name: Option<String>,
    pub user_name: String,
    pub status: String,
    pub subtotal_cents: i64,
    pub total_cents: i64,
    pub notes: Option<String>,
    pub created_at: String,
    pub item_count: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PurchaseItemRecord {
    pub id: String,
    pub product_id: String,
    pub product_name: String,
    pub sku: String,
    pub quantity: f64,
    pub unit_cost_cents: i64,
    pub line_total_cents: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PurchaseDetails {
    pub purchase: PurchaseRecord,
    pub items: Vec<PurchaseItemRecord>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PurchaseResult {
    pub purchase: PurchaseRecord,
    pub items: Vec<PurchaseItemRecord>,
}
