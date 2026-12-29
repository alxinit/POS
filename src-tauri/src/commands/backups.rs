use sqlx::SqlitePool;
use tauri::{AppHandle, State};

use crate::{
    models::{auth::AuthSessionStore, backups::BackupRecord},
    services::backups,
};

#[tauri::command]
pub async fn list_backups(
    app: AppHandle,
    pool: State<'_, SqlitePool>,
    sessions: State<'_, AuthSessionStore>,
    session_token: String,
) -> Result<Vec<BackupRecord>, String> {
    backups::list_backups(&app, &pool, &sessions, &session_token).await
}

#[tauri::command]
pub async fn create_backup(
    app: AppHandle,
    pool: State<'_, SqlitePool>,
    sessions: State<'_, AuthSessionStore>,
    session_token: String,
) -> Result<BackupRecord, String> {
    backups::create_backup(&app, &pool, &sessions, &session_token).await
}

#[tauri::command]
pub async fn restore_backup(
    app: AppHandle,
    pool: State<'_, SqlitePool>,
    sessions: State<'_, AuthSessionStore>,
    session_token: String,
    file_name: String,
) -> Result<(), String> {
    backups::stage_restore(&app, &pool, &sessions, &session_token, &file_name).await
}
