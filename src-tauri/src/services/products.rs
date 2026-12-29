use sqlx::{SqliteConnection, SqlitePool};
use uuid::Uuid;

use crate::{
    models::{
        auth::{AuthSessionStore, AuthenticatedUser},
        products::{
            CreateProductRequest, NamedEntityRequest, ProductDraft, ProductOption, ProductRecord,
            ProductSettings, UpdateProductRequest,
        },
    },
    repositories::products as product_repository,
    services::auth::authorize,
};

pub async fn list_products(
    pool: &SqlitePool,
    sessions: &AuthSessionStore,
    session_token: &str,
    search: &str,
    include_inactive: bool,
) -> Result<Vec<ProductRecord>, String> {
    let user = authorize(pool, sessions, session_token, "products:read").await?;
    let products =
        product_repository::list_products(pool, search, include_inactive && user.role == "admin")
            .await?;
    if user.role == "cashier" {
        return Ok(products
            .into_iter()
            .map(|mut product| {
                product.cost_cents = None;
                product
            })
            .collect());
    }
    Ok(products)
}

pub async fn list_categories(
    pool: &SqlitePool,
    sessions: &AuthSessionStore,
    session_token: &str,
) -> Result<Vec<ProductOption>, String> {
    authorize(pool, sessions, session_token, "products:read").await?;
    product_repository::list_categories(pool).await
}

pub async fn list_brands(
    pool: &SqlitePool,
    sessions: &AuthSessionStore,
    session_token: &str,
) -> Result<Vec<ProductOption>, String> {
    authorize(pool, sessions, session_token, "products:read").await?;
    product_repository::list_brands(pool).await
}

pub async fn settings(
    pool: &SqlitePool,
    sessions: &AuthSessionStore,
    session_token: &str,
) -> Result<ProductSettings, String> {
    authorize(pool, sessions, session_token, "products:read").await?;
    product_repository::product_settings(pool).await
}

pub async fn create_product(
    pool: &SqlitePool,
    sessions: &AuthSessionStore,
    session_token: &str,
    request: CreateProductRequest,
) -> Result<ProductRecord, String> {
    let user = authorize(pool, sessions, session_token, "products:manage").await?;
    validate_draft(&request.product)?;
    validate_quantity(request.initial_quantity, "La existencia inicial")?;

    let mut transaction = pool
        .begin()
        .await
        .map_err(|_| "No se pudo iniciar el registro del producto.".to_owned())?;
    ensure_unique_product(
        &mut transaction,
        &request.product.sku,
        request.product.barcode.as_deref(),
        None,
    )
    .await?;

    let tax_rate_basis_points =
        find_tax_rate(&mut transaction, &request.product.tax_rate_id).await?;
    let inventory_enabled: bool =
        sqlx::query_scalar("SELECT tracking_enabled FROM inventory_settings WHERE id = 'default'")
            .fetch_optional(&mut *transaction)
            .await
            .map_err(|_| "No se pudo consultar la configuración de inventario.".to_owned())?
            .ok_or_else(|| "Falta completar la configuración inicial.".to_owned())?;

    let product_id = Uuid::new_v4().to_string();
    insert_product(
        &mut transaction,
        &product_id,
        &request.product,
        tax_rate_basis_points,
    )
    .await?;

    let quantity = if inventory_enabled {
        request.initial_quantity
    } else {
        0.0
    };
    let minimum_quantity = if inventory_enabled {
        request.product.minimum_quantity
    } else {
        0.0
    };
    sqlx::query("INSERT INTO inventory (product_id, quantity, minimum_quantity) VALUES (?, ?, ?)")
        .bind(&product_id)
        .bind(quantity)
        .bind(minimum_quantity)
        .execute(&mut *transaction)
        .await
        .map_err(|_| "No se pudo inicializar el inventario del producto.".to_owned())?;

    if quantity > 0.0 {
        sqlx::query(
            "INSERT INTO inventory_movements \
             (id, product_id, user_id, movement_type, quantity, unit_cost_cents, reference_type, reference_id, notes) \
             VALUES (?, ?, ?, 'opening', ?, ?, 'product', ?, 'Existencia inicial')",
        )
        .bind(Uuid::new_v4().to_string())
        .bind(&product_id)
        .bind(&user.id)
        .bind(quantity)
        .bind(request.product.cost_cents)
        .bind(&product_id)
        .execute(&mut *transaction)
        .await
        .map_err(|_| "No se pudo registrar el movimiento de existencia inicial.".to_owned())?;
    }

    record_audit(
        &mut transaction,
        &user,
        "product.created",
        "product",
        &product_id,
    )
    .await?;
    transaction
        .commit()
        .await
        .map_err(|_| "No se pudo guardar el producto.".to_owned())?;

    product_repository::find_product(pool, &product_id)
        .await?
        .ok_or_else(|| "El producto se guardó, pero no se pudo volver a consultar.".to_owned())
}

