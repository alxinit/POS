use sqlx::SqlitePool;
use tauri::State;

use crate::{
    models::{
        auth::AuthSessionStore,
        inventory::{
            InventoryAdjustmentRequest, InventoryAdjustmentResult, InventoryMovementRecord,
        },
    },
    services::inventory,
};

#[tauri::command]
pub async fn list_inventory_movements(
    pool: State<'_, SqlitePool>,
    sessions: State<'_, AuthSessionStore>,
    session_token: String,
    search: String,
) -> Result<Vec<InventoryMovementRecord>, String> {
    inventory::list_movements(&pool, &sessions, &session_token, &search).await
}

#[tauri::command]
pub async fn adjust_inventory(
    pool: State<'_, SqlitePool>,
    sessions: State<'_, AuthSessionStore>,
    session_token: String,
    request: InventoryAdjustmentRequest,
) -> Result<InventoryAdjustmentResult, String> {
    inventory::adjust_inventory(&pool, &sessions, &session_token, request).await
}
