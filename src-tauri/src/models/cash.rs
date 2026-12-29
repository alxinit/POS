use serde::{Deserialize, Serialize};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CashRegister {
    pub id: String,
    pub name: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CashSessionRecord {
    pub id: String,
    pub register_id: String,
    pub register_name: String,
    pub user_id: String,
    pub user_name: String,
    pub status: String,
    pub opening_balance_cents: i64,
    pub expected_balance_cents: i64,
    pub counted_balance_cents: Option<i64>,
    pub difference_cents: Option<i64>,
    pub opened_at: String,
    pub closed_at: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CashMovementRecord {
    pub id: String,
    pub session_id: String,
    pub movement_type: String,
    pub amount_cents: i64,
    pub category: Option<String>,
    pub description: Option<String>,
    pub notes: Option<String>,
    pub created_at: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CashSessionDetails {
    pub session: CashSessionRecord,
    pub movements: Vec<CashMovementRecord>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenCashSessionRequest {
    pub register_id: String,
    pub opening_balance_cents: i64,
    pub idempotency_key: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CloseCashSessionRequest {
    pub session_id: String,
    pub counted_balance_cents: i64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateCashMovementRequest {
    pub session_id: String,
    pub movement_type: String,
    pub amount_cents: i64,
    pub idempotency_key: String,
    pub category: Option<String>,
    pub description: Option<String>,
    pub notes: Option<String>,
}