pub async fn update_product(
    pool: &SqlitePool,
    sessions: &AuthSessionStore,
    session_token: &str,
    request: UpdateProductRequest,
) -> Result<ProductRecord, String> {
    let user = authorize(pool, sessions, session_token, "products:manage").await?;
    validate_draft(&request.product)?;
    if request.product_id.trim().is_empty() {
        return Err("El identificador del producto no es válido.".to_owned());
    }

    let mut transaction = pool
        .begin()
        .await
        .map_err(|_| "No se pudo iniciar la actualización del producto.".to_owned())?;
    ensure_unique_product(
        &mut transaction,
        &request.product.sku,
        request.product.barcode.as_deref(),
        Some(&request.product_id),
    )
    .await?;
    let tax_rate_basis_points =
        find_tax_rate(&mut transaction, &request.product.tax_rate_id).await?;

    let result = sqlx::query(
        "UPDATE products SET category_id = ?, brand_id = ?, sku = ?, barcode = ?, name = ?, \
         description = ?, cost_cents = ?, price_cents = ?, unit = ?, tax_rate_id = ?, \
         tax_rate_basis_points = ?, price_includes_tax = ?, updated_at = CURRENT_TIMESTAMP \
         WHERE id = ? AND active = 1",
    )
    .bind(&request.product.category_id)
    .bind(&request.product.brand_id)
    .bind(request.product.sku.trim())
    .bind(clean_optional(request.product.barcode.clone()))
    .bind(request.product.name.trim())
    .bind(clean_optional(request.product.description.clone()))
    .bind(request.product.cost_cents)
    .bind(request.product.price_cents)
    .bind(request.product.unit.trim())
    .bind(&request.product.tax_rate_id)
    .bind(tax_rate_basis_points)
    .bind(request.product.price_includes_tax)
    .bind(&request.product_id)
    .execute(&mut *transaction)
    .await
    .map_err(|_| {
        "No se pudo actualizar el producto. Verifica SKU, código y categoría.".to_owned()
    })?;
    if result.rows_affected() != 1 {
        return Err("El producto no existe o está inactivo.".to_owned());
    }

    sqlx::query("UPDATE inventory SET minimum_quantity = ?, updated_at = CURRENT_TIMESTAMP WHERE product_id = ?")
        .bind(request.product.minimum_quantity)
        .bind(&request.product_id)
        .execute(&mut *transaction)
        .await
        .map_err(|_| "No se pudo actualizar el stock mínimo.".to_owned())?;

    record_audit(
        &mut transaction,
        &user,
        "product.updated",
        "product",
        &request.product_id,
    )
    .await?;
    transaction
        .commit()
        .await
        .map_err(|_| "No se pudieron guardar los cambios del producto.".to_owned())?;

    product_repository::find_product(pool, &request.product_id)
        .await?
        .ok_or_else(|| "El producto se actualizó, pero no se pudo volver a consultar.".to_owned())
}

