use argon2::{
    Argon2,
    password_hash::{PasswordHash, PasswordVerifier},
};
use sqlx::{Row, SqlitePool};
use std::time::{SystemTime, UNIX_EPOCH};
use uuid::Uuid;

use crate::models::auth::{AuthSessionStore, AuthenticatedUser, LoginResponse};

const LOGIN_FAILURE_LIMIT: i64 = 5;
const LOGIN_WINDOW_SECONDS: i64 = 15 * 60;

pub async fn login(
    pool: &SqlitePool,
    sessions: &AuthSessionStore,
    username: &str,
    password: &str,
) -> Result<LoginResponse, String> {
    let username_key = username.trim().to_ascii_lowercase();
    if username_key.is_empty()
        || username_key.chars().count() > 64
        || password.chars().count() > 256
    {
        return Err("Usuario o contraseña incorrectos.".to_owned());
    }
    let now = unix_timestamp()?;
    clear_expired_login_attempts(pool, now).await?;
    if login_is_locked(pool, &username_key, now).await? {
        return Err("No se pudo iniciar sesión. Intenta de nuevo más tarde.".to_owned());
    }
    let row = sqlx::query(
        "SELECT users.id, users.display_name, users.username, users.password_hash, \
         users.active, roles.code AS role \
         FROM users JOIN roles ON roles.id = users.role_id \
         WHERE users.username = ? COLLATE NOCASE",
    )
    .bind(username.trim())
    .fetch_optional(pool)
    .await
    .map_err(|_| "No se pudo consultar la cuenta.".to_owned())?;
    let Some(row) = row else {
        record_failed_login(pool, &username_key, now).await?;
        return Err("Usuario o contraseña incorrectos.".to_owned());
    };

    let active: i64 = row
        .try_get("active")
        .map_err(|_| "No se pudo leer el estado de la cuenta.".to_owned())?;
    let password_hash: String = row
        .try_get("password_hash")
        .map_err(|_| "No se pudo leer la cuenta.".to_owned())?;
    let parsed_hash = PasswordHash::new(&password_hash)
        .map_err(|_| "No se pudo verificar la cuenta.".to_owned())?;

    let password_is_valid = Argon2::default()
        .verify_password(password.as_bytes(), &parsed_hash)
        .is_ok();
    if active != 1 || !password_is_valid {
        record_failed_login(pool, &username_key, now).await?;
        return Err("Usuario o contraseña incorrectos.".to_owned());
    }
    clear_login_attempts(pool, &username_key).await?;

    let user = AuthenticatedUser {
        id: row
            .try_get("id")
            .map_err(|_| "No se pudo leer la cuenta.".to_owned())?,
        name: row
            .try_get("display_name")
            .map_err(|_| "No se pudo leer la cuenta.".to_owned())?,
        username: row
            .try_get("username")
            .map_err(|_| "No se pudo leer la cuenta.".to_owned())?,
        role: row
            .try_get("role")
            .map_err(|_| "No se pudo leer el rol de la cuenta.".to_owned())?,
    };
    let session_token = Uuid::new_v4().to_string();
    sessions.insert(session_token.clone(), user.clone())?;

    Ok(LoginResponse {
        session_token,
        user,
    })
}

async fn login_is_locked(pool: &SqlitePool, username_key: &str, now: i64) -> Result<bool, String> {
    let row = sqlx::query("SELECT locked_until FROM login_attempts WHERE username_key = ?")
        .bind(username_key)
        .fetch_optional(pool)
        .await
        .map_err(|_| {
            "No se pudo comprobar el límite de intentos de inicio de sesión.".to_owned()
        })?;
    let Some(row) = row else {
        return Ok(false);
    };
    let locked_until: Option<i64> = row
        .try_get("locked_until")
        .map_err(|_| "No se pudo leer el estado de bloqueo.".to_owned())?;
    Ok(locked_until.is_some_and(|unlock_time| unlock_time > now))
}

