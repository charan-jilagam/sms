// VIDYORA additions: fee plans, concessions, reminders, dues. Run with `npm test`.
process.env.DB_PATH = ':memory:';
process.env.ENABLE_CRON = '0';
process.env.NODE_ENV = 'test';
process.env.UPLOAD_DIR = (await import('node:fs')).mkdtempSync((await import('node:path')).join((await import('node:os')).tmpdir(), 'vidyora-uploads-'));

import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';

const { migrate } = await import('../src/db/migrate.js');
const { db, get, all, run } = await import('../src/db/index.js');
const { seedDemo } = await import('../src/db/seed.js');
const { createApp } = await import('../src/app.js');

let server, base;
const tokens = {};
async function api(method, path, token, body, headers = {}) {
  const res = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await res.json(); } catch { /* not json */ }
  return { status: res.status, data };
}
const dayOffset = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

before(async () => {
  migrate({ quiet: true });
  db.transaction(seedDemo)();
  server = createApp().listen(0); await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
  for (const [k, id, pw] of [['admin', 'admin@school.test', 'Admin@123'], ['ct', 'anita@school.test', 'Teacher@123'], ['ct2', 'rahul@school.test', 'Teacher@123'], ['sub', 'meera@school.test', 'Teacher@123'],
    ['finance', 'finance@school.test', 'Finance@123'], ['parent', '9000000001', 'Parent@123']]) {
    const r = await api('POST', '/api/auth/login', null, { identifier: id, password: pw });
    assert.equal(r.status, 200, `login ${k}: ${JSON.stringify(r.data)}`); tokens[k] = r.data.token;
  }
});
after(() => server.close());

test('fees: monthly and term-wise plans create one invoice per instalment, safely repeatable', async () => {
  const cls = (await api('POST', '/api/classes', tokens.admin, { name: 'Nursery', section: 'A', capacity: 30 })).data;
  assert.ok(cls?.id, JSON.stringify(cls));
  const st = await api('POST', '/api/students', tokens.admin, { name: 'Tiny Tot', mobile: '9811100001', class_id: cls.id });
  assert.equal(st.status, 201, JSON.stringify(st.data));
  const f = await api('POST', '/api/fees/structures', tokens.admin, { class_id: cls.id, name: 'Tuition', amount: 1500, due_date: dayOffset(-40), frequency: 'monthly', periods: 3 });
  assert.equal(f.status, 201, JSON.stringify(f.data));
  const g = await api('POST', `/api/fees/structures/${f.data.id}/generate`, tokens.admin, {});
  assert.equal(g.data.created, 3);
  const again = await api('POST', `/api/fees/structures/${f.data.id}/generate`, tokens.admin, {});
  assert.equal(again.data.created, 0, 'running generate twice must not double-bill');
  const inv = all('SELECT * FROM invoices WHERE student_id = ? ORDER BY due_date', st.data.id);
  assert.equal(inv.length, 3);
  assert.equal(new Set(inv.map((i) => i.period_label)).size, 3);

  const t = await api('POST', '/api/fees/structures/bulk', tokens.admin, { class_names: ['Nursery'], name: 'Term fee', amount: 6000, due_date: dayOffset(10), frequency: 'termly' });
  assert.equal(t.status, 201, JSON.stringify(t.data));
  const gt = await api('POST', `/api/fees/structures/${t.data.ids[0]}/generate`, tokens.admin, { upto: 2 });
  assert.equal(gt.data.created, 2);
  const labels = all("SELECT period_label FROM invoices WHERE student_id = ? AND period_label LIKE 'Term%' ORDER BY period_label", st.data.id).map((x) => x.period_label);
  assert.deepEqual(labels, ['Term 1', 'Term 2']);

  const lock = await api('PUT', `/api/fees/structures/${f.data.id}`, tokens.admin, { frequency: 'termly' });
  assert.equal(lock.status, 409, 'frequency cannot change once invoices exist');
  globalThis.__kid = st.data.id;
});

