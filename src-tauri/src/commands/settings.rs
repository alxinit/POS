use sqlx::SqlitePool;
use tauri::State;

use crate::{
    models::{
        auth::AuthSessionStore,
        settings::{SettingsRecord, SettingsRequest},
    },
    services::settings,
};

#[tauri::command]
pub async fn get_business_settings(
    pool: State<'_, SqlitePool>,
    sessions: State<'_, AuthSessionStore>,
    session_token: String,
) -> Result<SettingsRecord, String> {
    settings::get_settings(&pool, &sessions, &session_token).await
}

#[tauri::command]
pub async fn update_business_settings(
    pool: State<'_, SqlitePool>,
    sessions: State<'_, AuthSessionStore>,
    session_token: String,
    request: SettingsRequest,
) -> Result<SettingsRecord, String> {
    settings::update_settings(&pool, &sessions, &session_token, request).await
}
