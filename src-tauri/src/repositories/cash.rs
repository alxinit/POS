use sqlx::{Row, SqlitePool, sqlite::SqliteRow};

use crate::models::cash::{CashMovementRecord, CashRegister, CashSessionRecord};

const SESSION_SELECT: &str = "
    SELECT
        cash_sessions.id,
        cash_sessions.register_id,
        cash_registers.name AS register_name,
        cash_sessions.user_id,
        users.display_name AS user_name,
        cash_sessions.status,
        cash_sessions.opening_balance_cents,
        COALESCE(
            cash_sessions.expected_balance_cents,
            cash_sessions.opening_balance_cents + COALESCE(SUM(
                CASE
                    WHEN cash_movements.movement_type IN ('sale', 'cash_in')
                        THEN cash_movements.amount_cents
                    ELSE -cash_movements.amount_cents
                END
            ), 0)
        ) AS expected_balance_cents,
        cash_sessions.counted_balance_cents,
        cash_sessions.difference_cents,
        cash_sessions.opened_at,
        cash_sessions.closed_at
    FROM cash_sessions
    JOIN cash_registers ON cash_registers.id = cash_sessions.register_id
    JOIN users ON users.id = cash_sessions.user_id
    LEFT JOIN cash_movements ON cash_movements.cash_session_id = cash_sessions.id
";

pub async fn list_registers(pool: &SqlitePool) -> Result<Vec<CashRegister>, String> {
    let rows = sqlx::query(
        "SELECT id, name FROM cash_registers WHERE active = 1 ORDER BY name COLLATE NOCASE",
    )
    .fetch_all(pool)
    .await
    .map_err(|_| "No se pudieron consultar las cajas registradoras.".to_owned())?;

    rows.into_iter()
        .map(|row| {
            Ok(CashRegister {
                id: row
                    .try_get("id")
                    .map_err(|_| "No se pudo leer una caja registradora.".to_owned())?,
                name: row
                    .try_get("name")
                    .map_err(|_| "No se pudo leer una caja registradora.".to_owned())?,
            })
        })
        .collect()
}

pub async fn find_movement(
    pool: &SqlitePool,
    movement_id: &str,
) -> Result<Option<CashMovementRecord>, String> {
    let row = sqlx::query(
        "SELECT cash_movements.id, cash_movements.cash_session_id AS session_id, \
         cash_movements.movement_type, cash_movements.amount_cents, \
         expenses.category, expenses.description, cash_movements.notes, cash_movements.created_at \
         FROM cash_movements LEFT JOIN expenses ON expenses.cash_movement_id = cash_movements.id \
         WHERE cash_movements.id = ?",
    )
    .bind(movement_id)
    .fetch_optional(pool)
    .await
    .map_err(|_| "No se pudo consultar el movimiento de caja.".to_owned())?;

    row.map(row_to_movement).transpose()
}

pub async fn find_movement_by_idempotency_key(
    pool: &SqlitePool,
    key: &str,
) -> Result<Option<CashMovementRecord>, String> {
    let movement_id: Option<String> =
        sqlx::query_scalar("SELECT id FROM cash_movements WHERE idempotency_key = ?")
            .bind(key)
            .fetch_optional(pool)
            .await
            .map_err(|_| "No se pudo comprobar el movimiento de caja.".to_owned())?;
    match movement_id {
        Some(id) => find_movement(pool, &id).await,
        None => Ok(None),
    }
}

pub async fn current_session(
    pool: &SqlitePool,
    user_id: &str,
    include_all: bool,
) -> Result<Option<CashSessionRecord>, String> {
    let row = sqlx::query(&format!(
        "{SESSION_SELECT}
         WHERE (? = 1 OR cash_sessions.user_id = ?) AND cash_sessions.status = 'open'
         GROUP BY cash_sessions.id
         ORDER BY (cash_sessions.user_id = ?) DESC, cash_sessions.opened_at DESC,
                  cash_sessions.id DESC
         LIMIT 1"
    ))
    .bind(include_all)
    .bind(user_id)
    .bind(user_id)
    .fetch_optional(pool)
    .await
    .map_err(|_| "No se pudo consultar el turno de caja actual.".to_owned())?;

    row.map(row_to_session).transpose()
}

pub async fn find_session_by_idempotency_key(
    pool: &SqlitePool,
    key: &str,
) -> Result<Option<CashSessionRecord>, String> {
    let row = sqlx::query(&format!(
        "{SESSION_SELECT}
         WHERE cash_sessions.idempotency_key = ?
         GROUP BY cash_sessions.id"
    ))
    .bind(key)
    .fetch_optional(pool)
    .await
    .map_err(|_| "No se pudo comprobar la operación de apertura.".to_owned())?;

    row.map(row_to_session).transpose()
}