test('fees: concessions discount open invoices and can be removed again', async () => {
  const sid = globalThis.__kid;
  const c = await api('POST', '/api/fees/concessions', tokens.finance, { student_id: sid, fee_head: 'Tuition', kind: 'percent', value: 20, reason: 'Sibling' });
  assert.equal(c.status, 201, JSON.stringify(c.data));
  assert.equal(c.data.invoices_updated, 3);
  const inv = all("SELECT * FROM invoices WHERE student_id = ? AND period_label LIKE '20%'", sid);
  assert.ok(inv.every((i) => i.discount === 300 && i.concession_amount === 300));
  const bal = get('SELECT balance FROM v_invoice_balance WHERE invoice_id = ?', inv[0].id).balance;
  assert.equal(bal, 1200);
  const manual = await api('PUT', `/api/fees/invoices/${inv[0].id}/discount`, tokens.admin, { discount: 100 });
  assert.equal(manual.status, 400, 'cannot undercut the concession part by hand');
  await api('DELETE', `/api/fees/concessions/${c.data.id}`, tokens.admin);
  assert.equal(get('SELECT balance FROM v_invoice_balance WHERE invoice_id = ?', inv[0].id).balance, 1500);
  assert.equal((await api('POST', '/api/fees/concessions', tokens.parent, { student_id: sid, kind: 'flat', value: 5, reason: 'x' })).status, 403);
});

test('fees: offline payment, receipt with words and source, consolidated dues, transactions', async () => {
  const sid = globalThis.__kid;
  const inv = get("SELECT id FROM invoices WHERE student_id = ? AND period_label LIKE '20%' ORDER BY due_date LIMIT 1", sid);
  const pay = await api('POST', '/api/fees/pay', tokens.finance, { invoice_id: inv.id, amount: 1000, method: 'cash', paid_on: dayOffset(-1), note: 'Paid at counter' });
  assert.equal(pay.status, 201, JSON.stringify(pay.data));
  assert.equal((await api('POST', '/api/fees/pay', tokens.finance, { invoice_id: inv.id, amount: 10, method: 'cash', paid_on: dayOffset(3) })).status, 400);
  const rc = await api('GET', `/api/fees/receipt/${pay.data.payment.id}`, tokens.admin);
  assert.equal(rc.data.amount_in_words, 'Rupees One Thousand Only');
  assert.equal(rc.data.payment.source, 'counter');
  assert.equal(rc.data.status_label, 'PART PAYMENT');
  assert.ok(rc.data.brand?.name);
  assert.ok(rc.data.payment.paid_at.startsWith(dayOffset(-1)));

  const dues = await api('GET', '/api/fees/dues?only=overdue', tokens.admin);
  const mine = dues.data.rows.find((x) => x.student_id === sid);
  assert.ok(mine && mine.overdue > 0 && mine.paid === 1000);
  assert.equal(dues.data.totals.students_overdue, dues.data.rows.length);
  const tx = await api('GET', '/api/fees/transactions?source=counter', tokens.admin);
  assert.ok(tx.data.rows.some((x) => x.ref === pay.data.payment.receipt_no));
  assert.equal((await api('GET', '/api/fees/transactions', tokens.parent)).status, 403);
});

