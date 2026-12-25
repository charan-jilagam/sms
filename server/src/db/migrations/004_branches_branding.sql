-- @no-fk
-- =====================================================================
-- 004  -  VIDYORA: branches, branding hooks, posters
--   * branches                   : a school can run several campuses; branch 1 ("Main Campus") always exists
--   * branch_id on people/data   : NULL is treated as "main campus", so old rows keep working
--   * announcements.poster_path  : holiday / function posters shown to parents
-- School logo, colours and other branding live in the `settings` table (school_logo, brand_color ...).
-- =====================================================================
CREATE TABLE branches (
  id             INTEGER PRIMARY KEY,
  code           TEXT    NOT NULL UNIQUE COLLATE NOCASE,
  name           TEXT    NOT NULL,
  address        TEXT,
  phone          TEXT,
  email          TEXT,
  principal_name TEXT,
  lat            REAL CHECK (lat IS NULL OR lat BETWEEN -90 AND 90),     -- campus position (OpenStreetMap + attendance geofence)
  lng            REAL CHECK (lng IS NULL OR lng BETWEEN -180 AND 180),
  geofence_m     INTEGER NOT NULL DEFAULT 150 CHECK (geofence_m BETWEEN 20 AND 5000),
  is_main        INTEGER NOT NULL DEFAULT 0,
  status         TEXT    NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')),
  created_at     TEXT    NOT NULL DEFAULT (datetime('now'))
);
INSERT INTO branches(id, code, name, is_main) VALUES (1, 'MAIN', 'Main Campus', 1);

ALTER TABLE users         ADD COLUMN branch_id INTEGER REFERENCES branches(id) ON DELETE SET NULL;   -- NULL = may work in every branch

-- Two branches must each be able to have a class "6-A", so the class name is unique per branch, not school-wide.
-- SQLite cannot drop a table-level UNIQUE, so the table is rebuilt (the documented 12-step procedure; this file runs with foreign keys OFF).
CREATE TABLE classes_new (
  id               INTEGER PRIMARY KEY,
  name             TEXT NOT NULL,
  section          TEXT NOT NULL DEFAULT 'A',
  class_teacher_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  room             TEXT,
  capacity         INTEGER NOT NULL DEFAULT 40,
  branch_id        INTEGER REFERENCES branches(id) ON DELETE SET NULL
);
INSERT INTO classes_new(id, name, section, class_teacher_id, room, capacity, branch_id) SELECT id, name, section, class_teacher_id, room, capacity, 1 FROM classes;
DROP TABLE classes;
ALTER TABLE classes_new RENAME TO classes;
CREATE INDEX ix_classes_ct ON classes(class_teacher_id);
CREATE UNIQUE INDEX ux_classes_branch_name_section ON classes(COALESCE(branch_id, 1), name, section);

ALTER TABLE students      ADD COLUMN branch_id INTEGER REFERENCES branches(id) ON DELETE SET NULL;
ALTER TABLE employees     ADD COLUMN branch_id INTEGER REFERENCES branches(id) ON DELETE SET NULL;
ALTER TABLE vehicles      ADD COLUMN branch_id INTEGER REFERENCES branches(id) ON DELETE SET NULL;
ALTER TABLE routes        ADD COLUMN branch_id INTEGER REFERENCES branches(id) ON DELETE SET NULL;
ALTER TABLE announcements ADD COLUMN branch_id INTEGER REFERENCES branches(id) ON DELETE SET NULL;   -- NULL = every branch
ALTER TABLE expenses      ADD COLUMN branch_id INTEGER REFERENCES branches(id) ON DELETE SET NULL;

UPDATE students  SET branch_id = 1;
UPDATE employees SET branch_id = 1;
UPDATE vehicles  SET branch_id = 1;
UPDATE routes    SET branch_id = 1;
UPDATE expenses  SET branch_id = 1;

CREATE INDEX ix_classes_branch   ON classes(branch_id);
CREATE INDEX ix_students_branch  ON students(branch_id);
CREATE INDEX ix_employees_branch ON employees(branch_id);
CREATE INDEX ix_users_branch     ON users(branch_id);

-- A student always follows the branch of their class, whoever created the row.
CREATE TRIGGER trg_students_branch_ai AFTER INSERT ON students WHEN NEW.branch_id IS NULL
BEGIN UPDATE students SET branch_id = COALESCE((SELECT branch_id FROM classes WHERE id = NEW.class_id), 1) WHERE id = NEW.id; END;
CREATE TRIGGER trg_students_branch_au AFTER UPDATE OF class_id ON students WHEN NEW.class_id IS NOT NULL
BEGIN UPDATE students SET branch_id = COALESCE((SELECT branch_id FROM classes WHERE id = NEW.class_id), branch_id) WHERE id = NEW.id; END;
CREATE TRIGGER trg_classes_branch_au AFTER UPDATE OF branch_id ON classes
BEGIN UPDATE students SET branch_id = NEW.branch_id WHERE class_id = NEW.id; END;

ALTER TABLE announcements ADD COLUMN poster_path TEXT;   -- image under uploads/posters
