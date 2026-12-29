use sqlx::{SqliteConnection, SqlitePool};
use uuid::Uuid;

use crate::{
    models::{
        auth::{AuthSessionStore, AuthenticatedUser},
        cash::{
            CashMovementRecord, CashRegister, CashSessionDetails, CashSessionRecord,
            CreateCashMovementRequest, OpenCashSessionRequest,
        },
    },
    repositories::cash as cash_repository,
    services::auth::authorize,
};

pub async fn list_registers(
    pool: &SqlitePool,
    sessions: &AuthSessionStore,
    session_token: &str,
) -> Result<Vec<CashRegister>, String> {
    authorize_cash(pool, sessions, session_token).await?;
    cash_repository::list_registers(pool).await
}

pub async fn current_session(
    pool: &SqlitePool,
    sessions: &AuthSessionStore,
    session_token: &str,
) -> Result<Option<CashSessionDetails>, String> {
    let user = authorize_cash(pool, sessions, session_token).await?;
    let Some(session) =
        cash_repository::current_session(pool, &user.id, user.role == "admin").await?
    else {
        return Ok(None);
    };
    let movements = cash_repository::list_movements(pool, &session.id).await?;
    Ok(Some(CashSessionDetails { session, movements }))
}

pub async fn list_sessions(
    pool: &SqlitePool,
    sessions: &AuthSessionStore,
    session_token: &str,
) -> Result<Vec<CashSessionRecord>, String> {
    let user = authorize_cash(pool, sessions, session_token).await?;
    cash_repository::list_sessions(pool, &user.id, user.role == "admin").await
}

pub async fn open_session(
    pool: &SqlitePool,
    sessions: &AuthSessionStore,
    session_token: &str,
    request: OpenCashSessionRequest,
) -> Result<CashSessionRecord, String> {
    let user = authorize_cash(pool, sessions, session_token).await?;
    validate_idempotency_key(&request.idempotency_key)?;
    if request.register_id.trim().is_empty() || request.opening_balance_cents < 0 {
        return Err("La caja o el fondo inicial no son válidos.".to_owned());
    }

    if let Some(existing) =
        cash_repository::find_session_by_idempotency_key(pool, &request.idempotency_key).await?
    {
        if existing.user_id == user.id
            && existing.register_id == request.register_id
            && existing.opening_balance_cents == request.opening_balance_cents
        {
            return Ok(existing);
        }
        return Err("La clave de operación ya se usó con otros datos.".to_owned());
    }

    let mut transaction = pool
        .begin()
        .await
        .map_err(|_| "No se pudo iniciar la apertura de caja.".to_owned())?;
    let active_register: Option<String> =
        sqlx::query_scalar("SELECT id FROM cash_registers WHERE id = ? AND active = 1")
            .bind(&request.register_id)
            .fetch_optional(&mut *transaction)
            .await
            .map_err(|_| "No se pudo comprobar la caja seleccionada.".to_owned())?;
    if active_register.is_none() {
        return Err("La caja seleccionada no está disponible.".to_owned());
    }

    let session_id = Uuid::new_v4().to_string();
    sqlx::query(
        "INSERT INTO cash_sessions \
         (id, register_id, user_id, opening_balance_cents, idempotency_key) \
         VALUES (?, ?, ?, ?, ?)",
    )
    .bind(&session_id)
    .bind(&request.register_id)
    .bind(&user.id)
    .bind(request.opening_balance_cents)
    .bind(&request.idempotency_key)
    .execute(&mut *transaction)
    .await
    .map_err(|_| {
        "La caja ya tiene un turno abierto o no se pudo guardar la apertura.".to_owned()
    })?;
    record_audit(
        &mut transaction,
        &user,
        "cash.session.opened",
        "cash_session",
        &session_id,
    )
    .await?;
    transaction
        .commit()
        .await
        .map_err(|_| "No se pudo confirmar la apertura de caja.".to_owned())?;

    cash_repository::find_session(pool, &session_id)
        .await?
        .ok_or_else(|| "La caja se abrió, pero no se pudo volver a consultar.".to_owned())
}

