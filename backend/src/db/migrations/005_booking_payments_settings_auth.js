// Appointment payments (full or 20% deposit through Stripe), temporary
// reservations, owner-editable booking and refund policies, and account
// security (email, password reset, lockout).

async function up(db) {
  await db.query(`
    -- How the guest chose to pay: full | deposit | in_store
    ALTER TABLE bookings ADD COLUMN IF NOT EXISTS payment_option VARCHAR(10) NOT NULL DEFAULT 'in_store';
    -- unpaid | deposit_paid | paid | partially_refunded | refunded
    ALTER TABLE bookings ADD COLUMN IF NOT EXISTS payment_status VARCHAR(20) NOT NULL DEFAULT 'unpaid';
    -- Money actually received (online and in the studio), and refunded.
    ALTER TABLE bookings ADD COLUMN IF NOT EXISTS amount_paid NUMERIC(10, 2) NOT NULL DEFAULT 0;
    ALTER TABLE bookings ADD COLUMN IF NOT EXISTS amount_refunded NUMERIC(10, 2) NOT NULL DEFAULT 0;
    -- What the online payment was for: the deposit or the full price.
    ALTER TABLE bookings ADD COLUMN IF NOT EXISTS online_amount NUMERIC(10, 2) NOT NULL DEFAULT 0;
    ALTER TABLE bookings ADD COLUMN IF NOT EXISTS stripe_payment_intent TEXT;
    ALTER TABLE bookings ADD COLUMN IF NOT EXISTS paid_online_at TIMESTAMP;
    -- An unpaid online booking holds the chair until this time.
    ALTER TABLE bookings ADD COLUMN IF NOT EXISTS hold_expires_at TIMESTAMP;
    -- Remaining balance taken at the studio.
    ALTER TABLE bookings ADD COLUMN IF NOT EXISTS balance_paid_at TIMESTAMP;
    ALTER TABLE bookings ADD COLUMN IF NOT EXISTS balance_method VARCHAR(20) NOT NULL DEFAULT '';
    ALTER TABLE bookings ADD COLUMN IF NOT EXISTS balance_recorded_by VARCHAR(80) NOT NULL DEFAULT '';
    ALTER TABLE bookings ADD COLUMN IF NOT EXISTS cancel_reason VARCHAR(200) NOT NULL DEFAULT '';
    CREATE INDEX IF NOT EXISTS bookings_hold_idx ON bookings (hold_expires_at) WHERE status = 'awaiting_payment';
    CREATE INDEX IF NOT EXISTS bookings_payment_intent_idx ON bookings (stripe_payment_intent);
    CREATE INDEX IF NOT EXISTS bookings_session_idx ON bookings (stripe_session_id);

    -- Deposits paid before this upgrade.
    UPDATE bookings
    SET payment_option = 'deposit', payment_status = 'deposit_paid',
        amount_paid = deposit, online_amount = deposit, paid_online_at = deposit_paid_at
    WHERE paid = TRUE AND payment_status = 'unpaid';

    CREATE TABLE IF NOT EXISTS booking_payments (
      id SERIAL PRIMARY KEY,
      booking_ref VARCHAR(12) NOT NULL REFERENCES bookings (ref) ON DELETE CASCADE,
      kind VARCHAR(16) NOT NULL CHECK (kind IN ('online', 'in_store', 'refund')),
      amount NUMERIC(10, 2) NOT NULL,
      method VARCHAR(20) NOT NULL DEFAULT '',
      reference TEXT NOT NULL DEFAULT '',
      recorded_by VARCHAR(80) NOT NULL DEFAULT '',
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS booking_payments_ref_idx ON booking_payments (booking_ref);
    CREATE UNIQUE INDEX IF NOT EXISTS booking_payments_reference_key
      ON booking_payments (kind, reference) WHERE reference <> '';
  `);

  // Two new booking states: awaiting_payment (a temporary hold while the
  // guest is on Stripe) and expired (the hold ran out unpaid).
  await db.query(`
    ALTER TABLE bookings DROP CONSTRAINT IF EXISTS bookings_status_check;
    ALTER TABLE bookings ADD CONSTRAINT bookings_status_check CHECK (
      status IN ('pending', 'confirmed', 'completed', 'cancelled', 'declined', 'awaiting_payment', 'expired')
    );
  `);

  // The double-booking guarantee must cover temporary holds as well.
  await db.query(`
    DO $$
    BEGIN
      BEGIN
        CREATE EXTENSION IF NOT EXISTS btree_gist;
        ALTER TABLE bookings DROP CONSTRAINT IF EXISTS bookings_no_overlap;
        ALTER TABLE bookings ADD CONSTRAINT bookings_no_overlap EXCLUDE USING gist (
          staff_id WITH =,
          tsrange(
            booking_date + booking_time,
            booking_date + booking_time + dur * INTERVAL '1 minute'
          ) WITH &&
        ) WHERE (status IN ('pending', 'confirmed', 'awaiting_payment'));
      EXCEPTION WHEN OTHERS THEN
        RAISE NOTICE 'bookings_no_overlap not added: %', SQLERRM;
      END;
    END $$;
  `);

  const cutoff = Number(process.env.BOOKING_CHANGE_CUTOFF_HOURS ?? 24);
  const maxDays = Number(process.env.BOOKING_MAX_DAYS_AHEAD || 90);

  await db.query(`
    CREATE TABLE IF NOT EXISTS business_settings (
      id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
      -- Unpaid online bookings hold the chair this long, then are released.
      booking_hold_minutes INTEGER NOT NULL DEFAULT 30 CHECK (booking_hold_minutes BETWEEN 10 AND 240),
      -- Guests can reschedule online until this many hours before.
      booking_change_cutoff_hours INTEGER NOT NULL DEFAULT 24 CHECK (booking_change_cutoff_hours BETWEEN 0 AND 336),
      booking_max_days_ahead INTEGER NOT NULL DEFAULT 90 CHECK (booking_max_days_ahead BETWEEN 1 AND 365),
      -- When online payments are available, may guests still choose to pay
      -- everything at the studio?
      allow_pay_in_store BOOLEAN NOT NULL DEFAULT FALSE,
      allow_full_payment BOOLEAN NOT NULL DEFAULT TRUE,
      allow_deposit BOOLEAN NOT NULL DEFAULT TRUE,
      -- Cancelling at least this many hours ahead refunds what was paid online.
      refund_window_hours INTEGER NOT NULL DEFAULT 24 CHECK (refund_window_hours BETWEEN 0 AND 336),
      -- Inside the window: refund nothing, or refund everything except the deposit.
      late_cancel_refund VARCHAR(16) NOT NULL DEFAULT 'none'
        CHECK (late_cancel_refund IN ('none', 'keep_deposit', 'full')),
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_by VARCHAR(80) NOT NULL DEFAULT ''
    );
  `);
  await db.query(
    `INSERT INTO business_settings (id, booking_change_cutoff_hours, refund_window_hours, booking_max_days_ahead)
     VALUES (1, $1, $1, $2) ON CONFLICT (id) DO NOTHING`,
    [Number.isFinite(cutoff) ? Math.min(Math.max(cutoff, 0), 336) : 24, Math.min(Math.max(maxDays, 1), 365)]
  );

  await db.query(`
    ALTER TABLE admin_users ADD COLUMN IF NOT EXISTS email VARCHAR(160) NOT NULL DEFAULT '';
    ALTER TABLE admin_users ADD COLUMN IF NOT EXISTS password_changed_at TIMESTAMP;
    ALTER TABLE admin_users ADD COLUMN IF NOT EXISTS failed_logins INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE admin_users ADD COLUMN IF NOT EXISTS locked_until TIMESTAMP;
    CREATE UNIQUE INDEX IF NOT EXISTS admin_users_email_key
      ON admin_users (lower(email)) WHERE email <> '';

    CREATE TABLE IF NOT EXISTS password_reset_tokens (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES admin_users (id) ON DELETE CASCADE,
      -- Only a SHA-256 of the token is stored; the token itself is emailed.
      token_hash CHAR(64) NOT NULL UNIQUE,
      expires_at TIMESTAMP NOT NULL,
      used_at TIMESTAMP,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);
}

module.exports = { up };