test('fees: reminders - management any class, class teacher only their own, throttled', async () => {
  const sid = globalThis.__kid;
  const r1 = await api('POST', '/api/fees/remind', tokens.admin, { student_id: sid });
  assert.equal(r1.status, 200); assert.equal(r1.data.sent, 1, JSON.stringify(r1.data));
  assert.ok(get("SELECT 1 x FROM outbox WHERE channel='sms' AND body LIKE '%pending since%'"), 'an SMS was queued: ' + JSON.stringify(all('SELECT channel,to_addr,substr(body,1,60) b FROM outbox ORDER BY id DESC LIMIT 3')));
  const r2 = await api('POST', '/api/fees/remind', tokens.admin, { student_id: sid });
  assert.equal(r2.data.sent, 0); assert.match(r2.data.results[0].reason, /Already reminded/);
  const r3 = await api('POST', '/api/fees/remind', tokens.admin, { student_id: sid, force: true });
  assert.equal(r3.data.sent, 1);

  // a class teacher can remind parents of their own class only
  const own = get("SELECT s.id, s.class_id FROM students s JOIN classes c ON c.id = s.class_id JOIN users u ON u.id = c.class_teacher_id WHERE u.email = 'anita@school.test' AND s.status='active' LIMIT 1");
  const inv = get('SELECT id FROM invoices WHERE student_id = ? LIMIT 1', own.id);
  if (!inv) run("INSERT INTO invoices(invoice_no, student_id, description, amount, due_date) VALUES ('INV-T1', ?, 'Late', 500, date('now','-30 day'))", own.id);
  else run("UPDATE invoices SET status='unpaid', due_date = date('now','-30 day') WHERE id = ?", inv.id);
  const ok = await api('POST', '/api/fees/remind', tokens.ct, { student_id: own.id });
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
  const no = await api('POST', '/api/fees/remind', tokens.ct, { student_id: sid });
  assert.equal(no.status, 403);
  assert.equal((await api('POST', '/api/fees/remind', tokens.sub, { student_id: own.id })).status, 403, 'a subject teacher is not a class teacher');
  assert.equal((await api('POST', '/api/fees/remind', tokens.parent, { student_id: own.id })).status, 403);
  const dues = await api('GET', '/api/fees/dues', tokens.ct);
  assert.ok(dues.data.rows.every((x) => x.class_id === own.class_id), 'class teacher sees only their class');
  const hist = await api('GET', '/api/fees/reminders', tokens.admin);
  assert.ok(hist.data.rows.length >= 3);
});

// ================================================================ HR: shifts, face punches (fake FRS), late alert, leave/LOP, payroll
const http = (await import('node:http')).default;
const { localParts } = await import('../src/utils/tz.js');   // dynamic: static imports would load the DB config before DB_PATH is set

let frsServer, frsBase;
after(() => { frsServer?.closeAllConnections?.(); frsServer?.close(); }); const frsState = { faces: [], gallery_empty: false, calls: 0, lastKey: null, enrolled: [] };
async function startFakeFrs() {
  frsServer = http.createServer((req, res) => {
    const chunks = []; req.on('data', (c) => chunks.push(c)); req.on('end', () => {
      frsState.lastKey = req.headers['x-api-key']; res.setHeader('Content-Type', 'application/json');
      if (req.url.startsWith('/api/health')) return res.end(JSON.stringify({ status: 'ok' }));
      if (req.url.startsWith('/api/recognize')) { frsState.calls++; return res.end(JSON.stringify({ faces: frsState.faces, gallery_empty: frsState.gallery_empty })); }
      if (req.url.startsWith('/api/persons') && req.method === 'GET') return res.end('[]');
      if (req.url.startsWith('/api/persons')) { const body = Buffer.concat(chunks).toString('latin1'); frsState.enrolled.push(/name="person_code"\r\n\r\n([^\r]+)/.exec(body)?.[1]); return res.end(JSON.stringify({ success_count: 2, results: [] })); }
      res.statusCode = 404; res.end('{}');
    });
  });
  await new Promise((r) => frsServer.listen(0, '127.0.0.1', r)); frsBase = `http://127.0.0.1:${frsServer.address().port}`;
}
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('fake-jpeg-body')]);
async function facePunch(token, headers = {}, path = '/api/biometric/punch-face', fields = {}) {
  const fd = new FormData(); fd.append('image', new Blob([JPG], { type: 'image/jpeg' }), 'f.jpg'); for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  const res = await fetch(base + path, { method: 'POST', headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers }, body: fd });
  let data = null; try { data = await res.json(); } catch { /* */ } return { status: res.status, data };
}
const empOf = (email) => get('SELECT e.* FROM employees e JOIN users u ON u.id = e.user_id WHERE u.email = ?', email);
const hhmmNow = () => localParts();