pub async fn close_session(
    pool: &SqlitePool,
    sessions: &AuthSessionStore,
    session_token: &str,
    session_id: &str,
    counted_balance_cents: i64,
) -> Result<CashSessionRecord, String> {
    let user = authorize_cash(pool, sessions, session_token).await?;
    if session_id.trim().is_empty() || counted_balance_cents < 0 {
        return Err("El turno o el efectivo contado no son válidos.".to_owned());
    }

    let current = cash_repository::find_session(pool, session_id)
        .await?
        .ok_or_else(|| "El turno de caja no existe.".to_owned())?;
    if current.status == "closed" {
        if (current.user_id == user.id || user.role == "admin")
            && current.counted_balance_cents == Some(counted_balance_cents)
        {
            return Ok(current);
        }
        return Err("El turno ya está cerrado.".to_owned());
    }
    if current.user_id != user.id && user.role != "admin" {
        return Err("No puedes cerrar el turno de otra persona.".to_owned());
    }

    let mut transaction = pool
        .begin()
        .await
        .map_err(|_| "No se pudo iniciar el cierre de caja.".to_owned())?;
    let expected_balance_cents: i64 = sqlx::query_scalar(
        "SELECT cash_sessions.opening_balance_cents + COALESCE(SUM( \
             CASE WHEN cash_movements.movement_type IN ('sale', 'cash_in') \
                  THEN cash_movements.amount_cents ELSE -cash_movements.amount_cents END \
         ), 0) \
         FROM cash_sessions LEFT JOIN cash_movements \
             ON cash_movements.cash_session_id = cash_sessions.id \
         WHERE cash_sessions.id = ? AND cash_sessions.status = 'open' \
         GROUP BY cash_sessions.id",
    )
    .bind(session_id)
    .fetch_optional(&mut *transaction)
    .await
    .map_err(|_| "No se pudo calcular el saldo esperado.".to_owned())?
    .ok_or_else(|| "El turno ya fue cerrado o no existe.".to_owned())?;
    let difference_cents = counted_balance_cents
        .checked_sub(expected_balance_cents)
        .ok_or_else(|| "La diferencia de caja excede el rango permitido.".to_owned())?;

    let result = sqlx::query(
        "UPDATE cash_sessions SET status = 'closed', expected_balance_cents = ?, \
         counted_balance_cents = ?, difference_cents = ?, closed_at = CURRENT_TIMESTAMP \
         WHERE id = ? AND status = 'open' AND (user_id = ? OR ? = 1)",
    )
    .bind(expected_balance_cents)
    .bind(counted_balance_cents)
    .bind(difference_cents)
    .bind(session_id)
    .bind(&user.id)
    .bind(user.role == "admin")
    .execute(&mut *transaction)
    .await
    .map_err(|_| "No se pudo cerrar el turno de caja.".to_owned())?;
    if result.rows_affected() != 1 {
        return Err("El turno ya fue cerrado o no tienes permiso.".to_owned());
    }
    record_audit(
        &mut transaction,
        &user,
        "cash.session.closed",
        "cash_session",
        session_id,
    )
    .await?;
    transaction
        .commit()
        .await
        .map_err(|_| "No se pudo confirmar el cierre de caja.".to_owned())?;

    cash_repository::find_session(pool, session_id)
        .await?
        .ok_or_else(|| "La caja se cerró, pero no se pudo volver a consultar.".to_owned())
}

