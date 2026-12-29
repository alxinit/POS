use sqlx::SqlitePool;
use tauri::State;

use crate::{
    models::{
        auth::AuthSessionStore,
        products::{
            CreateProductRequest, NamedEntityRequest, ProductOption, ProductRecord,
            ProductSettings, UpdateProductRequest,
        },
    },
    services::products,
};

#[tauri::command]
pub async fn list_products(
    pool: State<'_, SqlitePool>,
    sessions: State<'_, AuthSessionStore>,
    session_token: String,
    search: String,
    include_inactive: bool,
) -> Result<Vec<ProductRecord>, String> {
    products::list_products(&pool, &sessions, &session_token, &search, include_inactive).await
}

#[tauri::command]
pub async fn list_product_categories(
    pool: State<'_, SqlitePool>,
    sessions: State<'_, AuthSessionStore>,
    session_token: String,
) -> Result<Vec<ProductOption>, String> {
    products::list_categories(&pool, &sessions, &session_token).await
}

#[tauri::command]
pub async fn list_product_brands(
    pool: State<'_, SqlitePool>,
    sessions: State<'_, AuthSessionStore>,
    session_token: String,
) -> Result<Vec<ProductOption>, String> {
    products::list_brands(&pool, &sessions, &session_token).await
}

#[tauri::command]
pub async fn get_product_settings(
    pool: State<'_, SqlitePool>,
    sessions: State<'_, AuthSessionStore>,
    session_token: String,
) -> Result<ProductSettings, String> {
    products::settings(&pool, &sessions, &session_token).await
}

#[tauri::command]
pub async fn create_product(
    pool: State<'_, SqlitePool>,
    sessions: State<'_, AuthSessionStore>,
    session_token: String,
    request: CreateProductRequest,
) -> Result<ProductRecord, String> {
    products::create_product(&pool, &sessions, &session_token, request).await
}

#[tauri::command]
pub async fn update_product(
    pool: State<'_, SqlitePool>,
    sessions: State<'_, AuthSessionStore>,
    session_token: String,
    request: UpdateProductRequest,
) -> Result<ProductRecord, String> {
    products::update_product(&pool, &sessions, &session_token, request).await
}

#[tauri::command]
pub async fn deactivate_product(
    pool: State<'_, SqlitePool>,
    sessions: State<'_, AuthSessionStore>,
    session_token: String,
    product_id: String,
) -> Result<(), String> {
    products::deactivate_product(&pool, &sessions, &session_token, &product_id).await
}

#[tauri::command]
pub async fn create_product_category(
    pool: State<'_, SqlitePool>,
    sessions: State<'_, AuthSessionStore>,
    session_token: String,
    request: NamedEntityRequest,
) -> Result<ProductOption, String> {
    products::create_category(&pool, &sessions, &session_token, request).await
}

#[tauri::command]
pub async fn create_product_brand(
    pool: State<'_, SqlitePool>,
    sessions: State<'_, AuthSessionStore>,
    session_token: String,
    request: NamedEntityRequest,
) -> Result<ProductOption, String> {
    products::create_brand(&pool, &sessions, &session_token, request).await
}