test('biometric setup: admin only, key never returned, URL validated, enrolment proxied with school-safe code', async () => {
  await startFakeFrs();
  assert.equal((await api('GET', '/api/biometric/config', tokens.ct)).status, 403);
  assert.equal((await api('PUT', '/api/biometric/config', tokens.admin, { frs_url: 'ftp://x' })).status, 400);
  assert.equal((await api('PUT', '/api/biometric/config', tokens.admin, { frs_url: 'http://user:pw@host' })).status, 400);
  const cfg = await api('PUT', '/api/biometric/config', tokens.admin, { frs_url: frsBase, api_key: 'super-secret-key', min_similarity: 0.5, campus_lat: 17.7231, campus_lng: 83.3013, campus_radius_m: 250 });
  assert.equal(cfg.status, 200); assert.equal(cfg.data.has_api_key, true);
  assert.ok(!JSON.stringify(cfg.data).includes('super-secret-key'));
  const all_ = await api('GET', '/api/system/settings', tokens.admin);
  assert.ok(!JSON.stringify(all_.data).includes('super-secret-key'), 'secret settings are hidden from the settings API');
  assert.equal((await api('GET', '/api/biometric/status', tokens.admin)).data.reachable, true);

  const anita = empOf('anita@school.test');
  assert.equal(anita.biometric_code, anita.emp_code);
  frsState.faces = [{ person_code: null, similarity: 0.1, is_known: false }];   // each photo shows one new face
  const fd = new FormData(); fd.append('photos', new Blob([JPG], { type: 'image/jpeg' }), 'a.jpg'); fd.append('photos', new Blob([JPG], { type: 'image/jpeg' }), 'b.jpg');
  const en = await fetch(`${base}/api/biometric/enroll/${anita.id}`, { method: 'POST', headers: { Authorization: `Bearer ${tokens.admin}` }, body: fd }).then(async (x) => ({ status: x.status, data: await x.json() }));
  assert.equal(en.status, 201, JSON.stringify(en.data));
  assert.equal(frsState.enrolled[0], anita.biometric_code);
  assert.ok(get('SELECT face_enrolled_at FROM employees WHERE id = ?', anita.id).face_enrolled_at);
  const dup = await api('PUT', `/api/hr/employees/${empOf('rahul@school.test').id}`, tokens.admin, { biometric_code: anita.biometric_code });
  assert.equal(dup.status, 409, 'two staff cannot share a face code');
});

test('face punch: own face only, one face only, IN then OUT, debounced, late alert once per day', async () => {
  const anita = empOf('anita@school.test'); const rahul = empOf('rahul@school.test');
  const known = (e, s = 0.9) => [{ person_code: e.biometric_code, similarity: s, is_known: true, label: e.name }];
  // shift that started 20 minutes ago => a first check-in now is 20 min late
  const nowL = hhmmNow();
  const startMin = nowL.minutes - 20; if (startMin < 0) return;   // only possible in the first 20 min after midnight
  const sh = await api('POST', '/api/hr/shifts', tokens.admin, { name: 'Test shift', start_time: `${String(Math.floor(startMin / 60)).padStart(2, '0')}:${String(startMin % 60).padStart(2, '0')}`, end_time: '23:59', grace_minutes: 5, min_full_minutes: 60, min_half_minutes: 30, work_days: '0,1,2,3,4,5,6' });
  assert.equal(sh.status, 201, JSON.stringify(sh.data));
  await api('PUT', `/api/hr/employees/${anita.id}`, tokens.admin, { shift_id: sh.data.id });

  frsState.faces = known(rahul);
  const wrong = await facePunch(tokens.ct);
  assert.equal(wrong.status, 403, 'a teacher cannot punch with someone else\'s face');
  assert.equal(all('SELECT 1 FROM staff_punches WHERE employee_id = ?', anita.id).length, 0);
  frsState.faces = [...known(anita), ...known(rahul)];
  assert.equal((await facePunch(tokens.ct)).status, 400, 'two faces rejected');
  frsState.faces = [{ person_code: null, similarity: 0.2, is_known: false }];
  assert.equal((await facePunch(tokens.ct)).status, 404);
  frsState.faces = []; assert.equal((await facePunch(tokens.ct)).status, 400);
  assert.equal((await facePunch(tokens.parent)).status, 403, 'parents cannot punch');

  frsState.faces = known(anita);
  const p1 = await facePunch(tokens.ct, {}, '/api/biometric/punch-face', { lat: '17.7232', lng: '83.3014' });
  assert.equal(p1.status, 201, JSON.stringify(p1.data));
  assert.equal(p1.data.kind, 'in'); assert.equal(p1.data.late, true); assert.ok(p1.data.late_minutes >= 19);
  assert.equal(p1.data.outside_campus, false);
  assert.equal(frsState.lastKey, 'super-secret-key', 'server adds the FRS key; the browser never had it');
  const again = await facePunch(tokens.ct);
  assert.equal(again.status, 200); assert.equal(again.data.ignored, true, 'a second scan within a minute is ignored');

  const alerts = await api('GET', '/api/hr/alerts', tokens.admin);
  assert.equal(alerts.data.rows.filter((a) => a.employee_id === anita.id).length, 1);
  assert.match(alerts.data.rows[0].message, /min late/);
  assert.equal((await api('GET', '/api/hr/alerts', tokens.ct)).status, 403);
  assert.ok(get("SELECT 1 x FROM notifications WHERE title = 'Late arrival'"), 'admin gets an in-app notification too');

  // second punch (pretend a minute passed by editing the first punch into the past) => OUT
  run("UPDATE staff_punches SET punched_at = datetime(punched_at, '-10 minutes') WHERE employee_id = ?", anita.id);
  const p2 = await facePunch(tokens.ct);
  assert.equal(p2.data.kind, 'out');
  const day = get('SELECT * FROM staff_attendance WHERE employee_id = ? AND date = ?', anita.id, nowL.date);
  assert.ok(day.first_in && day.last_out && day.worked_minutes >= 9, JSON.stringify(day));
  const mine = await api('GET', '/api/hr/my/attendance', tokens.ct);
  assert.equal(mine.data.today.punches.length, 2); assert.equal(mine.data.today.state, 'out');
  // a manual correction is never overwritten by later punches
  await api('POST', '/api/hr/attendance', tokens.admin, { date: nowL.date, records: [{ employee_id: anita.id, status: 'H' }] });
  run("UPDATE staff_punches SET punched_at = datetime(punched_at, '-10 minutes') WHERE employee_id = ?", anita.id);
  await facePunch(tokens.ct);
  assert.equal(get('SELECT status, source FROM staff_attendance WHERE employee_id = ? AND date = ?', anita.id, nowL.date).source, 'manual');
});

