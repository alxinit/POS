use std::{
    fs,
    path::{Path, PathBuf},
    time::{Duration, SystemTime, UNIX_EPOCH},
};

use sqlx::SqlitePool;
use tauri::{AppHandle, Manager};
use uuid::Uuid;

use crate::{
    models::{
        auth::{AuthSessionStore, AuthenticatedUser},
        backups::BackupRecord,
    },
    services::auth::authorize,
};

const STAGED_RESTORE_FILE: &str = "restore.pending.sqlite3";

pub async fn list_backups(
    app: &AppHandle,
    pool: &SqlitePool,
    sessions: &AuthSessionStore,
    session_token: &str,
) -> Result<Vec<BackupRecord>, String> {
    authorize(pool, sessions, session_token, "backups:manage").await?;
    let directory = backup_directory(app)?;
    if !directory.exists() {
        return Ok(Vec::new());
    }
    let entries = fs::read_dir(&directory)
        .map_err(|_| "No se pudo consultar el directorio de respaldos.".to_owned())?;
    let mut backups = Vec::new();
    for entry in entries {
        let entry = entry.map_err(|_| "No se pudo leer un respaldo local.".to_owned())?;
        let metadata = entry
            .file_type()
            .map_err(|_| "No se pudo comprobar un respaldo local.".to_owned())?;
        if !metadata.is_file() {
            continue;
        }
        let file_name = entry.file_name().to_string_lossy().into_owned();
        if !is_backup_file_name(&file_name) {
            continue;
        }
        let metadata = entry
            .metadata()
            .map_err(|_| "No se pudieron leer los datos de un respaldo.".to_owned())?;
        let modified_at_unix_ms = metadata
            .modified()
            .unwrap_or(UNIX_EPOCH)
            .duration_since(UNIX_EPOCH)
            .unwrap_or(Duration::ZERO)
            .as_millis()
            .min(u64::MAX as u128) as u64;
        backups.push(BackupRecord {
            file_name,
            size_bytes: metadata.len(),
            modified_at_unix_ms,
        });
    }
    backups.sort_by(|left, right| right.modified_at_unix_ms.cmp(&left.modified_at_unix_ms));
    Ok(backups)
}

pub async fn create_backup(
    app: &AppHandle,
    pool: &SqlitePool,
    sessions: &AuthSessionStore,
    session_token: &str,
) -> Result<BackupRecord, String> {
    let user = authorize(pool, sessions, session_token, "backups:manage").await?;
    let directory = backup_directory(app)?;
    fs::create_dir_all(&directory)
        .map_err(|_| "No se pudo crear el directorio local de respaldos.".to_owned())?;
    let file_name = format!("backup-{}-{}.sqlite3", unix_time_ms(), Uuid::new_v4());
    let destination = directory.join(&file_name);
    let destination_string = destination.to_string_lossy().into_owned();
    if let Err(error) = sqlx::query("VACUUM INTO ?")
        .bind(destination_string)
        .execute(pool)
        .await
    {
        remove_created_file(&destination)?;
        return Err(format!("No se pudo crear el respaldo: {error}"));
    }
    if let Err(error) = crate::database::validate_sqlite_file(&destination).await {
        remove_created_file(&destination)?;
        return Err(format!(
            "El respaldo generado no pasó la verificación: {error}"
        ));
    }
    if let Err(error) = audit_backup(pool, &user, "backup.created", &file_name).await {
        remove_created_file(&destination)?;
        return Err(error);
    }
    backup_record(&destination, file_name)
}

pub async fn stage_restore(
    app: &AppHandle,
    pool: &SqlitePool,
    sessions: &AuthSessionStore,
    session_token: &str,
    file_name: &str,
) -> Result<(), String> {
    let user = authorize(pool, sessions, session_token, "backups:manage").await?;
    if !is_backup_file_name(file_name) {
        return Err("El nombre de respaldo seleccionado no es válido.".to_owned());
    }
    let directory = backup_directory(app)?;
    let source = directory.join(file_name);
    let source_type = fs::symlink_metadata(&source)
        .map_err(|_| "No se encontró el respaldo seleccionado.".to_owned())?
        .file_type();
    if !source_type.is_file() {
        return Err("El respaldo seleccionado no es un archivo normal.".to_owned());
    }
    crate::database::validate_sqlite_file(&source)
        .await
        .map_err(|error| format!("El respaldo no es válido y no se restauró: {error}"))?;

    let app_data = app_data_directory(app)?;
    let staged = app_data.join(STAGED_RESTORE_FILE);
    if staged.exists() {
        return Err("Ya hay una restauración pendiente. Cierra y vuelve a abrir la aplicación antes de iniciar otra.".to_owned());
    }
    fs::copy(&source, &staged)
        .map_err(|_| "No se pudo preparar el respaldo para restauración.".to_owned())?;
    if let Err(error) = crate::database::validate_sqlite_file(&staged).await {
        remove_created_file(&staged)?;
        return Err(format!(
            "La copia preparada no pasó la verificación: {error}"
        ));
    }
    if let Err(error) = audit_backup(pool, &user, "backup.restore_staged", file_name).await {
        remove_created_file(&staged)?;
        return Err(error);
    }

    pool.close().await;
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(900));
        app.exit(0);
    });
    Ok(())
}

