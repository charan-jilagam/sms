-- =====================================================================
-- 006  -  Staff timings, biometric (face) punches, late alerts, leave policy with LOP, HR letters
-- =====================================================================
CREATE TABLE staff_shifts (
  id               INTEGER PRIMARY KEY,
  name             TEXT    NOT NULL UNIQUE,
  start_time       TEXT    NOT NULL,                       -- HH:MM
  end_time         TEXT    NOT NULL,
  grace_minutes    INTEGER NOT NULL DEFAULT 5 CHECK (grace_minutes BETWEEN 0 AND 120),   -- late = more than this many minutes after start
  min_full_minutes INTEGER NOT NULL DEFAULT 360 CHECK (min_full_minutes > 0),            -- worked at least this long => full day
  min_half_minutes INTEGER NOT NULL DEFAULT 180 CHECK (min_half_minutes > 0),            -- worked at least this long => half day
  work_days        TEXT    NOT NULL DEFAULT '1,2,3,4,5,6', -- 0 = Sunday ... 6 = Saturday
  is_default       INTEGER NOT NULL DEFAULT 0,
  CHECK (min_half_minutes <= min_full_minutes)
);
INSERT INTO staff_shifts(name, start_time, end_time, is_default) VALUES ('General shift', '08:30', '15:30', 1);

ALTER TABLE employees ADD COLUMN shift_id         INTEGER REFERENCES staff_shifts(id) ON DELETE SET NULL;
ALTER TABLE employees ADD COLUMN biometric_code   TEXT;                       -- person code in the face-recognition system; defaults to emp_code
ALTER TABLE employees ADD COLUMN face_enrolled_at TEXT;
-- every staff member gets a face-system code (= their employee code) unless one is typed in, however the row was created
UPDATE employees SET biometric_code = emp_code WHERE biometric_code IS NULL;
CREATE TRIGGER trg_employee_biometric_code AFTER INSERT ON employees WHEN NEW.biometric_code IS NULL
BEGIN UPDATE employees SET biometric_code = NEW.emp_code WHERE id = NEW.id; END;
CREATE UNIQUE INDEX ux_employee_biometric_code ON employees(lower(biometric_code)) WHERE biometric_code IS NOT NULL;

ALTER TABLE staff_attendance ADD COLUMN first_in       TEXT;                   -- local HH:MM:SS
ALTER TABLE staff_attendance ADD COLUMN last_out       TEXT;
ALTER TABLE staff_attendance ADD COLUMN worked_minutes INTEGER NOT NULL DEFAULT 0;
ALTER TABLE staff_attendance ADD COLUMN late_minutes   INTEGER NOT NULL DEFAULT 0;
ALTER TABLE staff_attendance ADD COLUMN missed_out     INTEGER NOT NULL DEFAULT 0;
ALTER TABLE staff_attendance ADD COLUMN source         TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','biometric','leave','system'));

CREATE TABLE staff_punches (
  id             INTEGER PRIMARY KEY,
  employee_id    INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  punched_at     TEXT    NOT NULL,                       -- school-local "YYYY-MM-DD HH:MM:SS"
  local_date     TEXT    NOT NULL,
  kind           TEXT    NOT NULL CHECK (kind IN ('in','out')),
  source         TEXT    NOT NULL DEFAULT 'face' CHECK (source IN ('face','device','manual')),
  confidence     REAL,
  lat            REAL,
  lng            REAL,
  outside_campus INTEGER NOT NULL DEFAULT 0,
  note           TEXT,
  created_by     INTEGER REFERENCES users(id),
  UNIQUE (employee_id, punched_at)
);
CREATE INDEX ix_punch_emp_date ON staff_punches(employee_id, local_date);
CREATE INDEX ix_punch_date ON staff_punches(local_date);

CREATE TABLE staff_alerts (
  id          INTEGER PRIMARY KEY,
  employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  kind        TEXT    NOT NULL DEFAULT 'late' CHECK (kind IN ('late')),
  alert_date  TEXT    NOT NULL,
  minutes     INTEGER NOT NULL DEFAULT 0,
  message     TEXT    NOT NULL,
  created_at  TEXT    NOT NULL DEFAULT (datetime('now')),
  ack_by      INTEGER REFERENCES users(id),
  ack_at      TEXT,
  UNIQUE (employee_id, kind, alert_date)
);

CREATE TABLE leave_types (
  code           TEXT PRIMARY KEY CHECK (code IN ('casual','sick','earned','unpaid')),
  name           TEXT NOT NULL,
  annual_quota   REAL NOT NULL DEFAULT 0 CHECK (annual_quota >= 0),   -- paid days per leave year; beyond this the days are Loss of Pay
  paid           INTEGER NOT NULL DEFAULT 1,
  allow_half_day INTEGER NOT NULL DEFAULT 1
);
INSERT INTO leave_types(code, name, annual_quota, paid) VALUES ('casual', 'Casual leave', 12, 1), ('sick', 'Sick leave', 10, 1), ('earned', 'Earned leave', 0, 1), ('unpaid', 'Leave without pay', 0, 0);

ALTER TABLE staff_leaves ADD COLUMN day_part TEXT NOT NULL DEFAULT 'full' CHECK (day_part IN ('full','first_half','second_half'));
ALTER TABLE staff_leaves ADD COLUMN days     REAL NOT NULL DEFAULT 0;     -- working days covered (0.5 for a half day)
ALTER TABLE staff_leaves ADD COLUMN lop_days REAL NOT NULL DEFAULT 0;     -- the part that is Loss of Pay

CREATE TABLE staff_leave_days (
  leave_id    INTEGER NOT NULL REFERENCES staff_leaves(id) ON DELETE CASCADE,
  employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  leave_date  TEXT    NOT NULL,
  leave_type  TEXT    NOT NULL,
  days        REAL    NOT NULL CHECK (days > 0 AND days <= 1),
  lop_days    REAL    NOT NULL DEFAULT 0 CHECK (lop_days >= 0),
  PRIMARY KEY (leave_id, leave_date)
);
CREATE INDEX ix_sld_emp ON staff_leave_days(employee_id, leave_date);

ALTER TABLE payslips ADD COLUMN lop_days   REAL    NOT NULL DEFAULT 0;
ALTER TABLE payslips ADD COLUMN late_marks INTEGER NOT NULL DEFAULT 0;

CREATE TABLE hr_documents (
  id          INTEGER PRIMARY KEY,
  employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  kind        TEXT    NOT NULL CHECK (kind IN ('offer','relieving','experience')),
  ref_no      TEXT    NOT NULL UNIQUE,
  issued_on   TEXT    NOT NULL,
  title       TEXT    NOT NULL,
  body        TEXT    NOT NULL,                      -- the letter text (editable before it is printed)
  data        TEXT,                                  -- JSON of the fields it was generated from
  created_by  INTEGER REFERENCES users(id),
  created_at  TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX ix_hrdoc_emp ON hr_documents(employee_id, kind);
