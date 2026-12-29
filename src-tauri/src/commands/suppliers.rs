use sqlx::SqlitePool;
use tauri::State;

use crate::{
    models::{
        auth::AuthSessionStore,
        suppliers::{SupplierRecord, SupplierRequest},
    },
    services::suppliers,
};

#[tauri::command]
pub async fn list_suppliers(
    pool: State<'_, SqlitePool>,
    sessions: State<'_, AuthSessionStore>,
    session_token: String,
    search: String,
    include_inactive: bool,
) -> Result<Vec<SupplierRecord>, String> {
    suppliers::list_suppliers(&pool, &sessions, &session_token, &search, include_inactive).await
}

#[tauri::command]
pub async fn create_supplier(
    pool: State<'_, SqlitePool>,
    sessions: State<'_, AuthSessionStore>,
    session_token: String,
    request: SupplierRequest,
) -> Result<SupplierRecord, String> {
    suppliers::create_supplier(&pool, &sessions, &session_token, request).await
}

#[tauri::command]
pub async fn update_supplier(
    pool: State<'_, SqlitePool>,
    sessions: State<'_, AuthSessionStore>,
    session_token: String,
    supplier_id: String,
    request: SupplierRequest,
) -> Result<SupplierRecord, String> {
    suppliers::update_supplier(&pool, &sessions, &session_token, &supplier_id, request).await
}

#[tauri::command]
pub async fn deactivate_supplier(
    pool: State<'_, SqlitePool>,
    sessions: State<'_, AuthSessionStore>,
    session_token: String,
    supplier_id: String,
) -> Result<(), String> {
    suppliers::deactivate_supplier(&pool, &sessions, &session_token, &supplier_id).await
}
