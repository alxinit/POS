INSERT INTO permissions (id, code, description)
VALUES ('perm-cash-operate-own', 'cash:operate-own', 'Operar la caja propia');

INSERT INTO role_permissions (role_id, permission_id)
VALUES ('role-admin', 'perm-cash-operate-own'),
       ('role-cashier', 'perm-cash-operate-own');

INSERT INTO cash_registers (id, name)
VALUES ('register-main', 'Caja principal');

ALTER TABLE cash_sessions ADD COLUMN idempotency_key TEXT;
CREATE UNIQUE INDEX cash_sessions_idempotency_key
    ON cash_sessions(idempotency_key) WHERE idempotency_key IS NOT NULL;

ALTER TABLE cash_movements ADD COLUMN idempotency_key TEXT;
CREATE UNIQUE INDEX cash_movements_idempotency_key
    ON cash_movements(idempotency_key) WHERE idempotency_key IS NOT NULL;
