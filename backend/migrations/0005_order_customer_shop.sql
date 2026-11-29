-- Additive migration: store optional customer shop/business name without altering existing orders.
ALTER TABLE orders ADD COLUMN customer_shop_name TEXT NOT NULL DEFAULT '';
