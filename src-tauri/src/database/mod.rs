use std::{error::Error, path::Path, time::Duration};

use sqlx::{
    SqlitePool,
    migrate::Migrator,
    sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions},
};

pub(crate) static MIGRATOR: Migrator = sqlx::migrate!("./migrations");

pub async fn initialize(database_path: &Path) -> Result<SqlitePool, Box<dyn Error + Send + Sync>> {
    if let Some(parent) = database_path.parent() {
        std::fs::create_dir_all(parent)?;
    }

    let pool = SqlitePoolOptions::new()
        .max_connections(5)
        .connect_with(sqlite_options(database_path, true))
        .await?;

    MIGRATOR.run(&pool).await?;

    Ok(pool)
}

pub fn sqlite_options(database_path: &Path, create_if_missing: bool) -> SqliteConnectOptions {
    SqliteConnectOptions::new()
        .filename(database_path)
        .create_if_missing(create_if_missing)
        .foreign_keys(true)
        .journal_mode(SqliteJournalMode::Wal)
        .busy_timeout(Duration::from_secs(5))
}

pub async fn validate_sqlite_file(database_path: &Path) -> Result<(), String> {
    let pool = SqlitePoolOptions::new()
        .max_connections(1)
        .connect_with(
            SqliteConnectOptions::new()
                .filename(database_path)
                .read_only(true)
                .foreign_keys(true),
        )
        .await
        .map_err(|_| "No se pudo abrir el archivo SQLite para validarlo.".to_owned())?;
    let integrity: String = sqlx::query_scalar("PRAGMA integrity_check")
        .fetch_one(&pool)
        .await
        .map_err(|_| "No se pudo comprobar la integridad del archivo SQLite.".to_owned())?;
    if integrity != "ok" {
        return Err("La comprobación de integridad SQLite reportó errores.".to_owned());
    }
    let required_tables: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM sqlite_master WHERE type = 'table' \
         AND name IN ('_sqlx_migrations', 'users', 'products', 'sales', 'business_profile', 'receipt_settings')",
    )
    .fetch_one(&pool)
    .await
    .map_err(|_| "No se pudo verificar el esquema del archivo SQLite.".to_owned())?;
    if required_tables != 6 {
        return Err("El archivo no contiene el esquema completo de MEDINA POS.".to_owned());
    }
    let failed_migrations: i64 =
        sqlx::query_scalar("SELECT count(*) FROM _sqlx_migrations WHERE success = 0")
            .fetch_one(&pool)
            .await
            .map_err(|_| "No se pudo verificar el historial de migraciones.".to_owned())?;
    if failed_migrations > 0 {
        return Err("El archivo contiene migraciones incompletas.".to_owned());
    }
    if sqlx::query("PRAGMA foreign_key_check")
        .fetch_optional(&pool)
        .await
        .map_err(|_| "No se pudieron comprobar las relaciones del archivo SQLite.".to_owned())?
        .is_some()
    {
        return Err(
            "El archivo contiene referencias que no cumplen sus claves foráneas.".to_owned(),
        );
    }
    pool.close().await;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn initial_migration_creates_core_tables_and_constraints() {
        tauri::async_runtime::block_on(async {
            let options = SqliteConnectOptions::new()
                .filename(":memory:")
                .foreign_keys(true);
            let pool = SqlitePoolOptions::new()
                .max_connections(1)
                .connect_with(options)
                .await
                .expect("in-memory SQLite connection should open");

            MIGRATOR
                .run(&pool)
                .await
                .expect("initial migration should succeed");

            let product_table: String = sqlx::query_scalar(
                "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'products'",
            )
            .fetch_one(&pool)
            .await
            .expect("products table should exist");
            assert_eq!(product_table, "products");

            let foreign_keys_enabled: i64 = sqlx::query_scalar("PRAGMA foreign_keys")
                .fetch_one(&pool)
                .await
                .expect("foreign key pragma should be available");
            assert_eq!(foreign_keys_enabled, 1);

            pool.close().await;
        });
    }
}
