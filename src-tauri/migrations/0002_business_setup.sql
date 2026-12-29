INSERT INTO roles (id, code, name, description)
VALUES
    ('role-admin', 'admin', 'Administrador', 'Acceso administrativo completo'),
    ('role-cashier', 'cashier', 'Cajero', 'Acceso limitado a operaciones de venta');

INSERT INTO permissions (id, code, description)
VALUES
    ('perm-dashboard-read', 'dashboard:read', 'Consultar el dashboard administrativo'),
    ('perm-products-read', 'products:read', 'Consultar productos y disponibilidad'),
    ('perm-products-manage', 'products:manage', 'Crear y modificar productos y precios'),
    ('perm-inventory-manage', 'inventory:manage', 'Ajustar inventario'),
    ('perm-sales-create', 'sales:create', 'Registrar ventas'),
    ('perm-sales-read-own', 'sales:read-own', 'Consultar operaciones propias'),
    ('perm-sales-read-all', 'sales:read-all', 'Consultar todas las ventas'),
    ('perm-cash-manage', 'cash:manage', 'Administrar caja'),
    ('perm-reports-read', 'reports:read', 'Consultar reportes financieros'),
    ('perm-customers-manage', 'customers:manage', 'Administrar clientes'),
    ('perm-suppliers-manage', 'suppliers:manage', 'Administrar proveedores'),
    ('perm-users-manage', 'users:manage', 'Administrar usuarios y permisos'),
    ('perm-settings-manage', 'settings:manage', 'Administrar configuración del negocio'),
    ('perm-backups-manage', 'backups:manage', 'Crear y restaurar respaldos');

INSERT INTO role_permissions (role_id, permission_id)
SELECT 'role-admin', id FROM permissions;

INSERT INTO role_permissions (role_id, permission_id)
VALUES
    ('role-cashier', 'perm-products-read'),
    ('role-cashier', 'perm-sales-create'),
    ('role-cashier', 'perm-sales-read-own');

CREATE TABLE business_profile (
    id TEXT PRIMARY KEY NOT NULL CHECK (id = 'default'),
    commercial_name TEXT NOT NULL,
    legal_name TEXT,
    tax_id TEXT,
    phone TEXT,
    email TEXT,
    address TEXT,
    postal_code TEXT,
    city TEXT,
    state TEXT,
    country_code TEXT NOT NULL CHECK (length(country_code) = 2),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE business_industries (
    industry_code TEXT PRIMARY KEY NOT NULL,
    custom_name TEXT
);

CREATE TABLE tax_settings (
    id TEXT PRIMARY KEY NOT NULL CHECK (id = 'default'),
    country_code TEXT NOT NULL CHECK (length(country_code) = 2),
    currency_code TEXT NOT NULL CHECK (length(currency_code) = 3),
    taxes_enabled INTEGER NOT NULL CHECK (taxes_enabled IN (0, 1)),
    prices_include_tax INTEGER NOT NULL CHECK (prices_include_tax IN (0, 1)),
    default_tax_rate_basis_points INTEGER NOT NULL
        CHECK (default_tax_rate_basis_points BETWEEN 0 AND 10000)
);

CREATE TABLE tax_rates (
    id TEXT PRIMARY KEY NOT NULL,
    code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    rate_basis_points INTEGER NOT NULL CHECK (rate_basis_points BETWEEN 0 AND 10000),
    is_exempt INTEGER NOT NULL DEFAULT 0 CHECK (is_exempt IN (0, 1)),
    active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1))
);

CREATE TABLE inventory_settings (
    id TEXT PRIMARY KEY NOT NULL CHECK (id = 'default'),
    tracking_enabled INTEGER NOT NULL CHECK (tracking_enabled IN (0, 1)),
    default_unit TEXT NOT NULL,
    low_stock_alerts_enabled INTEGER NOT NULL CHECK (low_stock_alerts_enabled IN (0, 1)),
    allow_negative_stock INTEGER NOT NULL CHECK (allow_negative_stock IN (0, 1)),
    barcode_format TEXT NOT NULL
);

CREATE TABLE receipt_settings (
    id TEXT PRIMARY KEY NOT NULL CHECK (id = 'default'),
    logo_path TEXT,
    header_message TEXT,
    footer_message TEXT,
    paper_width_mm INTEGER NOT NULL CHECK (paper_width_mm IN (58, 80)),
    printer_name TEXT,
    auto_print INTEGER NOT NULL CHECK (auto_print IN (0, 1))
);

CREATE TABLE audit_log (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    action TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id TEXT,
    details TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE products ADD COLUMN unit TEXT NOT NULL DEFAULT 'pieza';
ALTER TABLE products ADD COLUMN tax_rate_id TEXT REFERENCES tax_rates(id) ON DELETE SET NULL;
ALTER TABLE products ADD COLUMN tax_rate_basis_points INTEGER NOT NULL DEFAULT 1600
    CHECK (tax_rate_basis_points BETWEEN 0 AND 10000);
ALTER TABLE products ADD COLUMN price_includes_tax INTEGER NOT NULL DEFAULT 0
    CHECK (price_includes_tax IN (0, 1));

CREATE INDEX audit_log_user_date_idx ON audit_log(user_id, created_at DESC);
