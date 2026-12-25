-- VIDYORA admission portal: online applications, their timeline, and uploaded documents.
CREATE TABLE admission_applications (
  id              INTEGER PRIMARY KEY,
  ref_no          TEXT    NOT NULL UNIQUE,                       -- shown to the parent: APP2027-0012
  session_id      INTEGER REFERENCES admission_sessions(id) ON DELETE SET NULL,
  branch_id       INTEGER,                                       -- NULL = main campus
  applying_class  TEXT    NOT NULL,                              -- "Nursery", "6" ... the class name, section is chosen at admission
  applicant_name  TEXT    NOT NULL,
  dob             TEXT,
  gender          TEXT    CHECK (gender IN ('male','female','other')),
  blood_group     TEXT,
  guardian_name   TEXT    NOT NULL,
  relation        TEXT,
  mobile          TEXT    NOT NULL,
  alt_mobile      TEXT,
  email           TEXT,
  address         TEXT,
  previous_school TEXT,
  previous_class  TEXT,
  message         TEXT,                                          -- what the parent wrote
  source          TEXT    NOT NULL DEFAULT 'online' CHECK (source IN ('online','walk_in','phone')),
  status          TEXT    NOT NULL DEFAULT 'new' CHECK (status IN ('new','shortlisted','interview','offered','admitted','rejected','withdrawn')),
  interview_at    TEXT,
  fee_paid        INTEGER NOT NULL DEFAULT 0,                    -- application / registration fee received
  internal_note   TEXT,                                          -- never shown to the parent
  student_id      INTEGER REFERENCES students(id) ON DELETE SET NULL,
  created_at      TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at      TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX ix_app_status  ON admission_applications(status, created_at);
CREATE INDEX ix_app_session ON admission_applications(session_id);
CREATE INDEX ix_app_mobile  ON admission_applications(mobile);

CREATE TABLE application_events (
  id             INTEGER PRIMARY KEY,
  application_id INTEGER NOT NULL REFERENCES admission_applications(id) ON DELETE CASCADE,
  status         TEXT    NOT NULL,
  note           TEXT,
  public         INTEGER NOT NULL DEFAULT 1,                     -- 1 = the parent sees this line when tracking
  by_name        TEXT,
  created_at     TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX ix_appev_app ON application_events(application_id, id);

CREATE TABLE application_docs (
  id             INTEGER PRIMARY KEY,
  application_id INTEGER NOT NULL REFERENCES admission_applications(id) ON DELETE CASCADE,
  kind           TEXT    NOT NULL DEFAULT 'other',
  original_name  TEXT    NOT NULL,
  stored_path    TEXT    NOT NULL,                               -- relative to the school's upload folder
  mime           TEXT    NOT NULL,
  size           INTEGER NOT NULL,
  created_at     TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX ix_appdoc_app ON application_docs(application_id);
