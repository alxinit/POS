ALTER TABLE sale_items
    ADD COLUMN price_includes_tax INTEGER
    CHECK (price_includes_tax IS NULL OR price_includes_tax IN (0, 1));
