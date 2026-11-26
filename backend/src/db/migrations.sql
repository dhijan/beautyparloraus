-- Idempotent, additive migrations. schema.sql includes this file, and the
-- backend runs both on every start (see migrate.js), so each statement must be
-- safe to repeat and must never remove or rewrite existing business data.
--
-- Rules for adding to this file:
--   * ADD COLUMN IF NOT EXISTS / CREATE ... IF NOT EXISTS only.
--   * New CHECK constraints go in NOT VALID, so old rows cannot block startup.
--   * No DROP TABLE, DELETE, TRUNCATE or destructive ALTER.
--
-- Manual run on an existing database:  npm run db:migrate

-- ---------------------------------------------------------------------------
-- Shop
-- ---------------------------------------------------------------------------

-- Stripe Payment Link for the product's legacy "Buy Now" button.
ALTER TABLE products ADD COLUMN IF NOT EXISTS payment_link TEXT;
ALTER TABLE products ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;

-- Stripe Checkout Session id. UNIQUE is what makes the webhook idempotent:
-- Stripe retries deliveries, and the retry finds the order already recorded.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS stripe_session_id TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS orders_stripe_session_id_key
  ON orders (stripe_session_id);

-- Cart checkout: how the order is fulfilled and when Stripe confirmed payment.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS fulfilment VARCHAR(16) NOT NULL DEFAULT 'delivery';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS pickup_studio VARCHAR(8);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivery_fee NUMERIC(10, 2) NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS currency VARCHAR(3) NOT NULL DEFAULT 'aud';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS paid_at TIMESTAMP;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS stripe_payment_intent TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;

CREATE INDEX IF NOT EXISTS orders_status_idx ON orders (status);
CREATE INDEX IF NOT EXISTS orders_created_idx ON orders (created_at DESC);
CREATE INDEX IF NOT EXISTS order_items_order_idx ON order_items (order_id);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'order_items_quantity_positive') THEN
    ALTER TABLE order_items
      ADD CONSTRAINT order_items_quantity_positive CHECK (quantity > 0) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'order_items_price_non_negative') THEN
    ALTER TABLE order_items
      ADD CONSTRAINT order_items_price_non_negative CHECK (price >= 0) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'products_price_non_negative') THEN
    ALTER TABLE products
      ADD CONSTRAINT products_price_non_negative CHECK (price IS NULL OR price >= 0) NOT VALID;
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- Studio operations: bookings, roster, closures, stock.
-- ---------------------------------------------------------------------------
\ir salon.sql

-- The old content-managed `services` table is no longer read (treatments
-- replaced it). It is intentionally left in place rather than dropped, so no
-- historical data is lost; remove it by hand once it has been archived.

-- Bookings: check-in, audit timestamps and online deposits.
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS checked_in_at TIMESTAMP;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMP;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS deposit_paid_at TIMESTAMP;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS stripe_session_id TEXT;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS created_by VARCHAR(80) NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS bookings_studio_date_idx ON bookings (studio, booking_date);
CREATE INDEX IF NOT EXISTS bookings_status_idx ON bookings (status);

-- One appointment can hold several treatments, done back to back by the same
-- therapist. The bookings row keeps the first treatment plus the combined
-- duration and price, so the diary, QR passes and reports keep working; this
-- table records what was actually booked.
CREATE TABLE IF NOT EXISTS booking_items (
  id SERIAL PRIMARY KEY,
  booking_ref VARCHAR(12) NOT NULL REFERENCES bookings (ref) ON DELETE CASCADE,
  position INTEGER NOT NULL DEFAULT 0,
  treatment_number VARCHAR(4) NOT NULL REFERENCES treatments (number),
  title VARCHAR(160) NOT NULL,
  dur INTEGER NOT NULL CHECK (dur > 0),
  price NUMERIC(10, 2) NOT NULL CHECK (price >= 0)
);

CREATE INDEX IF NOT EXISTS booking_items_ref_idx ON booking_items (booking_ref);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bookings_dur_positive') THEN
    ALTER TABLE bookings ADD CONSTRAINT bookings_dur_positive CHECK (dur > 0) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bookings_price_non_negative') THEN
    ALTER TABLE bookings
      ADD CONSTRAINT bookings_price_non_negative CHECK (price >= 0 AND deposit >= 0) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'treatments_values_valid') THEN
    ALTER TABLE treatments
      ADD CONSTRAINT treatments_values_valid CHECK (dur > 0 AND price >= 0) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'blocks_span_valid') THEN
    ALTER TABLE blocks ADD CONSTRAINT blocks_span_valid CHECK (from_time < to_time) NOT VALID;
  END IF;
