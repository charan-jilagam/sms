-- =====================================================================
-- 008  -  Lesson plans (period-wise) and question paper generation
-- =====================================================================
CREATE TABLE lesson_plans (
  id          INTEGER PRIMARY KEY,
  class_id    INTEGER NOT NULL REFERENCES classes(id)  ON DELETE CASCADE,
  subject_id  INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  period_id   INTEGER NOT NULL REFERENCES periods(id)  ON DELETE CASCADE,
  plan_date   TEXT    NOT NULL,
  teacher_id  INTEGER REFERENCES users(id) ON DELETE SET NULL,
  topic       TEXT    NOT NULL,
  objectives  TEXT,
  activities  TEXT,
  resources   TEXT,
  assessment  TEXT,
  homework    TEXT,
  status      TEXT    NOT NULL DEFAULT 'planned' CHECK (status IN ('planned','in_progress','completed','skipped')),
  remarks     TEXT,
  created_at  TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at  TEXT    NOT NULL DEFAULT (datetime('now')),
  UNIQUE (class_id, plan_date, period_id)
);
CREATE INDEX ix_lesson_teacher ON lesson_plans(teacher_id, plan_date);
CREATE INDEX ix_lesson_class_date ON lesson_plans(class_id, plan_date);

CREATE TABLE questions (
  id         INTEGER PRIMARY KEY,
  subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  class_id   INTEGER REFERENCES classes(id) ON DELETE SET NULL,
  chapter    TEXT,
  kind       TEXT NOT NULL CHECK (kind IN ('mcq','fill','truefalse','short','long')),
  marks      REAL NOT NULL CHECK (marks > 0),
  difficulty TEXT NOT NULL DEFAULT 'medium' CHECK (difficulty IN ('easy','medium','hard')),
  text       TEXT NOT NULL,
  options    TEXT,                       -- JSON array, for multiple choice
  answer     TEXT,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX ix_questions_subject ON questions(subject_id, class_id, kind);

CREATE TABLE question_papers (
  id               INTEGER PRIMARY KEY,
  title            TEXT NOT NULL,
  exam_name        TEXT,
  class_id         INTEGER NOT NULL REFERENCES classes(id)  ON DELETE CASCADE,
  subject_id       INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  duration_minutes INTEGER NOT NULL DEFAULT 60 CHECK (duration_minutes > 0),
  instructions     TEXT,
  status           TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','final')),
  created_by       INTEGER REFERENCES users(id),
  created_at       TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at       TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE question_paper_items (
  id          INTEGER PRIMARY KEY,
  paper_id    INTEGER NOT NULL REFERENCES question_papers(id) ON DELETE CASCADE,
  seq         INTEGER NOT NULL,
  section     TEXT    NOT NULL DEFAULT 'A',
  question_id INTEGER REFERENCES questions(id) ON DELETE SET NULL,
  kind        TEXT    NOT NULL DEFAULT 'short',
  text        TEXT    NOT NULL,
  options     TEXT,
  marks       REAL    NOT NULL CHECK (marks > 0),
  UNIQUE (paper_id, seq)
);
