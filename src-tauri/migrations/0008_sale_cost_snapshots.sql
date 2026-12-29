ALTER TABLE sale_items ADD COLUMN unit_cost_cents INTEGER
    CHECK (unit_cost_cents IS NULL OR unit_cost_cents >= 0);
