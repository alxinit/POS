use serde::{Deserialize, Serialize};

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InventoryAdjustmentRequest {
    pub idempotency_key: String,
    pub product_id: String,
    pub movement_type: String,
    pub quantity: f64,
    pub notes: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InventoryMovementRecord {
    pub id: String,
    pub product_id: String,
    pub product_name: String,
    pub sku: String,
    pub movement_type: String,
    pub quantity: f64,
    pub unit_cost_cents: Option<i64>,
    pub notes: Option<String>,
    pub user_name: Option<String>,
    pub created_at: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InventoryAdjustmentResult {
    pub movement: InventoryMovementRecord,
    pub quantity_on_hand: f64,
}