pub async fn create_movement(
    pool: &SqlitePool,
    sessions: &AuthSessionStore,
    session_token: &str,
    request: CreateCashMovementRequest,
) -> Result<CashMovementRecord, String> {
    let user = authorize_cash(pool, sessions, session_token).await?;
    validate_idempotency_key(&request.idempotency_key)?;
    validate_movement(&request)?;

    if let Some(existing) =
        cash_repository::find_movement_by_idempotency_key(pool, &request.idempotency_key).await?
    {
        if existing.session_id == request.session_id
            && existing.movement_type == request.movement_type
            && existing.amount_cents == request.amount_cents
            && existing.category.as_deref() == cleaned(&request.category).as_deref()
            && existing.description.as_deref() == cleaned(&request.description).as_deref()
            && existing.notes.as_deref() == cleaned(&request.notes).as_deref()
        {
            return Ok(existing);
        }
        return Err("La clave de operación ya se usó con otros datos.".to_owned());
    }

    let mut transaction = pool
        .begin()
        .await
        .map_err(|_| "No se pudo iniciar el movimiento de caja.".to_owned())?;
    let session_owner: Option<String> =
        sqlx::query_scalar("SELECT user_id FROM cash_sessions WHERE id = ? AND status = 'open'")
            .bind(&request.session_id)
            .fetch_optional(&mut *transaction)
            .await
            .map_err(|_| "No se pudo comprobar el turno de caja.".to_owned())?;
    let Some(session_owner) = session_owner else {
        return Err("El turno no está abierto.".to_owned());
    };
    if session_owner != user.id && user.role != "admin" {
        return Err("No puedes registrar movimientos en el turno de otra persona.".to_owned());
    }

    if matches!(request.movement_type.as_str(), "cash_out" | "expense") {
        let expected_balance_cents: i64 = sqlx::query_scalar(
            "SELECT cash_sessions.opening_balance_cents + COALESCE(SUM( \
                 CASE WHEN cash_movements.movement_type IN ('sale', 'cash_in') \
                      THEN cash_movements.amount_cents ELSE -cash_movements.amount_cents END \
             ), 0) \
             FROM cash_sessions LEFT JOIN cash_movements \
                 ON cash_movements.cash_session_id = cash_sessions.id \
             WHERE cash_sessions.id = ? AND cash_sessions.status = 'open' \
             GROUP BY cash_sessions.id",
        )
        .bind(&request.session_id)
        .fetch_one(&mut *transaction)
        .await
        .map_err(|_| "No se pudo calcular el saldo disponible.".to_owned())?;
        if expected_balance_cents < request.amount_cents {
            return Err("El movimiento excede el efectivo disponible en caja.".to_owned());
        }
    }

    let movement_id = Uuid::new_v4().to_string();
    sqlx::query(
        "INSERT INTO cash_movements \
         (id, cash_session_id, user_id, movement_type, amount_cents, notes, idempotency_key) \
         VALUES (?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&movement_id)
    .bind(&request.session_id)
    .bind(&user.id)
    .bind(&request.movement_type)
    .bind(request.amount_cents)
    .bind(cleaned(&request.notes))
    .bind(&request.idempotency_key)
    .execute(&mut *transaction)
    .await
    .map_err(|_| {
        "No se pudo guardar el movimiento; verifica si la operación ya fue registrada.".to_owned()
    })?;

    if request.movement_type == "expense" {
        sqlx::query(
            "INSERT INTO expenses \
             (id, cash_session_id, user_id, cash_movement_id, category, description, amount_cents) \
             VALUES (?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(Uuid::new_v4().to_string())
        .bind(&request.session_id)
        .bind(&user.id)
        .bind(&movement_id)
        .bind(cleaned(&request.category))
        .bind(cleaned(&request.description))
        .bind(request.amount_cents)
        .execute(&mut *transaction)
        .await
        .map_err(|_| "No se pudo relacionar el gasto con el movimiento de caja.".to_owned())?;
    }

    record_audit(
        &mut transaction,
        &user,
        match request.movement_type.as_str() {
            "cash_in" => "cash.movement.in",
            "cash_out" => "cash.movement.out",
            _ => "cash.expense.created",
        },
        "cash_movement",
        &movement_id,
    )
    .await?;
    transaction
        .commit()
        .await
        .map_err(|_| "No se pudo confirmar el movimiento de caja.".to_owned())?;

    cash_repository::find_movement(pool, &movement_id)
        .await?
        .ok_or_else(|| "El movimiento se guardó, pero no se pudo volver a consultar.".to_owned())
}

async fn authorize_cash(
    pool: &SqlitePool,
    sessions: &AuthSessionStore,
    session_token: &str,
) -> Result<AuthenticatedUser, String> {
    authorize(pool, sessions, session_token, "cash:operate-own").await
}

async fn record_audit(
    connection: &mut SqliteConnection,
    user: &AuthenticatedUser,
    action: &str,
    entity_type: &str,
    entity_id: &str,
) -> Result<(), String> {
    sqlx::query(
        "INSERT INTO audit_log (id, user_id, action, entity_type, entity_id) VALUES (?, ?, ?, ?, ?)",
    )
    .bind(Uuid::new_v4().to_string())
    .bind(&user.id)
    .bind(action)
    .bind(entity_type)
    .bind(entity_id)
    .execute(connection)
    .await
    .map_err(|_| "No se pudo registrar la auditoría de caja.".to_owned())?;
    Ok(())
}

fn validate_movement(request: &CreateCashMovementRequest) -> Result<(), String> {
    if request.session_id.trim().is_empty() || request.amount_cents <= 0 {
        return Err("El turno y el monto del movimiento son obligatorios.".to_owned());
    }
    if !matches!(
        request.movement_type.as_str(),
        "cash_in" | "cash_out" | "expense"
    ) {
        return Err("El tipo de movimiento no es válido.".to_owned());
    }
    if request
        .notes
        .as_deref()
        .is_some_and(|notes| notes.chars().count() > 500)
    {
        return Err("Las notas no pueden exceder 500 caracteres.".to_owned());
    }
    if request.movement_type == "expense" {
        if cleaned(&request.category)
            .as_deref()
            .is_none_or(str::is_empty)
            || cleaned(&request.description)
                .as_deref()
                .is_none_or(str::is_empty)
        {
            return Err("La categoría y descripción del gasto son obligatorias.".to_owned());
        }
        if request
            .category
            .as_deref()
            .is_some_and(|category| category.chars().count() > 100)
            || request
                .description
                .as_deref()
                .is_some_and(|description| description.chars().count() > 240)
        {
            return Err("La categoría o descripción del gasto son demasiado largas.".to_owned());
        }
    }
    Ok(())
}

fn validate_idempotency_key(key: &str) -> Result<(), String> {
    if !(16..=64).contains(&key.len())
        || !key
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-')
    {
        return Err("La clave de operación no es válida.".to_owned());
    }
    Ok(())
}

fn cleaned(value: &Option<String>) -> Option<String> {
    value
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_owned)
}
