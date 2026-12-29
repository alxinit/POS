ALTER TABLE inventory_movements ADD COLUMN idempotency_key TEXT;
ALTER TABLE inventory_movements ADD COLUMN request_payload TEXT NOT NULL DEFAULT '';

CREATE UNIQUE INDEX inventory_movements_idempotency_idx
    ON inventory_movements(idempotency_key) WHERE idempotency_key IS NOT NULL;
