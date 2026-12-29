ALTER TABLE purchases ADD COLUMN idempotency_key TEXT;
ALTER TABLE purchases ADD COLUMN request_payload TEXT NOT NULL DEFAULT '';

CREATE UNIQUE INDEX purchases_idempotency_key
    ON purchases(idempotency_key) WHERE idempotency_key IS NOT NULL;

INSERT INTO permissions (id, code, description)
VALUES ('perm-purchases-manage', 'purchases:manage', 'Registrar y consultar compras recibidas');

INSERT INTO role_permissions (role_id, permission_id)
VALUES ('role-admin', 'perm-purchases-manage');
