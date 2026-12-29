use sqlx::SqlitePool;
use tauri::State;

use crate::{
    models::{
        auth::AuthSessionStore,
        users::{CreateUserRequest, UpdateUserRequest, UserRecord},
    },
    services::users,
};

#[tauri::command]
pub async fn list_users(
    pool: State<'_, SqlitePool>,
    sessions: State<'_, AuthSessionStore>,
    session_token: String,
    search: String,
) -> Result<Vec<UserRecord>, String> {
    users::list_users(&pool, &sessions, &session_token, &search).await
}

#[tauri::command]
pub async fn create_user(
    pool: State<'_, SqlitePool>,
    sessions: State<'_, AuthSessionStore>,
    session_token: String,
    request: CreateUserRequest,
) -> Result<UserRecord, String> {
    users::create_user(&pool, &sessions, &session_token, request).await
}

#[tauri::command]
pub async fn update_user(
    pool: State<'_, SqlitePool>,
    sessions: State<'_, AuthSessionStore>,
    session_token: String,
    request: UpdateUserRequest,
) -> Result<UserRecord, String> {
    users::update_user(&pool, &sessions, &session_token, request).await
}
