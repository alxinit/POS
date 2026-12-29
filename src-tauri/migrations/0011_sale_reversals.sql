INSERT INTO permissions (id, code, description)
VALUES ('perm-sales-refund', 'sales:refund', 'Cancelar o devolver ventas');

INSERT INTO role_permissions (role_id, permission_id)
VALUES ('role-admin', 'perm-sales-refund');

CREATE TABLE sale_reversals (
    id TEXT PRIMARY KEY NOT NULL,
    sale_id TEXT NOT NULL UNIQUE REFERENCES sales(id) ON DELETE RESTRICT,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    cash_session_id TEXT REFERENCES cash_sessions(id) ON DELETE RESTRICT,
    kind TEXT NOT NULL CHECK (kind IN ('void', 'refund')),
    amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
    reason TEXT NOT NULL,
    idempotency_key TEXT NOT NULL UNIQUE,
    request_payload TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE sale_reversal_payments (
    id TEXT PRIMARY KEY NOT NULL,
    reversal_id TEXT NOT NULL REFERENCES sale_reversals(id) ON DELETE RESTRICT,
    method TEXT NOT NULL CHECK (method IN ('cash', 'card', 'transfer')),
    amount_cents INTEGER NOT NULL CHECK (amount_cents > 0)
);

CREATE INDEX sale_reversals_sale_date_idx
    ON sale_reversals(sale_id, created_at DESC);
