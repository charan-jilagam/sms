-- =====================================================================
-- 007  -  Child care: health & medical, growth measurements, medical camps, uniforms, extracurricular activities
-- =====================================================================
CREATE TABLE student_health (
  student_id         INTEGER PRIMARY KEY REFERENCES students(id) ON DELETE CASCADE,
  conditions         TEXT,
  allergies          TEXT,
  medications        TEXT,
  vision             TEXT,
  hearing            TEXT,
  diet               TEXT CHECK (diet IS NULL OR diet IN ('veg','non_veg','egg','vegan')),
  nutrition_notes    TEXT,
  doctor_name        TEXT,
  doctor_phone       TEXT,
  emergency_contact  TEXT,
  emergency_phone    TEXT,
  insurance_no       TEXT,
  notes              TEXT,
  updated_by         INTEGER REFERENCES users(id),
  updated_at         TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE health_measurements (
  id          INTEGER PRIMARY KEY,
  student_id  INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  measured_on TEXT    NOT NULL,
  height_cm   REAL CHECK (height_cm IS NULL OR height_cm BETWEEN 30 AND 250),
  weight_kg   REAL CHECK (weight_kg IS NULL OR weight_kg BETWEEN 2 AND 250),
  bmi         REAL,
  notes       TEXT,
  recorded_by INTEGER REFERENCES users(id),
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (student_id, measured_on),
  CHECK (height_cm IS NOT NULL OR weight_kg IS NOT NULL)
);

CREATE TABLE medical_camps (
  id          INTEGER PRIMARY KEY,
  name        TEXT NOT NULL,
  camp_date   TEXT NOT NULL,
  organization TEXT,
  doctor_name TEXT,
  location    TEXT,
  notes       TEXT,
  branch_id   INTEGER REFERENCES branches(id) ON DELETE SET NULL,
  created_by  INTEGER REFERENCES users(id),
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE medical_camp_records (
  id              INTEGER PRIMARY KEY,
  camp_id         INTEGER NOT NULL REFERENCES medical_camps(id) ON DELETE CASCADE,
  student_id      INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  findings        TEXT,
  recommendation  TEXT,
  follow_up       INTEGER NOT NULL DEFAULT 0,
  follow_up_date  TEXT,
  recorded_by     INTEGER REFERENCES users(id),
  created_at      TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (camp_id, student_id)
);
CREATE INDEX ix_mcr_student ON medical_camp_records(student_id);

CREATE TABLE uniform_items (
  id       INTEGER PRIMARY KEY,
  name     TEXT NOT NULL COLLATE NOCASE,
  size     TEXT NOT NULL DEFAULT 'Free',
  price    REAL NOT NULL DEFAULT 0 CHECK (price >= 0),
  stock    INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
  active   INTEGER NOT NULL DEFAULT 1,
  UNIQUE (name, size)
);
CREATE TABLE uniform_issues (
  id          INTEGER PRIMARY KEY,
  student_id  INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  item_id     INTEGER NOT NULL REFERENCES uniform_items(id) ON DELETE RESTRICT,
  qty         INTEGER NOT NULL CHECK (qty > 0),
  unit_price  REAL    NOT NULL CHECK (unit_price >= 0),
  amount      REAL    NOT NULL CHECK (amount >= 0),
  invoice_id  INTEGER REFERENCES invoices(id) ON DELETE SET NULL,   -- the fee invoice that collects the money
  issued_on   TEXT    NOT NULL DEFAULT (date('now')),
  issued_by   INTEGER REFERENCES users(id),
  status      TEXT    NOT NULL DEFAULT 'issued' CHECK (status IN ('issued','returned')),
  note        TEXT
);
CREATE INDEX ix_uniform_issue_student ON uniform_issues(student_id);

CREATE TABLE activities (
  id                 INTEGER PRIMARY KEY,
  name               TEXT NOT NULL UNIQUE COLLATE NOCASE,
  category           TEXT NOT NULL DEFAULT 'sports' CHECK (category IN ('sports','arts','other')),
  student_fee        REAL NOT NULL DEFAULT 0 CHECK (student_fee >= 0),          -- monthly fee for our own students
  outsider_fee       REAL NOT NULL DEFAULT 0 CHECK (outsider_fee >= 0),         -- monthly fee for outside participants
  coach_name         TEXT,
  schedule           TEXT,
  capacity           INTEGER CHECK (capacity IS NULL OR capacity > 0),
  status             TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')),
  created_at         TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE activity_enrollments (
  id                 INTEGER PRIMARY KEY,
  activity_id        INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  student_id         INTEGER REFERENCES students(id) ON DELETE CASCADE,
  participant_name   TEXT,
  participant_mobile TEXT,
  is_outsider        INTEGER NOT NULL DEFAULT 0 CHECK (is_outsider IN (0,1)),
  monthly_fee        REAL    NOT NULL DEFAULT 0 CHECK (monthly_fee >= 0),
  joined_on          TEXT    NOT NULL DEFAULT (date('now')),
  left_on            TEXT,
  status             TEXT    NOT NULL DEFAULT 'active' CHECK (status IN ('active','left')),
  notes              TEXT,
  created_by         INTEGER REFERENCES users(id),
  created_at         TEXT    NOT NULL DEFAULT (datetime('now')),
  CHECK ((is_outsider = 1 AND student_id IS NULL AND participant_name IS NOT NULL) OR (is_outsider = 0 AND student_id IS NOT NULL))
);
CREATE UNIQUE INDEX ux_act_enrol_student  ON activity_enrollments(activity_id, student_id) WHERE student_id IS NOT NULL AND status = 'active';
CREATE UNIQUE INDEX ux_act_enrol_outsider ON activity_enrollments(activity_id, participant_mobile) WHERE is_outsider = 1 AND status = 'active' AND participant_mobile IS NOT NULL;

CREATE TABLE activity_dues (
  id            INTEGER PRIMARY KEY,
  enrollment_id INTEGER NOT NULL REFERENCES activity_enrollments(id) ON DELETE CASCADE,
  month         TEXT    NOT NULL,                       -- YYYY-MM
  invoice_id    INTEGER REFERENCES invoices(id) ON DELETE SET NULL,   -- school students pay through a normal fee invoice; outsiders pay here
  amount        REAL    NOT NULL CHECK (amount >= 0),
  paid          REAL    NOT NULL DEFAULT 0 CHECK (paid >= 0),
  status        TEXT    NOT NULL DEFAULT 'unpaid' CHECK (status IN ('unpaid','partial','paid','waived')),
  UNIQUE (enrollment_id, month)
);
CREATE TABLE activity_payments (
  id            INTEGER PRIMARY KEY,
  receipt_no    TEXT    NOT NULL UNIQUE,
  due_id        INTEGER NOT NULL REFERENCES activity_dues(id) ON DELETE RESTRICT,
  enrollment_id INTEGER NOT NULL REFERENCES activity_enrollments(id) ON DELETE RESTRICT,
  amount        REAL    NOT NULL CHECK (amount > 0),
  method        TEXT    NOT NULL CHECK (method IN ('cash','upi','card','netbanking','cheque')),
  reference     TEXT,
  collected_by  INTEGER REFERENCES users(id),
  paid_at       TEXT    NOT NULL DEFAULT (datetime('now'))
);
