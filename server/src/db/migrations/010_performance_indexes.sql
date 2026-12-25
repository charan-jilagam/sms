-- =====================================================================
-- 010  -  Indexes for the queries that run on every dashboard / list screen
--         (found with scripts/load-seed.js + scripts/loadtest.mjs on 6,000 students / 460,000 attendance rows)
-- =====================================================================

-- "How many present / absent on <date>" (admin dashboard x8, attendance reports): was a scan of the whole attendance table.
CREATE INDEX IF NOT EXISTS ix_att_date_status ON attendance(date, status);
-- Per-student history inside a date window (parent dashboard, student detail, report cards).
CREATE INDEX IF NOT EXISTS ix_att_student_date ON attendance(student_id, date, status);

-- Money screens filter on status first and then on a date range.
CREATE INDEX IF NOT EXISTS ix_pay_status_paid ON payments(status, paid_at);
CREATE INDEX IF NOT EXISTS ix_invoice_status_due ON invoices(status, due_date);

-- Roster screens: active students of a class / of a branch, newest first.
CREATE INDEX IF NOT EXISTS ix_students_status_branch ON students(status, branch_id);

-- Lesson planner: coverage / status reports by date.
CREATE INDEX IF NOT EXISTS ix_lesson_status_date ON lesson_plans(status, plan_date);

-- Inbox-style lists that are read on every page load.
CREATE INDEX IF NOT EXISTS ix_notif_user_created ON notifications(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS ix_audit_user ON audit_log(user_id, created_at DESC);
