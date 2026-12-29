use sqlx::SqlitePool;
use tauri::State;

use crate::{
    models::{
        auth::AuthSessionStore,
        customers::{CustomerOption, CustomerRecord, CustomerRequest},
        sales::SaleRecord,
    },
    services::customers,
};

#[tauri::command]
pub async fn list_customers(
    pool: State<'_, SqlitePool>,
    sessions: State<'_, AuthSessionStore>,
    session_token: String,
    search: String,
    include_inactive: bool,
) -> Result<Vec<CustomerRecord>, String> {
    customers::list_customers(&pool, &sessions, &session_token, &search, include_inactive).await
}

#[tauri::command]
pub async fn search_pos_customers(
    pool: State<'_, SqlitePool>,
    sessions: State<'_, AuthSessionStore>,
    session_token: String,
    search: String,
) -> Result<Vec<CustomerOption>, String> {
    customers::search_pos_customers(&pool, &sessions, &session_token, &search).await
}

#[tauri::command]
pub async fn create_customer(
    pool: State<'_, SqlitePool>,
    sessions: State<'_, AuthSessionStore>,
    session_token: String,
    request: CustomerRequest,
) -> Result<CustomerRecord, String> {
    customers::create_customer(&pool, &sessions, &session_token, request).await
}

#[tauri::command]
pub async fn update_customer(
    pool: State<'_, SqlitePool>,
    sessions: State<'_, AuthSessionStore>,
    session_token: String,
    customer_id: String,
    request: CustomerRequest,
) -> Result<CustomerRecord, String> {
    customers::update_customer(&pool, &sessions, &session_token, &customer_id, request).await
}

#[tauri::command]
pub async fn deactivate_customer(
    pool: State<'_, SqlitePool>,
    sessions: State<'_, AuthSessionStore>,
    session_token: String,
    customer_id: String,
) -> Result<(), String> {
    customers::deactivate_customer(&pool, &sessions, &session_token, &customer_id).await
}

#[tauri::command]
pub async fn list_customer_sales(
    pool: State<'_, SqlitePool>,
    sessions: State<'_, AuthSessionStore>,
    session_token: String,
    customer_id: String,
) -> Result<Vec<SaleRecord>, String> {
    customers::list_customer_sales(&pool, &sessions, &session_token, &customer_id).await
}
