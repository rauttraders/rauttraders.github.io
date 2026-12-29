-- Additive migration: Shop Classification directory & nullable order classification link.
-- Historical orders, customer fields, totals, prices, and line items are NEVER modified, recreated, or deleted.
-- All previously created orders naturally start with shop_id = NULL (Unassigned) until the admin manually moves them.

CREATE TABLE IF NOT EXISTS shops (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL UNIQUE COLLATE NOCASE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

ALTER TABLE orders ADD COLUMN shop_id TEXT REFERENCES shops(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_orders_shop_id ON orders(shop_id);
