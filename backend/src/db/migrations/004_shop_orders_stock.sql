-- Online store: full delivery address, shipping methods, the new order
-- status list, tracking, status history, stock reservations and in-store sales.

-- Delivery address. The original columns keep their meaning:
--   address  = street address,   city = suburb or city.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS unit VARCHAR(60) NOT NULL DEFAULT '';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS state VARCHAR(40) NOT NULL DEFAULT '';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS country VARCHAR(60) NOT NULL DEFAULT 'Australia';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivery_instructions TEXT NOT NULL DEFAULT '';
-- standard | express | pickup
ALTER TABLE orders ADD COLUMN IF NOT EXISTS shipping_method VARCHAR(16) NOT NULL DEFAULT '';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS shipping_eta VARCHAR(80) NOT NULL DEFAULT '';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS fulfil_studio VARCHAR(8);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS courier VARCHAR(80) NOT NULL DEFAULT '';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS tracking_number VARCHAR(120) NOT NULL DEFAULT '';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS tracking_url TEXT NOT NULL DEFAULT '';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS shipped_at TIMESTAMP;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivered_at TIMESTAMP;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMP;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS stock_restored_at TIMESTAMP;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS reservation_expires_at TIMESTAMP;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS admin_notes TEXT NOT NULL DEFAULT '';

UPDATE orders SET shipping_method = CASE WHEN fulfilment = 'pickup' THEN 'pickup' ELSE 'standard' END
WHERE shipping_method = '';
UPDATE orders SET fulfil_studio = pickup_studio WHERE fulfil_studio IS NULL AND pickup_studio IS NOT NULL;

-- New status names. Old -> new:
--   confirmed -> payment_received, ready -> ready_for_pickup,
--   completed -> delivered (delivery) or collected (pick-up).
UPDATE orders SET status = 'payment_received' WHERE status = 'confirmed';
UPDATE orders SET status = 'ready_for_pickup' WHERE status = 'ready';
UPDATE orders SET status = CASE WHEN fulfilment = 'pickup' THEN 'collected' ELSE 'delivered' END
WHERE status = 'completed';

CREATE TABLE IF NOT EXISTS order_status_history (
  id SERIAL PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
  status VARCHAR(30) NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  actor VARCHAR(80) NOT NULL DEFAULT '',
  customer_notified BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS order_status_history_order_idx ON order_status_history (order_id, created_at);

-- Units held for a checkout that has not been paid yet. Available stock is
-- on-hand minus active reservations, so two customers cannot both buy the
-- last unit. Paid orders consume their reservations; failed and expired
-- checkouts release them.
CREATE TABLE IF NOT EXISTS stock_reservations (
  id SERIAL PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
  item_id VARCHAR(12) NOT NULL REFERENCES inventory_items (id),
  studio VARCHAR(8) NOT NULL,
  qty INTEGER NOT NULL CHECK (qty > 0),
  status VARCHAR(10) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'consumed', 'released')),
  expires_at TIMESTAMP NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS stock_reservations_active_idx
  ON stock_reservations (item_id, studio) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS stock_reservations_order_idx ON stock_reservations (order_id);

-- Shipping settings.
ALTER TABLE shop_settings ADD COLUMN IF NOT EXISTS standard_eta VARCHAR(80) NOT NULL DEFAULT '3–7 business days';
ALTER TABLE shop_settings ADD COLUMN IF NOT EXISTS express_enabled BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE shop_settings ADD COLUMN IF NOT EXISTS express_fee NUMERIC(10, 2) NOT NULL DEFAULT 0;
ALTER TABLE shop_settings ADD COLUMN IF NOT EXISTS express_eta VARCHAR(80) NOT NULL DEFAULT '1–3 business days';
ALTER TABLE shop_settings ADD COLUMN IF NOT EXISTS pickup_eta VARCHAR(80) NOT NULL DEFAULT 'Usually ready within 1 business day';
-- Australian states and territories delivered to.
ALTER TABLE shop_settings ADD COLUMN IF NOT EXISTS shipping_regions JSONB NOT NULL
  DEFAULT '["NSW","VIC","QLD","SA","WA","TAS","ACT","NT"]';
ALTER TABLE shop_settings ADD COLUMN IF NOT EXISTS pickup_enabled BOOLEAN NOT NULL DEFAULT TRUE;
-- How long unpaid checkouts hold stock (Stripe allows 30 minutes to 24 hours).
ALTER TABLE shop_settings ADD COLUMN IF NOT EXISTS checkout_minutes INTEGER NOT NULL DEFAULT 60;
-- Email the customer automatically when staff change an order's status.
ALTER TABLE shop_settings ADD COLUMN IF NOT EXISTS auto_status_emails BOOLEAN NOT NULL DEFAULT TRUE;

-- Discounts can target specific products or categories.
ALTER TABLE discount_codes ADD COLUMN IF NOT EXISTS applies_to VARCHAR(12) NOT NULL DEFAULT 'all';
ALTER TABLE discount_codes ADD COLUMN IF NOT EXISTS product_ids JSONB NOT NULL DEFAULT '[]';
ALTER TABLE discount_codes ADD COLUMN IF NOT EXISTS category_ids JSONB NOT NULL DEFAULT '[]';
ALTER TABLE discount_codes ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'discount_applies_to_valid') THEN
    ALTER TABLE discount_codes ADD CONSTRAINT discount_applies_to_valid
      CHECK (applies_to IN ('all', 'products', 'categories')) NOT VALID;
  END IF;
END $$;

-- In-store retail sales record what the item sold for, for sales reports.
ALTER TABLE stock_moves ADD COLUMN IF NOT EXISTS unit_price NUMERIC(10, 2);
ALTER TABLE stock_moves ADD COLUMN IF NOT EXISTS channel VARCHAR(12) NOT NULL DEFAULT '';
UPDATE stock_moves SET channel = 'online' WHERE channel = '' AND reference LIKE 'ORDER-%';

-- Stock lines can be archived instead of deleted.
ALTER TABLE inventory_items ADD COLUMN IF NOT EXISTS archived_at TIMESTAMP;
ALTER TABLE inventory_items ADD COLUMN IF NOT EXISTS barcode VARCHAR(60) NOT NULL DEFAULT '';
