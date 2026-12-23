-- =====================================================================
-- 003  -  Student photos, admission sessions, password resets
--   * students.photo_path            : stored JPEG/PNG/WEBP under uploads/student-photos
--   * id_templates.show_photo        : print the photo on the ID card (default on)
--   * admission_sessions             : a named admission window (dates, optional seats, optional class)
--   * students.admission_session_id  : which admission session a student was admitted through
--   * password_resets                : hashed, single-use, time-limited reset tokens
-- Migrations are applied in filename order inside a transaction (see db/migrate.js).
-- =====================================================================

ALTER TABLE students ADD COLUMN photo_path TEXT;
ALTER TABLE id_templates ADD COLUMN show_photo INTEGER NOT NULL DEFAULT 1 CHECK (show_photo IN (0,1));

CREATE TABLE admission_sessions (
  id            INTEGER PRIMARY KEY,
  name          TEXT    NOT NULL COLLATE NOCASE,
  academic_year TEXT,
  starts_on     TEXT    NOT NULL,                 -- YYYY-MM-DD, first day applications are taken
  ends_on       TEXT    NOT NULL,                 -- YYYY-MM-DD, last day (inclusive)
  seats         INTEGER CHECK (seats IS NULL OR seats >= 0),   -- NULL = unlimited
  class_id      INTEGER REFERENCES classes(id) ON DELETE SET NULL,  -- intake class, optional
  status        TEXT    NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),  -- manual switch; the window itself is derived at read time
  notes         TEXT,
  created_at    TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at    TEXT    NOT NULL DEFAULT (datetime('now')),
  CHECK (ends_on >= starts_on)
);
CREATE UNIQUE INDEX ux_admission_sessions_name ON admission_sessions(name, academic_year);

ALTER TABLE students ADD COLUMN admission_session_id INTEGER REFERENCES admission_sessions(id) ON DELETE SET NULL;
CREATE INDEX ix_students_admission_session ON students(admission_session_id);

CREATE TABLE password_resets (
  id          INTEGER PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash  TEXT    NOT NULL UNIQUE,            -- sha256 of the emailed token; the raw token is never stored
  expires_at  TEXT    NOT NULL,
  used_at     TEXT,
  created_at  TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX ix_password_resets_user ON password_resets(user_id);