async fn record_failed_login(
    pool: &SqlitePool,
    username_key: &str,
    now: i64,
) -> Result<(), String> {
    sqlx::query(
        "INSERT INTO login_attempts (username_key, failed_attempts, window_started_at, locked_until) \
         VALUES (?, 1, ?, NULL) \
         ON CONFLICT(username_key) DO UPDATE SET \
         failed_attempts = CASE \
             WHEN login_attempts.window_started_at <= excluded.window_started_at - ? \
                 OR (login_attempts.locked_until IS NOT NULL AND login_attempts.locked_until <= excluded.window_started_at) \
             THEN 1 ELSE MIN(login_attempts.failed_attempts + 1, ?) END, \
         window_started_at = CASE \
             WHEN login_attempts.window_started_at <= excluded.window_started_at - ? \
                 OR (login_attempts.locked_until IS NOT NULL AND login_attempts.locked_until <= excluded.window_started_at) \
             THEN excluded.window_started_at ELSE login_attempts.window_started_at END, \
         locked_until = CASE \
             WHEN CASE \
                 WHEN login_attempts.window_started_at <= excluded.window_started_at - ? \
                     OR (login_attempts.locked_until IS NOT NULL AND login_attempts.locked_until <= excluded.window_started_at) \
                 THEN 1 ELSE login_attempts.failed_attempts + 1 END >= ? \
             THEN excluded.window_started_at + ? ELSE NULL END",
    )
    .bind(username_key)
    .bind(now)
    .bind(LOGIN_WINDOW_SECONDS)
    .bind(LOGIN_FAILURE_LIMIT)
    .bind(LOGIN_WINDOW_SECONDS)
    .bind(LOGIN_WINDOW_SECONDS)
    .bind(LOGIN_FAILURE_LIMIT)
    .bind(LOGIN_WINDOW_SECONDS)
    .execute(pool)
    .await
    .map_err(|_| "No se pudo registrar el intento de inicio de sesión.".to_owned())?;
    Ok(())
}

async fn clear_expired_login_attempts(pool: &SqlitePool, now: i64) -> Result<(), String> {
    sqlx::query(
        "DELETE FROM login_attempts \
         WHERE (locked_until IS NOT NULL AND locked_until <= ?) \
         OR (locked_until IS NULL AND window_started_at <= ? - ?)",
    )
    .bind(now)
    .bind(now)
    .bind(LOGIN_WINDOW_SECONDS)
    .execute(pool)
    .await
    .map_err(|_| "No se pudo limpiar el registro de intentos expirados.".to_owned())?;
    Ok(())
}

async fn clear_login_attempts(pool: &SqlitePool, username_key: &str) -> Result<(), String> {
    sqlx::query("DELETE FROM login_attempts WHERE username_key = ?")
        .bind(username_key)
        .execute(pool)
        .await
        .map_err(|_| "No se pudo restablecer el registro de intentos.".to_owned())?;
    Ok(())
}

fn unix_timestamp() -> Result<i64, String> {
    let seconds = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|_| "El reloj del sistema no tiene una fecha válida.".to_owned())?
        .as_secs();
    i64::try_from(seconds).map_err(|_| "La fecha del sistema excede el rango admitido.".to_owned())
}

pub fn logout(sessions: &AuthSessionStore, token: &str) -> Result<(), String> {
    sessions.remove(token)
}

