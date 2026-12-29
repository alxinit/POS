use sqlx::SqlitePool;

use crate::{
    models::{auth::AuthSessionStore, dashboard::DashboardSummary},
    repositories::dashboard as dashboard_repository,
    services::auth::authorize,
};

pub async fn summary(
    pool: &SqlitePool,
    sessions: &AuthSessionStore,
    session_token: &str,
) -> Result<DashboardSummary, String> {
    authorize(pool, sessions, session_token, "dashboard:read").await?;
    dashboard_repository::dashboard_summary(pool).await
}
