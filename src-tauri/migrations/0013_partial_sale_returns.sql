ALTER TABLE sales
    ADD COLUMN return_status TEXT NOT NULL DEFAULT 'active'
    CHECK (return_status IN ('active', 'partial', 'returned', 'voided'));

ALTER TABLE sale_items
    ADD COLUMN quantity_returned_units INTEGER NOT NULL DEFAULT 0
    CHECK (quantity_returned_units >= 0);

UPDATE sales
SET return_status = CASE status
    WHEN 'voided' THEN 'voided'
    WHEN 'refunded' THEN 'returned'
    ELSE 'active'
END;

UPDATE sale_items
SET quantity_returned_units = CAST(ROUND(quantity * 10000) AS INTEGER)
WHERE sale_id IN (SELECT sale_id FROM sale_reversals);

CREATE UNIQUE INDEX sale_items_id_sale_idx
    ON sale_items(id, sale_id);

CREATE TABLE sale_partial_returns (
    id TEXT PRIMARY KEY NOT NULL,
    sale_id TEXT NOT NULL REFERENCES sales(id) ON DELETE RESTRICT,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    cash_session_id TEXT REFERENCES cash_sessions(id) ON DELETE RESTRICT,
    amount_cents INTEGER NOT NULL CHECK (amount_cents >= 0),
    discount_cents INTEGER NOT NULL CHECK (discount_cents >= 0),
    tax_cents INTEGER NOT NULL CHECK (tax_cents >= 0),
    reason TEXT NOT NULL CHECK (length(trim(reason)) BETWEEN 1 AND 500),
    idempotency_key TEXT NOT NULL UNIQUE,
    request_payload TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (id, sale_id)
);

CREATE INDEX sale_partial_returns_sale_date_idx
    ON sale_partial_returns(sale_id, created_at DESC);

CREATE TABLE sale_partial_return_items (
    id TEXT PRIMARY KEY NOT NULL,
    return_id TEXT NOT NULL,
    sale_id TEXT NOT NULL,
    sale_item_id TEXT NOT NULL,
    quantity_units INTEGER NOT NULL CHECK (quantity_units > 0),
    amount_cents INTEGER NOT NULL CHECK (amount_cents >= 0),
    discount_cents INTEGER NOT NULL CHECK (discount_cents >= 0),
    tax_cents INTEGER NOT NULL CHECK (tax_cents >= 0),
    UNIQUE (return_id, sale_item_id),
    FOREIGN KEY (return_id, sale_id)
        REFERENCES sale_partial_returns(id, sale_id) ON DELETE RESTRICT,
    FOREIGN KEY (sale_item_id, sale_id)
        REFERENCES sale_items(id, sale_id) ON DELETE RESTRICT
);

CREATE INDEX sale_partial_return_items_sale_item_idx
    ON sale_partial_return_items(sale_item_id);

CREATE TABLE sale_partial_return_payments (
    id TEXT PRIMARY KEY NOT NULL,
    return_id TEXT NOT NULL REFERENCES sale_partial_returns(id) ON DELETE RESTRICT,
    method TEXT NOT NULL CHECK (method IN ('cash', 'card', 'transfer')),
    amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
    UNIQUE (return_id, method)
);