test('device routes: key required, push punch with time, kiosk face punch, live board', async () => {
  const noKey = await api('POST', '/api/biometric/device/punch', null, { emp_code: 'EMP-0001' });
  assert.ok([400, 401].includes(noKey.status));
  const k = await api('POST', '/api/biometric/device-key/rotate', tokens.admin); assert.equal(k.status, 200); const key = k.data.device_key;
  assert.equal((await api('POST', '/api/biometric/device/punch', null, { emp_code: 'x' }, { 'X-Device-Key': 'wrong', 'X-School': 'main' })).status, 401);
  const rahul = empOf('rahul@school.test'); const yesterday = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
  const a = await api('POST', '/api/biometric/device/punch', null, { emp_code: rahul.emp_code, timestamp: `${yesterday} 08:00:00` }, { 'X-Device-Key': key, 'X-School': 'main' });
  assert.equal(a.status, 201, JSON.stringify(a.data)); assert.equal(a.data.kind, 'in'); assert.equal(a.data.late, false, 'backfilled punches never raise a pop-up');
  const b = await api('POST', '/api/biometric/device/punch', null, { emp_code: rahul.emp_code, timestamp: `${yesterday} 15:00:00` }, { 'X-Device-Key': key, 'X-School': 'main' });
  assert.equal(b.data.kind, 'out'); assert.equal(b.data.worked_minutes, 420);
  assert.equal(get('SELECT status FROM staff_attendance WHERE employee_id = ? AND date = ?', rahul.id, yesterday).status, 'P');
  assert.equal((await api('POST', '/api/biometric/device/punch', null, { emp_code: rahul.emp_code, timestamp: '2999-01-01 08:00:00' }, { 'X-Device-Key': key, 'X-School': 'main' })).status, 400, 'future timestamps rejected');

  frsState.faces = [{ person_code: rahul.biometric_code, similarity: 0.8, is_known: true }];
  const kiosk = await facePunch(null, { 'X-Device-Key': key, 'X-School': 'main' }, '/api/biometric/device/punch-face');
  assert.equal(kiosk.status, 201, JSON.stringify(kiosk.data)); assert.equal(kiosk.data.employee.emp_code, rahul.emp_code);

  const live = await api('GET', '/api/hr/live', tokens.admin);
  assert.equal(live.status, 200); assert.ok(live.data.campus.radius_m === 250);
  assert.ok(live.data.rows.some((x) => x.employee_id === rahul.id && x.state === 'in'));
  assert.equal((await api('GET', '/api/hr/live', tokens.ct)).status, 403);

  // finalize: yesterday's missed-out for others becomes Absent, rahul stays P
  run("DELETE FROM staff_attendance WHERE date = ? AND source <> 'biometric'", yesterday);   // drop the demo data's hand-marked rows for that day
  const fin = await api('POST', '/api/hr/attendance/finalize', tokens.admin, { date: yesterday });
  assert.equal(fin.status, 200); assert.equal(fin.data.skipped, false);
  assert.equal(get('SELECT status FROM staff_attendance WHERE employee_id = ? AND date = ?', empOf('meera@school.test').id, yesterday).status, new Date(`${yesterday}T00:00:00Z`).getUTCDay() === 0 ? undefined : 'A');
});

