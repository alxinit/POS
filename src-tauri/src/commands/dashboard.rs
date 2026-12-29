use sqlx::SqlitePool;
use tauri::State;

use crate::{
    models::{auth::AuthSessionStore, dashboard::DashboardSummary},
    services::dashboard,
};

#[tauri::command]
pub async fn get_dashboard_summary(
    pool: State<'_, SqlitePool>,
    sessions: State<'_, AuthSessionStore>,
    session_token: String,
) -> Result<DashboardSummary, String> {
    dashboard::summary(&pool, &sessions, &session_token).await
}
