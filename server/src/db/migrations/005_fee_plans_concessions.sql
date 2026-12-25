-- =====================================================================
-- 005  -  Fee plans (monthly / term-wise), concessions, reminders, offline receipts
--   Nursery, LKG, UKG pay monthly; 1st-6th standard pay term-wise (every 3 months).
--   A fee head now has a frequency and a number of instalments; "generate" creates one invoice per instalment.
-- =====================================================================
ALTER TABLE fee_structures ADD COLUMN frequency TEXT NOT NULL DEFAULT 'once' CHECK (frequency IN ('once','monthly','termly'));
ALTER TABLE fee_structures ADD COLUMN periods   INTEGER NOT NULL DEFAULT 1 CHECK (periods BETWEEN 1 AND 12);

ALTER TABLE invoices ADD COLUMN period_label TEXT;                                   -- "2026-06" (monthly) or "Term 2" (termly)
ALTER TABLE invoices ADD COLUMN concession_amount REAL NOT NULL DEFAULT 0 CHECK (concession_amount >= 0);   -- the part of `discount` that came from a student concession

DROP INDEX ux_invoice_student_structure;
CREATE UNIQUE INDEX ux_invoice_student_structure_period ON invoices(student_id, structure_id, COALESCE(period_label, '')) WHERE structure_id IS NOT NULL;

CREATE TABLE fee_concessions (
  id         INTEGER PRIMARY KEY,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  fee_head   TEXT,                                                    -- NULL = every fee head, otherwise the fee head name (e.g. "Tuition Fee")
  kind       TEXT    NOT NULL CHECK (kind IN ('percent','flat')),
  value      REAL    NOT NULL CHECK (value > 0),
  reason     TEXT    NOT NULL,
  valid_from TEXT,
  valid_to   TEXT,
  active     INTEGER NOT NULL DEFAULT 1,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT    NOT NULL DEFAULT (datetime('now')),
  CHECK (kind <> 'percent' OR value <= 100)
);
CREATE INDEX ix_concession_student ON fee_concessions(student_id, active);

CREATE TABLE fee_reminders (
  id         INTEGER PRIMARY KEY,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  sent_by    INTEGER REFERENCES users(id),
  sent_role  TEXT,
  balance    REAL    NOT NULL DEFAULT 0,
  invoices   INTEGER NOT NULL DEFAULT 0,
  message    TEXT,
  recipients INTEGER NOT NULL DEFAULT 0,
  created_at TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX ix_fee_reminders_student ON fee_reminders(student_id, id DESC);

ALTER TABLE payments ADD COLUMN source TEXT NOT NULL DEFAULT 'counter' CHECK (source IN ('counter','portal'));   -- counter = offline entry, portal = online gateway
ALTER TABLE payments ADD COLUMN note   TEXT;