pub async fn authorize(
    pool: &SqlitePool,
    sessions: &AuthSessionStore,
    token: &str,
    permission: &str,
) -> Result<crate::models::auth::AuthenticatedUser, String> {
    let user = sessions.get_user(token)?;
    let permitted: i64 = sqlx::query_scalar(
        "SELECT EXISTS ( \
         SELECT 1 FROM users \
         JOIN role_permissions ON role_permissions.role_id = users.role_id \
         JOIN permissions ON permissions.id = role_permissions.permission_id \
         WHERE users.id = ? AND users.active = 1 AND permissions.code = ? \
         )",
    )
    .bind(&user.id)
    .bind(permission)
    .fetch_one(pool)
    .await
    .map_err(|_| "No se pudieron verificar los permisos de la cuenta.".to_owned())?;

    if permitted == 1 {
        Ok(user)
    } else {
        Err("No tienes permiso para realizar esta operación.".to_owned())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{database::MIGRATOR, models::auth::AuthSessionStore};
    use argon2::{
        Argon2,
        password_hash::{PasswordHasher, SaltString, rand_core::OsRng},
    };
    use sqlx::{
        SqlitePool,
        sqlite::{SqliteConnectOptions, SqlitePoolOptions},
    };

    #[test]
    fn login_and_role_permissions_are_enforced_by_the_backend() {
        tauri::async_runtime::block_on(async {
            let pool: SqlitePool = SqlitePoolOptions::new()
                .max_connections(1)
                .connect_with(
                    SqliteConnectOptions::new()
                        .filename(":memory:")
                        .foreign_keys(true),
                )
                .await
                .expect("in-memory database should open");
            MIGRATOR
                .run(&pool)
                .await
                .expect("migrations should succeed");

            let salt = SaltString::generate(&mut OsRng);
            let password_hash = Argon2::default()
                .hash_password(b"StrongPasswordForTesting", &salt)
                .expect("password should be hashed")
                .to_string();
            for (id, role_id, username) in [
                ("admin-user", "role-admin", "admin"),
                ("cashier-user", "role-cashier", "cashier"),
            ] {
                sqlx::query(
                    "INSERT INTO users (id, role_id, username, password_hash, display_name) \
                     VALUES (?, ?, ?, ?, ?)",
                )
                .bind(id)
                .bind(role_id)
                .bind(username)
                .bind(&password_hash)
                .bind(username)
                .execute(&pool)
                .await
                .expect("seed user should be created");
            }

            let sessions = AuthSessionStore::default();
            let admin = login(&pool, &sessions, "admin", "StrongPasswordForTesting")
                .await
                .expect("valid admin credentials should work");
            assert_eq!(admin.user.role, "admin");
            for permission in [
                "dashboard:read",
                "products:read",
                "products:manage",
                "inventory:manage",
                "sales:create",
                "sales:read-own",
                "sales:read-all",
                "sales:refund",
                "cash:operate-own",
                "cash:manage",
                "reports:read",
                "customers:read",
                "customers:manage",
                "suppliers:manage",
                "purchases:manage",
                "users:manage",
                "settings:manage",
                "backups:manage",
            ] {
                assert!(
                    authorize(&pool, &sessions, &admin.session_token, permission)
                        .await
                        .is_ok(),
                    "administrator should have {permission}"
                );
            }

            let cashier = login(&pool, &sessions, "cashier", "StrongPasswordForTesting")
                .await
                .expect("valid cashier credentials should work");
            assert_eq!(cashier.user.role, "cashier");
            let unauthorized_reversal = crate::services::sales::reverse_sale(
                &pool,
                &sessions,
                &cashier.session_token,
                "sensitive-sale",
                crate::models::sales::ReverseSaleRequest {
                    idempotency_key: "refund-denied-1234".to_owned(),
                    kind: "refund".to_owned(),
                    reason: "No autorizado".to_owned(),
                },
            )
            .await;
            assert!(matches!(
                unauthorized_reversal,
                Err(ref message) if message == "No tienes permiso para realizar esta operación."
            ));
            let unauthorized_partial_return = crate::services::sales::return_sale(
                &pool,
                &sessions,
                &cashier.session_token,
                "sensitive-sale",
                crate::models::sales::ReturnSaleRequest {
                    idempotency_key: "return-denied-123456".to_owned(),
                    reason: "No autorizado".to_owned(),
                    items: vec![crate::models::sales::ReturnSaleLineRequest {
                        sale_item_id: "sensitive-sale-item".to_owned(),
                        quantity: 1.0,
                    }],
                },
            )
            .await;
            assert!(matches!(
                unauthorized_partial_return,
                Err(ref message) if message == "No tienes permiso para realizar esta operación."
            ));
            let reversal_count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM sale_reversals")
                .fetch_one(&pool)
                .await
                .expect("reversals should be queryable");
            assert_eq!(reversal_count, 0);
            let partial_return_count: i64 =
                sqlx::query_scalar("SELECT COUNT(*) FROM sale_partial_returns")
                    .fetch_one(&pool)
                    .await
                    .expect("partial returns should be queryable");
            assert_eq!(partial_return_count, 0);
            for permission in [
                "products:read",
                "sales:create",
                "sales:read-own",
                "cash:operate-own",
                "customers:read",
            ] {
                assert!(
                    authorize(&pool, &sessions, &cashier.session_token, permission)
                        .await
                        .is_ok(),
                    "cashier should have {permission}"
                );
            }
            for permission in [
                "dashboard:read",
                "products:manage",
                "inventory:manage",
                "sales:read-all",
                "sales:refund",
                "cash:manage",
                "reports:read",
                "customers:manage",
                "suppliers:manage",
                "purchases:manage",
                "users:manage",
                "settings:manage",
                "backups:manage",
            ] {
                assert!(
                    authorize(&pool, &sessions, &cashier.session_token, permission)
                        .await
                        .is_err(),
                    "cashier must not have {permission}"
                );
            }

            for _ in 0..LOGIN_FAILURE_LIMIT {
                assert!(
                    login(&pool, &sessions, "admin", "wrong-password")
                        .await
                        .is_err()
                );
            }
            assert!(
                login(&pool, &sessions, "admin", "StrongPasswordForTesting")
                    .await
                    .is_err()
            );
            let failed_attempts = sqlx::query(
                "SELECT failed_attempts, locked_until FROM login_attempts WHERE username_key = 'admin'",
            )
            .fetch_one(&pool)
            .await
            .expect("the locked login record should be present");
            let failure_count: i64 = failed_attempts
                .try_get("failed_attempts")
                .expect("the count should be available");
            let locked_until: Option<i64> = failed_attempts
                .try_get("locked_until")
                .expect("the lock expiration should be available");
            assert_eq!(failure_count, LOGIN_FAILURE_LIMIT);
            assert!(locked_until.is_some());

            logout(&sessions, &cashier.session_token).expect("logout should revoke session");
            assert!(
                authorize(&pool, &sessions, &cashier.session_token, "sales:create")
                    .await
                    .is_err()
            );
            pool.close().await;
        });
    }
}