test('leave policy: half day, paid quota then Loss of Pay, balance, payroll deduction', async () => {
  const meera = empOf('meera@school.test');
  await api('PUT', '/api/hr/leave-policy/casual', tokens.admin, { annual_quota: 1 });
  const month = '2031-03';   // far-future month so nothing else interferes (Mon 3 Mar 2031 ...)
  run('UPDATE employees SET basic_salary = 26000, allowances = 0, deductions = 0 WHERE id = ?', meera.id);
  const half = await api('POST', '/api/hr/leaves', tokens.sub, { leave_type: 'casual', from_date: '2031-03-04', to_date: '2031-03-04', day_part: 'first_half', reason: 'Appointment' });
  assert.equal(half.status, 201, JSON.stringify(half.data)); assert.equal(half.data.days, 0.5); assert.equal(half.data.projected_lop_days, 0);
  assert.equal((await api('POST', '/api/hr/leaves', tokens.sub, { leave_type: 'casual', from_date: '2031-03-04', to_date: '2031-03-05', day_part: 'first_half' })).status, 400, 'half day is a single date');
  assert.equal((await api('POST', '/api/hr/leaves', tokens.sub, { leave_type: 'casual', from_date: '2031-03-04', to_date: '2031-03-04' })).status, 409, 'overlaps the half day');
  const full = await api('POST', '/api/hr/leaves', tokens.sub, { leave_type: 'casual', from_date: '2031-03-10', to_date: '2031-03-12', reason: 'Family' });
  assert.equal(full.data.days, 3);
  const sun = await api('POST', '/api/hr/leaves/preview', tokens.sub, { leave_type: 'casual', from_date: '2031-03-09', to_date: '2031-03-09' });
  assert.equal(sun.status, 400, 'a Sunday is not a working day');
  assert.equal((await api('POST', `/api/hr/leaves/${half.data.id}/decide`, tokens.sub, { decision: 'approved' })).status, 403);
  const d1 = await api('POST', `/api/hr/leaves/${half.data.id}/decide`, tokens.admin, { decision: 'approved' });
  assert.equal(d1.data.lop_days, 0);
  const d2 = await api('POST', `/api/hr/leaves/${full.data.id}/decide`, tokens.admin, { decision: 'approved' });
  assert.equal(d2.data.days, 3); assert.equal(d2.data.lop_days, 2.5, '1 paid day in the quota (0.5 used), the rest is Loss of Pay');
  assert.equal(get("SELECT COUNT(*) n FROM staff_attendance WHERE employee_id = ? AND status = 'L' AND date BETWEEN '2031-03-10' AND '2031-03-12'", meera.id).n, 3);
  const bal = await api('GET', '/api/hr/leave-balance?on=2031-03-15', tokens.sub);
  assert.equal(bal.data.types.find((t) => t.code === 'casual').remaining, 0);
  assert.equal(bal.data.types.find((t) => t.code === 'casual').lop_days, 2.5);

  // some attendance exists in the month so absences count; payroll = LOP only here
  run("INSERT INTO staff_attendance(employee_id, date, status, source) VALUES (?, '2031-03-03', 'P', 'manual')", meera.id);
  const pr = await api('POST', '/api/hr/payroll/runs', tokens.admin, { month });
  assert.equal(pr.status, 201, JSON.stringify(pr.data));
  const slip = get('SELECT * FROM payslips WHERE run_id = ? AND employee_id = ?', pr.data.id, meera.id);
  assert.equal(slip.lop_days, 2.5);
  const wd = slip.working_days; assert.equal(wd, 26, 'March 2031 has 26 Mon-Sat days');
  assert.equal(slip.leave_deduction, 2500, '26000 / 26 * 2.5');
  assert.equal(slip.net, 23500);
});

