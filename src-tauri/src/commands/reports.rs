use sqlx::SqlitePool;
use tauri::State;

use crate::{
    models::{auth::AuthSessionStore, reports::SalesReport},
    services::reports,
};

#[tauri::command]
pub async fn get_sales_report(
    pool: State<'_, SqlitePool>,
    sessions: State<'_, AuthSessionStore>,
    session_token: String,
    range_days: i64,
) -> Result<SalesReport, String> {
    reports::sales_report(&pool, &sessions, &session_token, range_days).await
}
