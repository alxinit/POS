use sqlx::SqlitePool;
use tauri::State;

use crate::{
    models::{
        auth::AuthSessionStore,
        purchases::{PurchaseDetails, PurchaseRecord, PurchaseRequest, PurchaseResult},
    },
    services::purchases,
};

#[tauri::command]
pub async fn list_purchases(
    pool: State<'_, SqlitePool>,
    sessions: State<'_, AuthSessionStore>,
    session_token: String,
    search: String,
) -> Result<Vec<PurchaseRecord>, String> {
    purchases::list_purchases(&pool, &sessions, &session_token, &search).await
}

#[tauri::command]
pub async fn get_purchase(
    pool: State<'_, SqlitePool>,
    sessions: State<'_, AuthSessionStore>,
    session_token: String,
    purchase_id: String,
) -> Result<PurchaseDetails, String> {
    purchases::get_purchase(&pool, &sessions, &session_token, &purchase_id).await
}

#[tauri::command]
pub async fn receive_purchase(
    pool: State<'_, SqlitePool>,
    sessions: State<'_, AuthSessionStore>,
    session_token: String,
    request: PurchaseRequest,
) -> Result<PurchaseResult, String> {
    purchases::receive_purchase(&pool, &sessions, &session_token, request).await
}
