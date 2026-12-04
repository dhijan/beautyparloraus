-- One-off day assignments. A therapist's home studio and weekly hours are the
-- default; a row here replaces both for a single date, which is how someone
-- works Roselands on Monday and covers Hurstville on Tuesday.
CREATE TABLE IF NOT EXISTS staff_shifts (
  id SERIAL PRIMARY KEY,
  staff_id VARCHAR(12) NOT NULL REFERENCES staff (id) ON DELETE CASCADE,
  shift_date DATE NOT NULL,
  studio VARCHAR(8) NOT NULL,
  from_time TIME NOT NULL,
  to_time TIME NOT NULL,
  created_by VARCHAR(80) NOT NULL DEFAULT '',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (staff_id, shift_date),
  CHECK (from_time < to_time)
);

CREATE INDEX IF NOT EXISTS staff_shifts_date_idx ON staff_shifts (shift_date);
