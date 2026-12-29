use sqlx::{SqliteConnection, SqlitePool};
use uuid::Uuid;

use crate::{
    models::{
        auth::{AuthSessionStore, AuthenticatedUser},
        suppliers::{SupplierRecord, SupplierRequest},
    },
    repositories::suppliers as supplier_repository,
    services::auth::authorize,
};

pub async fn list_suppliers(
    pool: &SqlitePool,
    sessions: &AuthSessionStore,
    session_token: &str,
    search: &str,
    include_inactive: bool,
) -> Result<Vec<SupplierRecord>, String> {
    authorize(pool, sessions, session_token, "suppliers:manage").await?;
    supplier_repository::list_suppliers(pool, search, include_inactive).await
}

pub async fn create_supplier(
    pool: &SqlitePool,
    sessions: &AuthSessionStore,
    session_token: &str,
    request: SupplierRequest,
) -> Result<SupplierRecord, String> {
    let user = authorize(pool, sessions, session_token, "suppliers:manage").await?;
    let request = validate_request(request)?;
    let supplier_id = Uuid::new_v4().to_string();
    let mut transaction = pool
        .begin()
        .await
        .map_err(|_| "No se pudo iniciar el registro del proveedor.".to_owned())?;
    sqlx::query(
        "INSERT INTO suppliers (id, name, email, phone, tax_id, address, notes) \
         VALUES (?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&supplier_id)
    .bind(&request.name)
    .bind(&request.email)
    .bind(&request.phone)
    .bind(&request.tax_id)
    .bind(&request.address)
    .bind(&request.notes)
    .execute(&mut *transaction)
    .await
    .map_err(|_| "No se pudo guardar el proveedor.".to_owned())?;
    record_audit(&mut transaction, &user, "supplier.created", &supplier_id).await?;
    transaction
        .commit()
        .await
        .map_err(|_| "No se pudo confirmar el registro del proveedor.".to_owned())?;
    supplier_repository::find_supplier(pool, &supplier_id)
        .await?
        .ok_or_else(|| "El proveedor se guardó, pero no se pudo volver a consultar.".to_owned())
}

pub async fn update_supplier(
    pool: &SqlitePool,
    sessions: &AuthSessionStore,
    session_token: &str,
    supplier_id: &str,
    request: SupplierRequest,
) -> Result<SupplierRecord, String> {
    let user = authorize(pool, sessions, session_token, "suppliers:manage").await?;
    if supplier_id.trim().is_empty() {
        return Err("El identificador del proveedor no es válido.".to_owned());
    }
    let request = validate_request(request)?;
    let mut transaction = pool
        .begin()
        .await
        .map_err(|_| "No se pudo iniciar la actualización del proveedor.".to_owned())?;
    let result = sqlx::query(
        "UPDATE suppliers SET name = ?, email = ?, phone = ?, tax_id = ?, address = ?, notes = ? \
         WHERE id = ? AND active = 1",
    )
    .bind(&request.name)
    .bind(&request.email)
    .bind(&request.phone)
    .bind(&request.tax_id)
    .bind(&request.address)
    .bind(&request.notes)
    .bind(supplier_id)
    .execute(&mut *transaction)
    .await
    .map_err(|_| "No se pudieron guardar los cambios del proveedor.".to_owned())?;
    if result.rows_affected() != 1 {
        return Err("El proveedor no existe o está inactivo.".to_owned());
    }
    record_audit(&mut transaction, &user, "supplier.updated", supplier_id).await?;
    transaction
        .commit()
        .await
        .map_err(|_| "No se pudieron confirmar los cambios del proveedor.".to_owned())?;
    supplier_repository::find_supplier(pool, supplier_id)
        .await?
        .ok_or_else(|| "El proveedor se actualizó, pero no se pudo volver a consultar.".to_owned())
}

pub async fn deactivate_supplier(
    pool: &SqlitePool,
    sessions: &AuthSessionStore,
    session_token: &str,
    supplier_id: &str,
) -> Result<(), String> {
    let user = authorize(pool, sessions, session_token, "suppliers:manage").await?;
    if supplier_id.trim().is_empty() {
        return Err("El identificador del proveedor no es válido.".to_owned());
    }
    let mut transaction = pool
        .begin()
        .await
        .map_err(|_| "No se pudo iniciar la desactivación del proveedor.".to_owned())?;
    let result = sqlx::query("UPDATE suppliers SET active = 0 WHERE id = ? AND active = 1")
        .bind(supplier_id)
        .execute(&mut *transaction)
        .await
        .map_err(|_| "No se pudo desactivar el proveedor.".to_owned())?;
    if result.rows_affected() != 1 {
        return Err("El proveedor no existe o ya está inactivo.".to_owned());
    }
    record_audit(&mut transaction, &user, "supplier.deactivated", supplier_id).await?;
    transaction
        .commit()
        .await
        .map_err(|_| "No se pudo confirmar la desactivación del proveedor.".to_owned())
}

fn validate_request(mut request: SupplierRequest) -> Result<SupplierRequest, String> {
    request.name = request.name.trim().to_owned();
    if request.name.is_empty() || request.name.chars().count() > 160 {
        return Err("El nombre debe tener entre 1 y 160 caracteres.".to_owned());
    }
    request.email = clean_optional(request.email);
    if request.email.as_deref().is_some_and(|email| {
        email.len() > 254
            || email.chars().any(char::is_whitespace)
            || !email
                .split_once('@')
                .is_some_and(|(local, domain)| !local.is_empty() && domain.contains('.'))
    }) {
        return Err("El correo electrónico no tiene un formato válido.".to_owned());
    }
    request.phone = clean_optional(request.phone);
    if request
        .phone
        .as_deref()
        .is_some_and(|phone| phone.chars().count() > 40)
    {
        return Err("El teléfono excede el máximo de 40 caracteres.".to_owned());
    }
    request.tax_id = clean_optional(request.tax_id);
    if request
        .tax_id
        .as_deref()
        .is_some_and(|tax_id| tax_id.chars().count() > 32)
    {
        return Err("La identificación fiscal excede el máximo de 32 caracteres.".to_owned());
    }
    request.address = clean_optional(request.address);
    if request
        .address
        .as_deref()
        .is_some_and(|address| address.chars().count() > 300)
    {
        return Err("El domicilio excede el máximo de 300 caracteres.".to_owned());
    }
    request.notes = clean_optional(request.notes);
    if request
        .notes
        .as_deref()
        .is_some_and(|notes| notes.chars().count() > 2000)
    {
        return Err("Las notas exceden el máximo de 2000 caracteres.".to_owned());
    }
    Ok(request)
}

fn clean_optional(value: Option<String>) -> Option<String> {
    value.and_then(|text| {
        let text = text.trim().to_owned();
        (!text.is_empty()).then_some(text)
    })
}

async fn record_audit(
    connection: &mut SqliteConnection,
    user: &AuthenticatedUser,
    action: &str,
    supplier_id: &str,
) -> Result<(), String> {
    sqlx::query(
        "INSERT INTO audit_log (id, user_id, action, entity_type, entity_id) VALUES (?, ?, ?, 'supplier', ?)",
    )
    .bind(Uuid::new_v4().to_string())
    .bind(&user.id)
    .bind(action)
    .bind(supplier_id)
    .execute(connection)
    .await
    .map_err(|_| "No se pudo registrar la auditoría del proveedor.".to_owned())?;
    Ok(())
}