END $$;

-- Database-level guarantee against double booking: no two live appointments
-- (pending or confirmed) for the same therapist may overlap in time. The API
-- already checks this inside a locked transaction; this is the backstop.
-- Needs the btree_gist extension. If the extension is unavailable, or old data
-- already overlaps, the constraint is skipped with a NOTICE instead of
-- blocking startup. Resolve the overlap and restart to add it.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bookings_no_overlap') THEN
    BEGIN
      CREATE EXTENSION IF NOT EXISTS btree_gist;
      ALTER TABLE bookings ADD CONSTRAINT bookings_no_overlap EXCLUDE USING gist (
        staff_id WITH =,
        tsrange(
          booking_date + booking_time,
          booking_date + booking_time + dur * INTERVAL '1 minute'
        ) WITH &&
      ) WHERE (status IN ('pending', 'confirmed'));
    EXCEPTION WHEN OTHERS THEN
      RAISE NOTICE 'bookings_no_overlap not added: %', SQLERRM;
    END;
  END IF;
END $$;

-- Closures: who added them.
ALTER TABLE blocks ADD COLUMN IF NOT EXISTS created_by VARCHAR(80) NOT NULL DEFAULT '';
ALTER TABLE blocks ADD COLUMN IF NOT EXISTS created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;

-- Stock: every movement carries a reason and a reference, and purchase orders
-- record who placed and received them at what cost.
ALTER TABLE stock_moves ADD COLUMN IF NOT EXISTS note TEXT NOT NULL DEFAULT '';
ALTER TABLE stock_moves ADD COLUMN IF NOT EXISTS reference VARCHAR(60) NOT NULL DEFAULT '';
ALTER TABLE stock_moves ADD COLUMN IF NOT EXISTS unit_cost NUMERIC(10, 2);
ALTER TABLE stock_moves ADD COLUMN IF NOT EXISTS balance_after INTEGER;
CREATE INDEX IF NOT EXISTS stock_moves_item_idx ON stock_moves (item_id, created_at DESC);

ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS unit_cost NUMERIC(10, 2);
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS created_by VARCHAR(80) NOT NULL DEFAULT '';
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS received_at TIMESTAMP;
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS received_by VARCHAR(80) NOT NULL DEFAULT '';
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS note TEXT NOT NULL DEFAULT '';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'purchase_orders_qty_positive') THEN
    ALTER TABLE purchase_orders
      ADD CONSTRAINT purchase_orders_qty_positive CHECK (qty > 0) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'inventory_items_values_valid') THEN
    ALTER TABLE inventory_items
      ADD CONSTRAINT inventory_items_values_valid
      CHECK (cost >= 0 AND retail >= 0 AND par >= 0) NOT VALID;
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- Staff accounts and the audit trail.
-- ---------------------------------------------------------------------------

-- Console users. `owner` sees every studio; `manager` and `staff` are pinned
-- to one studio. The .env admin account still works as a bootstrap owner.
CREATE TABLE IF NOT EXISTS admin_users (
  id SERIAL PRIMARY KEY,
  username VARCHAR(80) NOT NULL UNIQUE,
  display_name VARCHAR(120) NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,
  role VARCHAR(16) NOT NULL,
  studio VARCHAR(8),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  -- Bumped to sign the user out everywhere (password reset, deactivation).
  token_version INTEGER NOT NULL DEFAULT 0,
  last_login_at TIMESTAMP,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT admin_users_role_check CHECK (role IN ('owner', 'manager', 'staff')),
  CONSTRAINT admin_users_studio_scope CHECK (role = 'owner' OR studio IS NOT NULL)
);

