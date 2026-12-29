ALTER TABLE sales ADD COLUMN customer_name TEXT;
ALTER TABLE sales ADD COLUMN receipt_number TEXT;
ALTER TABLE sales ADD COLUMN request_payload TEXT NOT NULL DEFAULT '';
CREATE UNIQUE INDEX sales_receipt_number_idx
    ON sales(receipt_number) WHERE receipt_number IS NOT NULL;

ALTER TABLE payments ADD COLUMN cash_received_cents INTEGER
    CHECK (cash_received_cents IS NULL OR cash_received_cents >= 0);
ALTER TABLE payments ADD COLUMN change_cents INTEGER NOT NULL DEFAULT 0
    CHECK (change_cents >= 0);

DROP INDEX inventory_low_stock_idx;
ALTER TABLE inventory RENAME TO inventory_before_negative_stock;

CREATE TABLE inventory (
    product_id TEXT PRIMARY KEY NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
    quantity REAL NOT NULL DEFAULT 0,
    minimum_quantity REAL NOT NULL DEFAULT 0 CHECK (minimum_quantity >= 0),
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO inventory (product_id, quantity, minimum_quantity, updated_at)
SELECT product_id, quantity, minimum_quantity, updated_at
FROM inventory_before_negative_stock;

DROP TABLE inventory_before_negative_stock;
CREATE INDEX inventory_low_stock_idx ON inventory(quantity, minimum_quantity);