pub fn apply_pending_restore(
    database_path: &Path,
) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let app_data = database_path.parent().ok_or_else(|| {
        std::io::Error::other("La ruta de base de datos no tiene directorio padre.")
    })?;
    let staged = app_data.join(STAGED_RESTORE_FILE);
    if !staged.exists() {
        return Ok(());
    }
    tauri::async_runtime::block_on(crate::database::validate_sqlite_file(&staged))
        .map_err(std::io::Error::other)?;

    let backup_directory = app_data.join("backups");
    fs::create_dir_all(&backup_directory)?;
    let safety_backup =
        backup_directory.join(format!("backup-before-restore-{}.sqlite3", Uuid::new_v4()));
    if database_path.exists() {
        let options = crate::database::sqlite_options(database_path, false);
        let pool = tauri::async_runtime::block_on(
            sqlx::sqlite::SqlitePoolOptions::new()
                .max_connections(1)
                .connect_with(options),
        )?;
        let safety_path = safety_backup.to_string_lossy().into_owned();
        let snapshot = tauri::async_runtime::block_on(
            sqlx::query("VACUUM INTO ?")
                .bind(safety_path)
                .execute(&pool),
        );
        tauri::async_runtime::block_on(pool.close());
        snapshot?;
        tauri::async_runtime::block_on(crate::database::validate_sqlite_file(&safety_backup))
            .map_err(std::io::Error::other)?;
    }

    remove_sidecar(database_path, "-wal")?;
    remove_sidecar(database_path, "-shm")?;
    let moved_original = database_path.exists();
    if moved_original {
        fs::rename(database_path, &safety_backup)?;
    }
    if let Err(restore_error) = fs::rename(&staged, database_path) {
        if moved_original {
            fs::rename(&safety_backup, database_path)?;
        }
        return Err(Box::new(restore_error));
    }
    Ok(())
}

fn backup_directory(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app_data_directory(app)?.join("backups"))
}

fn app_data_directory(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map_err(|_| "No se pudo resolver la carpeta de datos de MEDINA POS.".to_owned())
}

fn is_backup_file_name(file_name: &str) -> bool {
    file_name.starts_with("backup-")
        && file_name.ends_with(".sqlite3")
        && file_name.len() <= 100
        && file_name
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.'))
        && Path::new(file_name)
            .file_name()
            .and_then(|name| name.to_str())
            == Some(file_name)
}

fn backup_record(path: &Path, file_name: String) -> Result<BackupRecord, String> {
    let metadata =
        fs::metadata(path).map_err(|_| "No se pudieron leer los datos del respaldo.".to_owned())?;
    let modified_at_unix_ms = metadata
        .modified()
        .map_err(|_| "No se pudo consultar la fecha del respaldo.".to_owned())?
        .duration_since(UNIX_EPOCH)
        .map_err(|_| "La fecha del respaldo no es válida.".to_owned())?
        .as_millis()
        .min(u64::MAX as u128) as u64;
    Ok(BackupRecord {
        file_name,
        size_bytes: metadata.len(),
        modified_at_unix_ms,
    })
}

fn remove_created_file(path: &Path) -> Result<(), String> {
    if path.exists() {
        fs::remove_file(path)
            .map_err(|_| "No se pudo limpiar el archivo parcial de respaldo.".to_owned())?;
    }
    Ok(())
}

fn remove_sidecar(database_path: &Path, suffix: &str) -> std::io::Result<()> {
    let mut path = database_path.as_os_str().to_owned();
    path.push(suffix);
    let path = PathBuf::from(path);
    if path.exists() {
        fs::remove_file(path)?;
    }
    Ok(())
}

fn unix_time_ms() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or(Duration::ZERO)
        .as_millis()
}

async fn audit_backup(
    pool: &SqlitePool,
    user: &AuthenticatedUser,
    action: &str,
    file_name: &str,
) -> Result<(), String> {
    let mut transaction = pool
        .begin()
        .await
        .map_err(|_| "No se pudo iniciar la auditoría del respaldo.".to_owned())?;
    sqlx::query(
        "INSERT INTO audit_log (id, user_id, action, entity_type, entity_id) VALUES (?, ?, ?, 'backup', ?)",
    )
    .bind(Uuid::new_v4().to_string())
    .bind(&user.id)
    .bind(action)
    .bind(file_name)
    .execute(&mut *transaction)
    .await
    .map_err(|_| "No se pudo registrar la operación de respaldo.".to_owned())?;
    transaction
        .commit()
        .await
        .map_err(|_| "No se pudo confirmar la auditoría del respaldo.".to_owned())
}
