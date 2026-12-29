INSERT INTO permissions (id, code, description)
VALUES ('perm-customers-read', 'customers:read', 'Consultar clientes');

INSERT INTO role_permissions (role_id, permission_id)
VALUES
    ('role-admin', 'perm-customers-read'),
    ('role-cashier', 'perm-customers-read');

ALTER TABLE customers ADD COLUMN address TEXT;