test('payroll: absences, half days and the late-marks rule feed loss of pay', async () => {
  const rahul = empOf('rahul@school.test');
  run('UPDATE employees SET basic_salary = 31200, allowances = 0, deductions = 0 WHERE id = ?', rahul.id);
  await api('PUT', '/api/system/settings', tokens.admin, { late_marks_for_half_day: 3 });
  const rows = [['2031-04-01', 'A', 0], ['2031-04-02', 'H', 0], ['2031-04-03', 'P', 20], ['2031-04-04', 'P', 20], ['2031-04-05', 'P', 20], ['2031-04-07', 'P', 0]];
  for (const [d, s, late] of rows) run("INSERT INTO staff_attendance(employee_id, date, status, source, late_minutes) VALUES (?,?,?, 'biometric', ?)", rahul.id, d, s, late);
  const pr = await api('POST', '/api/hr/payroll/runs', tokens.admin, { month: '2031-04' });
  const slip = get('SELECT * FROM payslips WHERE run_id = ? AND employee_id = ?', pr.data.id, rahul.id);
  assert.equal(slip.late_marks, 3);
  assert.equal(slip.lop_days, 2, '1 absent + 0.5 half day + 0.5 for 3 late marks');
  assert.equal(slip.leave_deduction, money2(31200 / slip.working_days * 2));
});
const money2 = (n) => Math.round(n * 100) / 100;

test('shifts and HR letters', async () => {
  assert.equal((await api('POST', '/api/hr/shifts', tokens.admin, { name: 'Bad', start_time: '10:00', end_time: '09:00' })).status, 400);
  assert.equal((await api('POST', '/api/hr/shifts', tokens.admin, { name: 'Bad2', start_time: '09:00', end_time: '15:00', min_full_minutes: 100, min_half_minutes: 200 })).status, 400);
  assert.equal((await api('DELETE', `/api/hr/shifts/${get('SELECT id FROM staff_shifts WHERE is_default = 1').id}`, tokens.admin)).status, 409);
  const emp = empOf('suresh@school.test');
  const draft = await api('POST', '/api/hr/documents/draft', tokens.admin, { employee_id: emp.id, kind: 'offer', join_date: '2026-06-01', probation_months: 6, accept_by: '2026-05-20' });
  assert.equal(draft.status, 200); assert.match(draft.data.body, /Suresh Rao/); assert.match(draft.data.body, /probation/);
  const doc = await api('POST', '/api/hr/documents', tokens.admin, { employee_id: emp.id, kind: 'offer', join_date: '2026-06-01', body: `${draft.data.body}\n\nPS: edited` });
  assert.equal(doc.status, 201);
  const rel = await api('POST', '/api/hr/documents', tokens.admin, { employee_id: emp.id, kind: 'relieving', last_working_day: '2026-12-31' });
  assert.equal(rel.status, 201);
  const full = await api('GET', `/api/hr/documents/${doc.data.id}`, tokens.admin);
  assert.match(full.data.doc.ref_no, /^OFR-/); assert.match(full.data.doc.body, /PS: edited/); assert.ok(full.data.brand.name);
  assert.equal((await api('GET', `/api/hr/documents/${doc.data.id}`, tokens.ct)).status, 403, 'another teacher cannot read it');
  assert.equal((await api('POST', '/api/hr/documents', tokens.admin, { employee_id: emp.id, kind: 'relieving' })).status, 400);
  assert.equal((await api('POST', '/api/hr/documents', tokens.ct, { employee_id: emp.id, kind: 'offer', join_date: '2026-06-01' })).status, 403);
});
