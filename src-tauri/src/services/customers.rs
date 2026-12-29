use sqlx::SqliteConnection;
use uuid::Uuid;

use crate::{
    models::{
        auth::{AuthSessionStore, AuthenticatedUser},
        customers::{CustomerOption, CustomerRecord, CustomerRequest},
        sales::SaleRecord,
    },
    repositories::customers as customer_repository,
    services::auth::authorize,
};

pub async fn list_customers(
    pool: &sqlx::SqlitePool,
    sessions: &AuthSessionStore,
    session_token: &str,
    search: &str,
    include_inactive: bool,
) -> Result<Vec<CustomerRecord>, String> {
    authorize(pool, sessions, session_token, "customers:manage").await?;
    customer_repository::list_customers(pool, search, include_inactive).await
}

pub async fn search_pos_customers(
    pool: &sqlx::SqlitePool,
    sessions: &AuthSessionStore,
    session_token: &str,
    search: &str,
) -> Result<Vec<CustomerOption>, String> {
    authorize(pool, sessions, session_token, "customers:read").await?;
    let search = search.trim();
    if search.chars().count() < 2 || search.chars().count() > 120 {
        return Err("La búsqueda de cliente debe tener entre 2 y 120 caracteres.".to_owned());
    }
    customer_repository::search_pos_customers(pool, search).await
}

pub async fn create_customer(
    pool: &sqlx::SqlitePool,
    sessions: &AuthSessionStore,
    session_token: &str,
    request: CustomerRequest,
) -> Result<CustomerRecord, String> {
    let user = authorize(pool, sessions, session_token, "customers:manage").await?;
    let request = validate_request(request)?;
    let customer_id = Uuid::new_v4().to_string();
    let mut transaction = pool
        .begin()
        .await
        .map_err(|_| "No se pudo iniciar el registro del cliente.".to_owned())?;
    sqlx::query(
        "INSERT INTO customers (id, name, email, phone, address, tax_id, notes) VALUES (?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&customer_id)
    .bind(&request.name)
    .bind(&request.email)
    .bind(&request.phone)
    .bind(&request.address)
    .bind(&request.tax_id)
    .bind(&request.notes)
    .execute(&mut *transaction)
    .await
    .map_err(|_| "No se pudo guardar el cliente.".to_owned())?;
    record_audit(&mut transaction, &user, "customer.created", &customer_id).await?;
    transaction
        .commit()
        .await
        .map_err(|_| "No se pudo confirmar el registro del cliente.".to_owned())?;
    customer_repository::find_customer(pool, &customer_id)
        .await?
        .ok_or_else(|| "El cliente se guardó, pero no se pudo volver a consultar.".to_owned())
}

pub async fn update_customer(
    pool: &sqlx::SqlitePool,
    sessions: &AuthSessionStore,
    session_token: &str,
    customer_id: &str,
    request: CustomerRequest,
) -> Result<CustomerRecord, String> {
    let user = authorize(pool, sessions, session_token, "customers:manage").await?;
    if customer_id.trim().is_empty() {
        return Err("El identificador del cliente no es válido.".to_owned());
    }
    let request = validate_request(request)?;
    let mut transaction = pool
        .begin()
        .await
        .map_err(|_| "No se pudo iniciar la actualización del cliente.".to_owned())?;
    let result = sqlx::query(
        "UPDATE customers SET name = ?, email = ?, phone = ?, address = ?, tax_id = ?, notes = ? \
         WHERE id = ? AND active = 1",
    )
    .bind(&request.name)
    .bind(&request.email)
    .bind(&request.phone)
    .bind(&request.address)
    .bind(&request.tax_id)
    .bind(&request.notes)
    .bind(customer_id)
    .execute(&mut *transaction)
    .await
    .map_err(|_| "No se pudieron guardar los cambios del cliente.".to_owned())?;
    if result.rows_affected() != 1 {
        return Err("El cliente no existe o está inactivo.".to_owned());
    }
    record_audit(&mut transaction, &user, "customer.updated", customer_id).await?;
    transaction
        .commit()
        .await
        .map_err(|_| "No se pudieron confirmar los cambios del cliente.".to_owned())?;
    customer_repository::find_customer(pool, customer_id)
        .await?
        .ok_or_else(|| "El cliente se actualizó, pero no se pudo volver a consultar.".to_owned())
}

pub async fn deactivate_customer(
    pool: &sqlx::SqlitePool,
    sessions: &AuthSessionStore,
    session_token: &str,
    customer_id: &str,
) -> Result<(), String> {
    let user = authorize(pool, sessions, session_token, "customers:manage").await?;
    if customer_id.trim().is_empty() {
        return Err("El identificador del cliente no es válido.".to_owned());
    }
    let mut transaction = pool
        .begin()
        .await
        .map_err(|_| "No se pudo iniciar la desactivación del cliente.".to_owned())?;
    let result = sqlx::query("UPDATE customers SET active = 0 WHERE id = ? AND active = 1")
        .bind(customer_id)
        .execute(&mut *transaction)
        .await
        .map_err(|_| "No se pudo desactivar el cliente.".to_owned())?;
    if result.rows_affected() != 1 {
        return Err("El cliente no existe o ya está inactivo.".to_owned());
    }
    record_audit(&mut transaction, &user, "customer.deactivated", customer_id).await?;
    transaction
        .commit()
        .await
        .map_err(|_| "No se pudo confirmar la desactivación del cliente.".to_owned())
}

pub async fn list_customer_sales(
    pool: &sqlx::SqlitePool,
    sessions: &AuthSessionStore,
    session_token: &str,
    customer_id: &str,
) -> Result<Vec<SaleRecord>, String> {
    authorize(pool, sessions, session_token, "customers:manage").await?;
    if customer_id.trim().is_empty() {
        return Err("El identificador del cliente no es válido.".to_owned());
    }
    let exists: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM customers WHERE id = ?)")
        .bind(customer_id)
        .fetch_one(pool)
        .await
        .map_err(|_| "No se pudo comprobar el cliente.".to_owned())?;
    if !exists {
        return Err("El cliente no existe.".to_owned());
    }
    customer_repository::list_customer_sales(pool, customer_id).await
}

