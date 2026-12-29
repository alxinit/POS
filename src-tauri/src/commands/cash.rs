use sqlx::SqlitePool;
use tauri::State;

use crate::{
    models::{
        auth::AuthSessionStore,
        cash::{
            CashRegister, CashSessionDetails, CashSessionRecord, CloseCashSessionRequest,
            CreateCashMovementRequest, OpenCashSessionRequest,
        },
    },
    services::cash,
};

#[tauri::command]
pub async fn list_cash_registers(
    pool: State<'_, SqlitePool>,
    sessions: State<'_, AuthSessionStore>,
    session_token: String,
) -> Result<Vec<CashRegister>, String> {
    cash::list_registers(&pool, &sessions, &session_token).await
}

#[tauri::command]
pub async fn get_current_cash_session(
    pool: State<'_, SqlitePool>,
    sessions: State<'_, AuthSessionStore>,
    session_token: String,
) -> Result<Option<CashSessionDetails>, String> {
    cash::current_session(&pool, &sessions, &session_token).await
}

#[tauri::command]
pub async fn list_cash_sessions(
    pool: State<'_, SqlitePool>,
    sessions: State<'_, AuthSessionStore>,
    session_token: String,
) -> Result<Vec<CashSessionRecord>, String> {
    cash::list_sessions(&pool, &sessions, &session_token).await
}

#[tauri::command]
pub async fn open_cash_session(
    pool: State<'_, SqlitePool>,
    sessions: State<'_, AuthSessionStore>,
    session_token: String,
    request: OpenCashSessionRequest,
) -> Result<CashSessionRecord, String> {
    cash::open_session(&pool, &sessions, &session_token, request).await
}

#[tauri::command]
pub async fn close_cash_session(
    pool: State<'_, SqlitePool>,
    sessions: State<'_, AuthSessionStore>,
    session_token: String,
    request: CloseCashSessionRequest,
) -> Result<CashSessionRecord, String> {
    cash::close_session(
        &pool,
        &sessions,
        &session_token,
        &request.session_id,
        request.counted_balance_cents,
    )
    .await
}

#[tauri::command]
pub async fn create_cash_movement(
    pool: State<'_, SqlitePool>,
    sessions: State<'_, AuthSessionStore>,
    session_token: String,
    request: CreateCashMovementRequest,
) -> Result<crate::models::cash::CashMovementRecord, String> {
    cash::create_movement(&pool, &sessions, &session_token, request).await
}
