use sqlx::SqlitePool;

use crate::{
    models::{auth::AuthSessionStore, reports::SalesReport},
    repositories::reports as report_repository,
    services::auth::authorize,
};

pub async fn sales_report(
    pool: &SqlitePool,
    sessions: &AuthSessionStore,
    session_token: &str,
    range_days: i64,
) -> Result<SalesReport, String> {
    authorize(pool, sessions, session_token, "reports:read").await?;
    if ![7, 30, 90, 365].contains(&range_days) {
        return Err("Selecciona un periodo válido: 7, 30, 90 o 365 días.".to_owned());
    }
    report_repository::sales_report(pool, range_days).await
}
