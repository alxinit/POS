use sqlx::SqlitePool;
use tauri::State;

use crate::{
    models::setup::{SetupRequest, SetupResult},
    services::setup,
};

#[tauri::command]
pub async fn is_setup_complete(pool: State<'_, SqlitePool>) -> Result<bool, String> {
    setup::is_setup_complete(&pool).await
}

#[tauri::command]
pub async fn complete_initial_setup(
    pool: State<'_, SqlitePool>,
    request: SetupRequest,
) -> Result<SetupResult, String> {
    setup::complete_initial_setup(&pool, request).await
}