pub async fn find_session(
    pool: &SqlitePool,
    session_id: &str,
) -> Result<Option<CashSessionRecord>, String> {
    let row = sqlx::query(&format!(
        "{SESSION_SELECT}
         WHERE cash_sessions.id = ?
         GROUP BY cash_sessions.id"
    ))
    .bind(session_id)
    .fetch_optional(pool)
    .await
    .map_err(|_| "No se pudo consultar el turno de caja.".to_owned())?;

    row.map(row_to_session).transpose()
}

pub async fn list_sessions(
    pool: &SqlitePool,
    user_id: &str,
    include_all: bool,
) -> Result<Vec<CashSessionRecord>, String> {
    let rows = sqlx::query(&format!(
        "{SESSION_SELECT}
         WHERE (? = 1 OR cash_sessions.user_id = ?)
         GROUP BY cash_sessions.id
         ORDER BY cash_sessions.opened_at DESC
         LIMIT 200"
    ))
    .bind(include_all)
    .bind(user_id)
    .fetch_all(pool)
    .await
    .map_err(|_| "No se pudo consultar el historial de caja.".to_owned())?;

    rows.into_iter().map(row_to_session).collect()
}

pub async fn list_movements(
    pool: &SqlitePool,
    session_id: &str,
) -> Result<Vec<CashMovementRecord>, String> {
    let rows = sqlx::query(
        "SELECT cash_movements.id, cash_movements.cash_session_id AS session_id, \
         cash_movements.movement_type, cash_movements.amount_cents, \
         expenses.category, expenses.description, cash_movements.notes, cash_movements.created_at \
         FROM cash_movements LEFT JOIN expenses ON expenses.cash_movement_id = cash_movements.id \
         WHERE cash_movements.cash_session_id = ? \
         ORDER BY cash_movements.created_at DESC, cash_movements.id DESC LIMIT 500",
    )
    .bind(session_id)
    .fetch_all(pool)
    .await
    .map_err(|_| "No se pudieron consultar los movimientos de caja.".to_owned())?;

    rows.into_iter().map(row_to_movement).collect()
}

fn row_to_movement(row: SqliteRow) -> Result<CashMovementRecord, String> {
    Ok(CashMovementRecord {
        id: row
            .try_get("id")
            .map_err(|_| "No se pudo leer un movimiento de caja.".to_owned())?,
        session_id: row
            .try_get("session_id")
            .map_err(|_| "No se pudo leer un movimiento de caja.".to_owned())?,
        movement_type: row
            .try_get("movement_type")
            .map_err(|_| "No se pudo leer un movimiento de caja.".to_owned())?,
        amount_cents: row
            .try_get("amount_cents")
            .map_err(|_| "No se pudo leer un movimiento de caja.".to_owned())?,
        category: row
            .try_get("category")
            .map_err(|_| "No se pudo leer un movimiento de caja.".to_owned())?,
        description: row
            .try_get("description")
            .map_err(|_| "No se pudo leer un movimiento de caja.".to_owned())?,
        notes: row
            .try_get("notes")
            .map_err(|_| "No se pudo leer un movimiento de caja.".to_owned())?,
        created_at: row
            .try_get("created_at")
            .map_err(|_| "No se pudo leer un movimiento de caja.".to_owned())?,
    })
}

fn row_to_session(row: SqliteRow) -> Result<CashSessionRecord, String> {
    Ok(CashSessionRecord {
        id: row
            .try_get("id")
            .map_err(|_| "No se pudo leer un turno de caja.".to_owned())?,
        register_id: row
            .try_get("register_id")
            .map_err(|_| "No se pudo leer un turno de caja.".to_owned())?,
        register_name: row
            .try_get("register_name")
            .map_err(|_| "No se pudo leer un turno de caja.".to_owned())?,
        user_id: row
            .try_get("user_id")
            .map_err(|_| "No se pudo leer un turno de caja.".to_owned())?,
        user_name: row
            .try_get("user_name")
            .map_err(|_| "No se pudo leer un turno de caja.".to_owned())?,
        status: row
            .try_get("status")
            .map_err(|_| "No se pudo leer un turno de caja.".to_owned())?,
        opening_balance_cents: row
            .try_get("opening_balance_cents")
            .map_err(|_| "No se pudo leer un turno de caja.".to_owned())?,
        expected_balance_cents: row
            .try_get("expected_balance_cents")
            .map_err(|_| "No se pudo leer un turno de caja.".to_owned())?,
        counted_balance_cents: row
            .try_get("counted_balance_cents")
            .map_err(|_| "No se pudo leer un turno de caja.".to_owned())?,
        difference_cents: row
            .try_get("difference_cents")
            .map_err(|_| "No se pudo leer un turno de caja.".to_owned())?,
        opened_at: row
            .try_get("opened_at")
            .map_err(|_| "No se pudo leer un turno de caja.".to_owned())?,
        closed_at: row
            .try_get("closed_at")
            .map_err(|_| "No se pudo leer un turno de caja.".to_owned())?,
    })
}