pub async fn deactivate_product(
    pool: &SqlitePool,
    sessions: &AuthSessionStore,
    session_token: &str,
    product_id: &str,
) -> Result<(), String> {
    let user = authorize(pool, sessions, session_token, "products:manage").await?;
    if product_id.trim().is_empty() {
        return Err("El identificador del producto no es válido.".to_owned());
    }
    let mut transaction = pool
        .begin()
        .await
        .map_err(|_| "No se pudo iniciar la desactivación del producto.".to_owned())?;
    let result = sqlx::query(
        "UPDATE products SET active = 0, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND active = 1",
    )
    .bind(product_id)
    .execute(&mut *transaction)
    .await
    .map_err(|_| "No se pudo desactivar el producto.".to_owned())?;
    if result.rows_affected() != 1 {
        return Err("El producto no existe o ya está inactivo.".to_owned());
    }
    record_audit(
        &mut transaction,
        &user,
        "product.deactivated",
        "product",
        product_id,
    )
    .await?;
    transaction
        .commit()
        .await
        .map_err(|_| "No se pudo guardar la desactivación.".to_owned())
}

pub async fn create_category(
    pool: &SqlitePool,
    sessions: &AuthSessionStore,
    session_token: &str,
    request: NamedEntityRequest,
) -> Result<ProductOption, String> {
    let user = authorize(pool, sessions, session_token, "products:manage").await?;
    let name = validate_entity_name(&request.name)?;
    let id = Uuid::new_v4().to_string();
    let mut transaction = pool
        .begin()
        .await
        .map_err(|_| "No se pudo iniciar la creación de categoría.".to_owned())?;
    sqlx::query("INSERT INTO categories (id, name) VALUES (?, ?)")
        .bind(&id)
        .bind(&name)
        .execute(&mut *transaction)
        .await
        .map_err(|_| "La categoría ya existe o no se pudo guardar.".to_owned())?;
    record_audit(&mut transaction, &user, "category.created", "category", &id).await?;
    transaction
        .commit()
        .await
        .map_err(|_| "No se pudo guardar la categoría.".to_owned())?;
    Ok(ProductOption { id, name })
}

pub async fn create_brand(
    pool: &SqlitePool,
    sessions: &AuthSessionStore,
    session_token: &str,
    request: NamedEntityRequest,
) -> Result<ProductOption, String> {
    let user = authorize(pool, sessions, session_token, "products:manage").await?;
    let name = validate_entity_name(&request.name)?;
    let id = Uuid::new_v4().to_string();
    let mut transaction = pool
        .begin()
        .await
        .map_err(|_| "No se pudo iniciar la creación de marca.".to_owned())?;
    sqlx::query("INSERT INTO brands (id, name) VALUES (?, ?)")
        .bind(&id)
        .bind(&name)
        .execute(&mut *transaction)
        .await
        .map_err(|_| "La marca ya existe o no se pudo guardar.".to_owned())?;
    record_audit(&mut transaction, &user, "brand.created", "brand", &id).await?;
    transaction
        .commit()
        .await
        .map_err(|_| "No se pudo guardar la marca.".to_owned())?;
    Ok(ProductOption { id, name })
}

