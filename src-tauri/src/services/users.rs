use argon2::{
    Argon2,
    password_hash::{PasswordHasher, SaltString},
};
use rand_core::OsRng;
use sqlx::{Row, SqliteConnection, SqlitePool};
use uuid::Uuid;

use crate::{
    models::{
        auth::{AuthSessionStore, AuthenticatedUser},
        users::{CreateUserRequest, UpdateUserRequest, UserRecord},
    },
    repositories::users as user_repository,
    services::auth::authorize,
};

pub async fn list_users(
    pool: &SqlitePool,
    sessions: &AuthSessionStore,
    session_token: &str,
    search: &str,
) -> Result<Vec<UserRecord>, String> {
    authorize(pool, sessions, session_token, "users:manage").await?;
    user_repository::list_users(pool, search).await
}

pub async fn create_user(
    pool: &SqlitePool,
    sessions: &AuthSessionStore,
    session_token: &str,
    request: CreateUserRequest,
) -> Result<UserRecord, String> {
    let user = authorize(pool, sessions, session_token, "users:manage").await?;
    let request = validate_create_request(request)?;
    let password_hash = hash_password(&request.password)?;
    let user_id = Uuid::new_v4().to_string();
    let mut transaction = pool
        .begin()
        .await
        .map_err(|_| "No se pudo iniciar el registro del usuario.".to_owned())?;
    let username_exists: bool =
        sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM users WHERE username = ? COLLATE NOCASE)")
            .bind(&request.username)
            .fetch_one(&mut *transaction)
            .await
            .map_err(|_| "No se pudo comprobar la disponibilidad del usuario.".to_owned())?;
    if username_exists {
        return Err("Ese nombre de usuario ya está registrado.".to_owned());
    }
    let role_id = role_id(&mut transaction, &request.role).await?;
    sqlx::query(
        "INSERT INTO users (id, role_id, username, password_hash, display_name) VALUES (?, ?, ?, ?, ?)",
    )
    .bind(&user_id)
    .bind(role_id)
    .bind(&request.username)
    .bind(password_hash)
    .bind(&request.name)
    .execute(&mut *transaction)
    .await
    .map_err(|_| "No se pudo crear la cuenta; revisa que el usuario no esté duplicado.".to_owned())?;
    record_audit(&mut transaction, &user, "user.created", &user_id).await?;
    transaction
        .commit()
        .await
        .map_err(|_| "No se pudo confirmar el registro del usuario.".to_owned())?;
    user_repository::find_user(pool, &user_id)
        .await?
        .ok_or_else(|| "El usuario se creó, pero no se pudo volver a consultar.".to_owned())
}

pub async fn update_user(
    pool: &SqlitePool,
    sessions: &AuthSessionStore,
    session_token: &str,
    request: UpdateUserRequest,
) -> Result<UserRecord, String> {
    let acting_user = authorize(pool, sessions, session_token, "users:manage").await?;
    let request = validate_update_request(request)?;
    let password_hash = request.password.as_deref().map(hash_password).transpose()?;
    let role_id = role_id_from_pool(pool, &request.role).await?;
    let mut transaction = pool
        .begin()
        .await
        .map_err(|_| "No se pudo iniciar la actualización del usuario.".to_owned())?;
    let current = sqlx::query(
        "SELECT roles.code AS role, users.active FROM users \
         JOIN roles ON roles.id = users.role_id WHERE users.id = ?",
    )
    .bind(&request.user_id)
    .fetch_optional(&mut *transaction)
    .await
    .map_err(|_| "No se pudo consultar la cuenta que deseas modificar.".to_owned())?
    .ok_or_else(|| "La cuenta que deseas modificar no existe.".to_owned())?;
    let current_role: String = current
        .try_get("role")
        .map_err(|_| "No se pudo leer el rol actual.".to_owned())?;
    let current_active: bool = current
        .try_get("active")
        .map_err(|_| "No se pudo leer el estado actual.".to_owned())?;

    if request.user_id == acting_user.id && (request.role != current_role || !request.active) {
        return Err("No puedes cambiar tu propio rol ni desactivar tu cuenta.".to_owned());
    }
    if current_role == "admin" && (request.role != "admin" || !request.active) {
        let other_active_admins: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM users JOIN roles ON roles.id = users.role_id \
             WHERE roles.code = 'admin' AND users.active = 1 AND users.id != ?",
        )
        .bind(&request.user_id)
        .fetch_one(&mut *transaction)
        .await
        .map_err(|_| "No se pudo comprobar que quede un administrador activo.".to_owned())?;
        if other_active_admins == 0 {
            return Err(
                "No se puede desactivar o degradar al último administrador activo.".to_owned(),
            );
        }
    }

    sqlx::query(
        "UPDATE users SET role_id = ?, display_name = ?, active = ?, \
         password_hash = COALESCE(?, password_hash), updated_at = CURRENT_TIMESTAMP WHERE id = ?",
    )
    .bind(role_id)
    .bind(&request.name)
    .bind(request.active)
    .bind(password_hash)
    .bind(&request.user_id)
    .execute(&mut *transaction)
    .await
    .map_err(|_| "No se pudieron guardar los cambios del usuario.".to_owned())?;
    record_audit(
        &mut transaction,
        &acting_user,
        "user.updated",
        &request.user_id,
    )
    .await?;
    transaction
        .commit()
        .await
        .map_err(|_| "No se pudieron confirmar los cambios del usuario.".to_owned())?;

    if current_role != request.role
        || current_active != request.active
        || request.password.is_some()
    {
        sessions.invalidate_user(&request.user_id)?;
    }
    user_repository::find_user(pool, &request.user_id)
        .await?
        .ok_or_else(|| "El usuario se actualizó, pero no se pudo volver a consultar.".to_owned())
}

