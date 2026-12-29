use sqlx::SqlitePool;
use tauri::State;

use crate::{
    models::auth::{AuthSessionStore, LoginResponse},
    services::auth,
};

#[tauri::command]
pub async fn login(
    pool: State<'_, SqlitePool>,
    sessions: State<'_, AuthSessionStore>,
    username: String,
    password: String,
) -> Result<LoginResponse, String> {
    auth::login(&pool, &sessions, &username, &password).await
}

#[tauri::command]
pub fn logout(sessions: State<'_, AuthSessionStore>, session_token: String) -> Result<(), String> {
    auth::logout(&sessions, &session_token)
}