async fn insert_product(
    transaction: &mut sqlx::Transaction<'_, sqlx::Sqlite>,
    product_id: &str,
    product: &ProductDraft,
    tax_rate_basis_points: i64,
) -> Result<(), String> {
    sqlx::query(
        "INSERT INTO products \
         (id, category_id, brand_id, sku, barcode, name, description, cost_cents, price_cents, \
          unit, tax_rate_id, tax_rate_basis_points, price_includes_tax) \
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(product_id)
    .bind(&product.category_id)
    .bind(&product.brand_id)
    .bind(product.sku.trim())
    .bind(clean_optional(product.barcode.clone()))
    .bind(product.name.trim())
    .bind(clean_optional(product.description.clone()))
    .bind(product.cost_cents)
    .bind(product.price_cents)
    .bind(product.unit.trim())
    .bind(&product.tax_rate_id)
    .bind(tax_rate_basis_points)
    .bind(product.price_includes_tax)
    .execute(&mut **transaction)
    .await
    .map_err(|_| "No se pudo guardar el producto. Verifica SKU, código y categoría.".to_owned())?;
    Ok(())
}

async fn find_tax_rate(
    transaction: &mut sqlx::Transaction<'_, sqlx::Sqlite>,
    tax_rate_id: &str,
) -> Result<i64, String> {
    sqlx::query_scalar("SELECT rate_basis_points FROM tax_rates WHERE id = ? AND active = 1")
        .bind(tax_rate_id)
        .fetch_optional(&mut **transaction)
        .await
        .map_err(|_| "No se pudo consultar la tasa fiscal.".to_owned())?
        .ok_or_else(|| "La tasa fiscal seleccionada no está disponible.".to_owned())
}

async fn ensure_unique_product(
    transaction: &mut sqlx::Transaction<'_, sqlx::Sqlite>,
    sku: &str,
    barcode: Option<&str>,
    except_product_id: Option<&str>,
) -> Result<(), String> {
    let duplicate: bool = sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM products \
         WHERE (sku = ? COLLATE NOCASE OR (? IS NOT NULL AND barcode = ? COLLATE NOCASE)) \
         AND (? IS NULL OR id != ?))",
    )
    .bind(sku.trim())
    .bind(barcode)
    .bind(barcode)
    .bind(except_product_id)
    .bind(except_product_id)
    .fetch_one(&mut **transaction)
    .await
    .map_err(|_| "No se pudo comprobar SKU y código de barras.".to_owned())?;
    if duplicate {
        Err("Ya existe un producto con ese SKU o código de barras.".to_owned())
    } else {
        Ok(())
    }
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
    .map_err(|_| "No se pudo registrar la auditoría de la operación.".to_owned())?;
    Ok(())
}

fn validate_draft(product: &ProductDraft) -> Result<(), String> {
    if product.name.trim().is_empty() || product.name.chars().count() > 180 {
        return Err("El nombre del producto debe tener entre 1 y 180 caracteres.".to_owned());
    }
    if product.sku.trim().is_empty() || product.sku.chars().count() > 64 {
        return Err("El SKU debe tener entre 1 y 64 caracteres.".to_owned());
    }
    if product.cost_cents < 0 || product.price_cents < 0 {
        return Err("El costo y el precio no pueden ser negativos.".to_owned());
    }
    if product.unit.trim().is_empty() || product.unit.chars().count() > 32 {
        return Err("La unidad de medida no es válida.".to_owned());
    }
    validate_quantity(product.minimum_quantity, "El stock mínimo")?;
    if product
        .barcode
        .as_deref()
        .is_some_and(|barcode| barcode.chars().count() > 128)
    {
        return Err("El código de barras excede el máximo de 128 caracteres.".to_owned());
    }
    if product
        .description
        .as_deref()
        .is_some_and(|description| description.chars().count() > 2000)
    {
        return Err("La descripción excede el máximo de 2000 caracteres.".to_owned());
    }
    Ok(())
}

fn validate_quantity(quantity: f64, label: &str) -> Result<(), String> {
    if !quantity.is_finite() || quantity < 0.0 {
        return Err(format!("{label} debe ser un número finito no negativo."));
    }
    Ok(())
}

fn validate_entity_name(name: &str) -> Result<String, String> {
    let name = name.trim();
    if name.is_empty() || name.chars().count() > 100 {
        return Err("El nombre debe tener entre 1 y 100 caracteres.".to_owned());
    }
    Ok(name.to_owned())
}

fn clean_optional(value: Option<String>) -> Option<String> {
    value.and_then(|text| {
        let text = text.trim().to_owned();
        (!text.is_empty()).then_some(text)
    })
}