fn validate_create_request(mut request: CreateUserRequest) -> Result<CreateUserRequest, String> {
    request.username = request.username.trim().to_owned();
    request.name = request.name.trim().to_owned();
    validate_identity(&request.username, &request.name, &request.role)?;
    validate_password(&request.password)?;
    Ok(request)
}

fn validate_update_request(mut request: UpdateUserRequest) -> Result<UpdateUserRequest, String> {
    request.user_id = request.user_id.trim().to_owned();
    request.name = request.name.trim().to_owned();
    if request.user_id.is_empty() {
        return Err("El usuario seleccionado no es válido.".to_owned());
    }
    validate_name(&request.name)?;
    validate_role(&request.role)?;
    if let Some(password) = request.password.as_deref() {
        validate_password(password)?;
    }
    Ok(request)
}

fn validate_identity(username: &str, name: &str, role: &str) -> Result<(), String> {
    if !(3..=64).contains(&username.len())
        || !username
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'_' | b'-'))
    {
        return Err(
            "El usuario debe tener entre 3 y 64 caracteres: letras, números, punto, guion o guion bajo."
                .to_owned(),
        );
    }
    validate_name(name)?;
    validate_role(role)
}

fn validate_name(name: &str) -> Result<(), String> {
    if name.is_empty() || name.chars().count() > 120 {
        return Err("El nombre debe tener entre 1 y 120 caracteres.".to_owned());
    }
    Ok(())
}

fn validate_role(role: &str) -> Result<(), String> {
    if role != "admin" && role != "cashier" {
        return Err("Selecciona un rol válido.".to_owned());
    }
    Ok(())
}

fn validate_password(password: &str) -> Result<(), String> {
    if !(12..=256).contains(&password.chars().count()) {
        return Err("La contraseña debe tener entre 12 y 256 caracteres.".to_owned());
    }
    Ok(())
}

fn hash_password(password: &str) -> Result<String, String> {
    let salt = SaltString::generate(&mut OsRng);
    Argon2::default()
        .hash_password(password.as_bytes(), &salt)
        .map(|hash| hash.to_string())
        .map_err(|_| "No se pudo proteger la contraseña del usuario.".to_owned())
}

async fn role_id(
    transaction: &mut sqlx::Transaction<'_, sqlx::Sqlite>,
    role: &str,
) -> Result<String, String> {
    sqlx::query_scalar("SELECT id FROM roles WHERE code = ?")
        .bind(role)
        .fetch_optional(&mut **transaction)
        .await
        .map_err(|_| "No se pudo consultar el rol seleccionado.".to_owned())?
        .ok_or_else(|| "El rol seleccionado no existe.".to_owned())
}

async fn role_id_from_pool(pool: &SqlitePool, role: &str) -> Result<String, String> {
    sqlx::query_scalar("SELECT id FROM roles WHERE code = ?")
        .bind(role)
        .fetch_optional(pool)
        .await
        .map_err(|_| "No se pudo consultar el rol seleccionado.".to_owned())?
        .ok_or_else(|| "El rol seleccionado no existe.".to_owned())
}

async fn record_audit(
    connection: &mut SqliteConnection,
    user: &AuthenticatedUser,
    action: &str,
    subject_user_id: &str,
) -> Result<(), String> {
    sqlx::query(
        "INSERT INTO audit_log (id, user_id, action, entity_type, entity_id) VALUES (?, ?, ?, 'user', ?)",
    )
    .bind(Uuid::new_v4().to_string())
    .bind(&user.id)
    .bind(action)
    .bind(subject_user_id)
    .execute(connection)
    .await
    .map_err(|_| "No se pudo registrar la auditoría del usuario.".to_owned())?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn user_inputs_enforce_valid_roles_names_usernames_and_passwords() {
        assert!(validate_identity("medina.cashier-1", "Cajero Uno", "cashier").is_ok());
        assert!(validate_identity("ab", "Cajero Uno", "cashier").is_err());
        assert!(validate_identity("name with spaces", "Cajero Uno", "cashier").is_err());
        assert!(validate_identity("admin2", "Administrador", "owner").is_err());
        assert!(validate_password("TooShort123").is_err());
        assert!(validate_password("LongEnoughPassword1").is_ok());
    }
}
