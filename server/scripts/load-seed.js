// Fills a database with a "large school group" worth of rows so load tests mean something.
//   DB_PATH=./data/load.db node src/db/seed.js --reset && DB_PATH=./data/load.db node scripts/load-seed.js [students=6000] [days=90]
// Everything is inserted straight into SQLite inside one transaction (a few seconds for 6,000 students).
import bcrypt from 'bcryptjs';
const { db, get, all, run } = await import('../src/db/index.js');
const { migrate } = await import('../src/db/migrate.js');
migrate();

const STUDENTS = Number(process.argv[2] || 6000), DAYS = Number(process.argv[3] || 90);
const CLASSES = Math.max(12, Math.round(STUDENTS / 40));
const hash = bcrypt.hashSync('Load@12345', 8);
const t0 = Date.now();
const subjects = all('SELECT id FROM subjects').map((r) => r.id);
const teachers = all("SELECT id FROM users WHERE role='teacher'").map((r) => r.id);
const addDays = (d, n) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const today = new Date().toISOString().slice(0, 10);

db.transaction(() => {
  const existing = get('SELECT COUNT(*) n FROM classes').n;
  const classIds = all('SELECT id FROM classes').map((r) => r.id);
  for (let i = existing; i < CLASSES; i++) classIds.push(run('INSERT INTO classes(name, section, class_teacher_id, room, capacity) VALUES (?,?,?,?,?)', String(1 + (i % 12)), String.fromCharCode(67 + Math.floor(i / 12)), teachers[i % teachers.length], `L-${i}`, 45).lastInsertRowid);
  for (const c of classIds) for (const s of subjects) run('INSERT OR IGNORE INTO class_subjects(class_id, subject_id, teacher_id, periods_per_week) VALUES (?,?,?,?)', c, s, teachers[(c + s) % teachers.length], 4);
  const struct = classIds.map((c) => run("INSERT OR IGNORE INTO fee_structures(class_id, name, term, amount, due_date) VALUES (?, 'Tuition', 'LT', 12000, date('now','-10 day'))", c).lastInsertRowid || get("SELECT id FROM fee_structures WHERE class_id=? AND name='Tuition' AND term='LT'", c).id);
  const exams = classIds.map((c) => run("INSERT INTO exams(name, class_id, start_date, end_date, max_marks, published) VALUES ('Unit test', ?, date('now','-30 day'), date('now','-25 day'), 100, 1)", c).lastInsertRowid);
  let n = get('SELECT COUNT(*) n FROM students').n, inv = get('SELECT COUNT(*) n FROM invoices').n * 10, pay = get('SELECT COUNT(*) n FROM payments').n * 10 + 1000;
  const roll = {};
  for (let i = 0; i < STUDENTS; i++) {
    n++; const ci = i % classIds.length; const cid = classIds[ci]; roll[cid] = (roll[cid] || 100) + 1;
    const mobile = String(7000000000 + n);
    const pu = run("INSERT INTO users(name, mobile, password_hash, role, status) VALUES (?,?,?, 'parent', 'active')", `Parent ${n}`, mobile, hash).lastInsertRowid;
    const su = run("INSERT INTO users(name, email, password_hash, role, status) VALUES (?,?,?, 'student', 'active')", `Student ${n}`, `ldst${i + 1}@students.local`, hash).lastInsertRowid;
    const sid = run("INSERT INTO students(admission_no, name, mobile, class_id, roll_no, user_id, guardian_name) VALUES (?,?,?,?,?,?,?)", `LD${String(n).padStart(6, '0')}`, `Load Student ${n}`, mobile, cid, roll[cid], su, `Parent ${n}`).lastInsertRowid;
    run('INSERT INTO parent_students(parent_user_id, student_id) VALUES (?,?)', pu, sid);
    for (let d = 0; d < DAYS; d++) { const dt = addDays(today, -d); const dow = new Date(`${dt}T00:00:00Z`).getUTCDay(); if (dow === 0) continue; run('INSERT OR IGNORE INTO attendance(student_id, class_id, date, status, marked_by) VALUES (?,?,?,?,?)', sid, cid, dt, (n + d) % 13 === 0 ? 'A' : 'P', teachers[0]); }
    const iid = run("INSERT INTO invoices(invoice_no, student_id, structure_id, description, amount, due_date, status) VALUES (?,?,?, 'Tuition fee', 12000, date('now','-10 day'), ?)", `LI-${++inv}`, sid, struct[ci], i % 3 === 0 ? 'unpaid' : 'partial').lastInsertRowid;
    if (i % 3) run("INSERT INTO payments(receipt_no, invoice_id, student_id, amount, method, collected_by, paid_at) VALUES (?,?,?,6000,'cash',?, datetime('now', ?))", `LR-${++pay}`, iid, sid, teachers[0], `-${i % 20} day`);
    for (const s of subjects) run('INSERT OR IGNORE INTO marks(exam_id, student_id, subject_id, marks, entered_by) VALUES (?,?,?,?,?)', exams[ci], sid, s, 35 + ((n * s) % 60), teachers[0]);
    run("INSERT INTO notifications(user_id, title, body, kind) VALUES (?, 'Welcome', 'Load test notification', 'info')", pu);
  }
  for (let i = 0; i < 20000; i++) run("INSERT INTO audit_log(user_id, user_name, action, entity, entity_id, ip, created_at) VALUES (1,'School Admin','update','student',?, '10.0.0.1', datetime('now', ?))", String(i), `-${i % 4000} minute`);
})();
db.exec('ANALYZE');
const c = (t) => get(`SELECT COUNT(*) n FROM ${t}`).n;
console.log(`load data ready in ${((Date.now() - t0) / 1000).toFixed(1)}s: ${c('students')} students, ${c('users')} users, ${c('attendance')} attendance rows, ${c('invoices')} invoices, ${c('payments')} payments, ${c('marks')} marks, ${c('audit_log')} audit rows`);
