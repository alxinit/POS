use sqlx::{Row, SqlitePool, sqlite::SqliteRow};

use crate::models::users::UserRecord;

pub async fn list_users(pool: &SqlitePool, search: &str) -> Result<Vec<UserRecord>, String> {
    let search = search.trim();
    let rows = sqlx::query(
        "SELECT users.id, users.username, users.display_name AS name, roles.code AS role, \
         users.active, users.created_at FROM users JOIN roles ON roles.id = users.role_id \
         WHERE (? = '' OR users.username LIKE '%' || ? || '%' COLLATE NOCASE \
              OR users.display_name LIKE '%' || ? || '%' COLLATE NOCASE \
              OR roles.name LIKE '%' || ? || '%' COLLATE NOCASE) \
         ORDER BY users.active DESC, users.display_name COLLATE NOCASE LIMIT 500",
    )
    .bind(search)
    .bind(search)
    .bind(search)
    .bind(search)
    .fetch_all(pool)
    .await
    .map_err(|_| "No se pudo consultar el directorio de usuarios.".to_owned())?;
    rows.into_iter().map(row_to_user).collect()
}

pub async fn find_user(pool: &SqlitePool, user_id: &str) -> Result<Option<UserRecord>, String> {
    let row = sqlx::query(
        "SELECT users.id, users.username, users.display_name AS name, roles.code AS role, \
         users.active, users.created_at FROM users JOIN roles ON roles.id = users.role_id \
         WHERE users.id = ?",
    )
    .bind(user_id)
    .fetch_optional(pool)
    .await
    .map_err(|_| "No se pudo consultar la cuenta.".to_owned())?;
    row.map(row_to_user).transpose()
}

fn row_to_user(row: SqliteRow) -> Result<UserRecord, String> {
    Ok(UserRecord {
        id: row
            .try_get("id")
            .map_err(|_| "No se pudo leer la cuenta.".to_owned())?,
        username: row
            .try_get("username")
            .map_err(|_| "No se pudo leer el usuario.".to_owned())?,
        name: row
            .try_get("name")
            .map_err(|_| "No se pudo leer el nombre del usuario.".to_owned())?,
        role: row
            .try_get("role")
            .map_err(|_| "No se pudo leer el rol del usuario.".to_owned())?,
        active: row
            .try_get("active")
            .map_err(|_| "No se pudo leer el estado del usuario.".to_owned())?,
        created_at: row
            .try_get("created_at")
            .map_err(|_| "No se pudo leer la fecha del usuario.".to_owned())?,
    })
}
