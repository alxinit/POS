use sqlx::SqlitePool;
use tauri::State;

use crate::{
    models::{
        auth::AuthSessionStore,
        sales::{CreateSaleRequest, ReturnSaleRequest, ReverseSaleRequest, SaleRecord},
    },
    services::sales,
};

#[tauri::command]
pub async fn create_sale(
    pool: State<'_, SqlitePool>,
    sessions: State<'_, AuthSessionStore>,
    session_token: String,
    request: CreateSaleRequest,
) -> Result<SaleRecord, String> {
    sales::create_sale(&pool, &sessions, &session_token, request).await
}

#[tauri::command]
pub async fn list_sales(
    pool: State<'_, SqlitePool>,
    sessions: State<'_, AuthSessionStore>,
    session_token: String,
) -> Result<Vec<SaleRecord>, String> {
    sales::list_sales(&pool, &sessions, &session_token).await
}

#[tauri::command]
pub async fn get_sale(
    pool: State<'_, SqlitePool>,
    sessions: State<'_, AuthSessionStore>,
    session_token: String,
    sale_id: String,
) -> Result<SaleRecord, String> {
    sales::get_sale(&pool, &sessions, &session_token, &sale_id).await
}

#[tauri::command]
pub async fn reverse_sale(
    pool: State<'_, SqlitePool>,
    sessions: State<'_, AuthSessionStore>,
    session_token: String,
    sale_id: String,
    request: ReverseSaleRequest,
) -> Result<SaleRecord, String> {
    sales::reverse_sale(&pool, &sessions, &session_token, &sale_id, request).await
}

#[tauri::command]
pub async fn return_sale(
    pool: State<'_, SqlitePool>,
    sessions: State<'_, AuthSessionStore>,
    session_token: String,
    sale_id: String,
    request: ReturnSaleRequest,
) -> Result<SaleRecord, String> {
    sales::return_sale(&pool, &sessions, &session_token, &sale_id, request).await
}