fn validate_request(mut request: CustomerRequest) -> Result<CustomerRequest, String> {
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
    request.address = clean_optional(request.address);
    if request
        .address
        .as_deref()
        .is_some_and(|address| address.chars().count() > 300)
    {
        return Err("El domicilio excede el máximo de 300 caracteres.".to_owned());
    }
    request.tax_id = clean_optional(request.tax_id);
    if request
        .tax_id
        .as_deref()
        .is_some_and(|tax_id| tax_id.chars().count() > 32)
    {
        return Err("La identificación fiscal excede el máximo de 32 caracteres.".to_owned());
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
    customer_id: &str,
) -> Result<(), String> {
    sqlx::query(
        "INSERT INTO audit_log (id, user_id, action, entity_type, entity_id) VALUES (?, ?, ?, 'customer', ?)",
    )
    .bind(Uuid::new_v4().to_string())
    .bind(&user.id)
    .bind(action)
    .bind(customer_id)
    .execute(connection)
    .await
    .map_err(|_| "No se pudo registrar la auditoría del cliente.".to_owned())?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn customer_validation_trims_optional_fields_and_rejects_invalid_email() {
        let customer = validate_request(CustomerRequest {
            name: "  Cliente  ".to_owned(),
            email: Some("  cliente@example.com ".to_owned()),
            phone: Some("  ".to_owned()),
            address: Some("  Centro ".to_owned()),
            tax_id: None,
            notes: Some("  frecuente ".to_owned()),
        })
        .unwrap();
        assert_eq!(customer.name, "Cliente");
        assert_eq!(customer.email.as_deref(), Some("cliente@example.com"));
        assert_eq!(customer.phone, None);
        assert_eq!(customer.address.as_deref(), Some("Centro"));
        assert_eq!(customer.notes.as_deref(), Some("frecuente"));
        assert!(
            validate_request(CustomerRequest {
                name: "Cliente".to_owned(),
                email: Some("not-an-email".to_owned()),
                phone: None,
                address: None,
                tax_id: None,
                notes: None,
            })
            .is_err()
        );
    }
}