-- Who changed what. Written by the API for price changes, booking status
-- changes, stock movements, closures and account changes.
CREATE TABLE IF NOT EXISTS audit_log (
  id BIGSERIAL PRIMARY KEY,
  actor VARCHAR(80) NOT NULL,
  actor_role VARCHAR(16) NOT NULL DEFAULT '',
  action VARCHAR(60) NOT NULL,
  entity VARCHAR(40) NOT NULL,
  entity_id VARCHAR(60) NOT NULL DEFAULT '',
  studio VARCHAR(8),
  details JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS audit_log_entity_idx ON audit_log (entity, entity_id);
CREATE INDEX IF NOT EXISTS audit_log_recent_idx ON audit_log (created_at DESC);

-- Booking emails share the order email log; bookings are keyed by reference.
ALTER TABLE email_logs ADD COLUMN IF NOT EXISTS booking_ref VARCHAR(12);

-- Email sign-ups from the website's first-order discount popup.
CREATE TABLE IF NOT EXISTS newsletter_signups (
  id SERIAL PRIMARY KEY,
  first_name VARCHAR(80) NOT NULL DEFAULT '',
  email VARCHAR(160) NOT NULL UNIQUE,
  source VARCHAR(40) NOT NULL DEFAULT 'discount_popup',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- ---------------------------------------------------------------------------
-- Online store: settings, discounts, payment state, stock link.
-- ---------------------------------------------------------------------------

-- One row of owner-editable store settings (id is always 1).
CREATE TABLE IF NOT EXISTS shop_settings (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  delivery_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  delivery_fee NUMERIC(10, 2) NOT NULL DEFAULT 0 CHECK (delivery_fee >= 0),
  -- Orders at or above this goods value ship free; NULL = never free.
  free_delivery_over NUMERIC(10, 2) CHECK (free_delivery_over IS NULL OR free_delivery_over >= 0),
  -- Studio whose shelf supplies delivered orders.
  dispatch_studio VARCHAR(8) NOT NULL DEFAULT 'R',
  -- GST: prices are entered GST-inclusive. When enabled, orders record the
  -- GST component and receipts are issued as tax invoices.
  gst_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  business_name VARCHAR(160) NOT NULL DEFAULT 'Brow Beauty Hub',
  abn VARCHAR(14) NOT NULL DEFAULT '',
  business_address TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_by VARCHAR(80) NOT NULL DEFAULT ''
);
INSERT INTO shop_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS discount_codes (
  id SERIAL PRIMARY KEY,
  code VARCHAR(40) NOT NULL UNIQUE,
  description VARCHAR(160) NOT NULL DEFAULT '',
  kind VARCHAR(10) NOT NULL CHECK (kind IN ('percent', 'fixed')),
  -- Percent (1-100) or dollars off, depending on kind.
  amount NUMERIC(10, 2) NOT NULL CHECK (amount > 0),
  min_subtotal NUMERIC(10, 2) NOT NULL DEFAULT 0,
  max_redemptions INTEGER CHECK (max_redemptions IS NULL OR max_redemptions > 0),
  redemptions INTEGER NOT NULL DEFAULT 0,
  starts_on DATE,
  ends_on DATE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_by VARCHAR(80) NOT NULL DEFAULT '',
  CONSTRAINT discount_percent_range CHECK (kind <> 'percent' OR amount <= 100)
);

-- Orders: discount, GST, payment state, duplicate-submit guard, stock.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS discount_code VARCHAR(40);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS discount_amount NUMERIC(10, 2) NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS gst_amount NUMERIC(10, 2) NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS gst_registered BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_status VARCHAR(20) NOT NULL DEFAULT 'unpaid';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS amount_refunded NUMERIC(10, 2) NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS checkout_key VARCHAR(64);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS checkout_fingerprint VARCHAR(64);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS checkout_url TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS stock_deducted_at TIMESTAMP;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS stock_shortfall JSONB;
CREATE INDEX IF NOT EXISTS orders_checkout_key_idx ON orders (checkout_key);
CREATE INDEX IF NOT EXISTS orders_payment_intent_idx ON orders (stripe_payment_intent);

-- Orders paid before payment_status existed.
UPDATE orders SET payment_status = 'paid'
WHERE payment_status = 'unpaid' AND paid_at IS NOT NULL;

-- Which stock line a shop product draws from (optional).
ALTER TABLE products ADD COLUMN IF NOT EXISTS inventory_item_id VARCHAR(12)
  REFERENCES inventory_items (id) ON DELETE SET NULL;

-- Stripe event ids already processed, so a redelivered event is a no-op.
CREATE TABLE IF NOT EXISTS stripe_events (
  id VARCHAR(80) PRIMARY KEY,
  type VARCHAR(80) NOT NULL,
  processed_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
