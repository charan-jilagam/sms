// VIDYORA: multi-school, branches, logo, student care, uniforms, activities, lesson plans, question papers, posters.
process.env.DB_PATH = ':memory:';
process.env.ENABLE_CRON = '0';
process.env.NODE_ENV = 'test';
process.env.PLATFORM_ADMIN_EMAIL = 'owner@vidyora.test';
process.env.PLATFORM_ADMIN_PASSWORD = 'Owner@12345';
process.env.UPLOAD_DIR = (await import('node:fs')).mkdtempSync((await import('node:path')).join((await import('node:os')).tmpdir(), 'vidyora2-uploads-'));

import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';

const { migrate } = await import('../src/db/migrate.js');
const { db, get, all, run } = await import('../src/db/index.js');
const { seedDemo } = await import('../src/db/seed.js');
const { createApp } = await import('../src/app.js');

let server, base;
const tokens = {};
async function raw(method, path, token, body, headers = {}) {
  const res = await fetch(base + path, { method, headers: { ...(body && !(body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers }, body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined });
  return res;
}
async function api(method, path, token, body, headers) {
  const res = await raw(method, path, token, body, headers); let data = null; try { data = await res.json(); } catch { /* not json */ }
  return { status: res.status, data };
}
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('pretend-logo-body')]);
const day = (n = 0) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

before(async () => {
  migrate({ quiet: true });
  db.transaction(seedDemo)();
  server = createApp().listen(0); await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
  for (const [k, id, pw] of [['admin', 'admin@school.test', 'Admin@123'], ['ct', 'anita@school.test', 'Teacher@123'], ['sub', 'meera@school.test', 'Teacher@123'], ['finance', 'finance@school.test', 'Finance@123'], ['parent', '9000000001', 'Parent@123']]) {
    const r = await api('POST', '/api/auth/login', null, { identifier: id, password: pw });
    assert.equal(r.status, 200, `login ${k}: ${JSON.stringify(r.data)}`); tokens[k] = r.data.token;
  }
});
after(() => server.close());

// ================================================================== multi-school
test('group of schools: owner creates a school, data and logins are isolated, logo per school', async () => {
  const ownerLogin = await api('POST', '/api/auth/login', null, { identifier: 'owner@vidyora.test', password: 'Owner@12345' });
  assert.equal(ownerLogin.status, 200, JSON.stringify(ownerLogin.data)); assert.ok(ownerLogin.data.user.platform || ownerLogin.data.platform || ownerLogin.data.user.role);
  const owner = ownerLogin.data.token;
  assert.equal((await api('GET', '/api/platform/schools', tokens.admin)).status, 403, 'a school admin is not the group owner');
  assert.equal((await api('POST', '/api/platform/schools', owner, { code: 'Bad Code!', name: 'X', admin_email: 'a@b.co' })).status, 400);
  const mk = await api('POST', '/api/platform/schools', owner, { code: 'bsem', name: 'Blooming Star English Medium School', admin_name: 'BSEM Admin', admin_email: 'admin@bsem.test', admin_password: 'Bsem@12345' });
  assert.equal(mk.status, 201, JSON.stringify(mk.data));
  assert.equal((await api('POST', '/api/platform/schools', owner, { code: 'bsem', name: 'Dup', admin_email: 'x@y.co' })).status, 409);

  // two schools are active: a login must name its school
  const ambiguous = await api('POST', '/api/auth/login', null, { identifier: 'admin@bsem.test', password: 'Bsem@12345' });
  assert.ok([400, 404].includes(ambiguous.status), `ambiguous ${ambiguous.status}`);
  const li = await api('POST', '/api/auth/login', null, { identifier: 'admin@bsem.test', password: 'Bsem@12345', school: 'bsem' });
  assert.equal(li.status, 200, JSON.stringify(li.data)); assert.equal(li.data.school.code, 'bsem');
  let bt = li.data.token;
  if (li.data.user.must_change_password) {
    const ch = await api('POST', '/api/auth/change-password', bt, { current_password: 'Bsem@12345', new_password: 'Bsem@67890' }); assert.equal(ch.status, 200, JSON.stringify(ch.data)); bt = ch.data.token || (await api('POST', '/api/auth/login', null, { identifier: 'admin@bsem.test', password: 'Bsem@67890', school: 'bsem' })).data.token;
  }
  tokens.bsem = bt;
  // the same e-mail does not exist in the other school
  assert.equal((await api('POST', '/api/auth/login', null, { identifier: 'admin@bsem.test', password: 'Bsem@67890', school: 'main' })).status, 401);

  // data isolation
  const st = await api('POST', '/api/students', bt, { name: 'Bsem Child', mobile: '9822200001' });
  assert.equal(st.status, 201, JSON.stringify(st.data));
  const mine = await api('GET', '/api/students', bt); assert.equal(mine.data.rows.length, 1);
  const main = await api('GET', '/api/students', tokens.admin); assert.ok(main.data.rows.length > 1 && !main.data.rows.some((x) => x.name === 'Bsem Child'));
  assert.equal((await api('GET', `/api/students/${Math.max(...main.data.rows.map((x) => x.id))}`, bt)).status, 404, 'a school cannot open another school\'s student id');

  // logo is per school
  const fd = new FormData(); fd.append('logo', new Blob([PNG], { type: 'image/png' }), 'logo.png');
  const up = await api('POST', '/api/system/logo', bt, fd); assert.ok([200, 201].includes(up.status), JSON.stringify(up.data));
  const logo = await raw('GET', '/api/public/logo/bsem'); assert.equal(logo.status, 200); assert.equal(logo.headers.get('content-type'), 'image/png');
  assert.equal((await raw('GET', '/api/public/logo/main')).status, 404, 'the other school has no logo');
  const brand = await api('GET', '/api/public/branding', null, null, { 'X-School': 'bsem' }); assert.match(brand.data.logo_url, /\/logo\/bsem/); assert.equal(brand.data.name, 'Blooming Star English Medium School');
  const bad = new FormData(); bad.append('logo', new Blob([Buffer.from('<svg onload=alert(1)>')], { type: 'image/svg+xml' }), 'x.svg');
  assert.equal((await api('POST', '/api/system/logo', bt, bad)).status, 400, 'only real PNG/JPEG/WEBP accepted');
  assert.equal((await api('POST', '/api/system/logo', tokens.ct, fd)).status, 403);

  // impersonation by the owner, then suspension blocks the school
  const enter = await api('POST', '/api/platform/schools/bsem/enter', owner); assert.equal(enter.status, 200);
  assert.equal((await api('GET', '/api/students', enter.data.token)).data.rows.length, 1);
  assert.equal((await api('PUT', '/api/platform/schools/bsem', owner, { status: 'suspended' })).status, 200);
  assert.ok([401, 403, 404].includes((await api('GET', '/api/students', bt)).status), 'suspended school is locked out');
  await api('PUT', '/api/platform/schools/bsem', owner, { status: 'active' });
  assert.equal((await api('GET', '/api/students', bt)).status, 200);
  const public_ = await api('GET', '/api/public/schools'); assert.ok(public_.data.rows.some((x) => x.code === 'bsem') && !JSON.stringify(public_.data).includes('db_file'));
});

// ================================================================== branches
test('branches: records are scoped to the branch the user works in', async () => {
  const br = await api('POST', '/api/branches', tokens.admin, { name: 'North Campus', code: 'north', address: '1 North Rd' });
  assert.equal(br.status, 201, JSON.stringify(br.data)); const bid = br.data.id;
  assert.equal((await api('POST', '/api/branches', tokens.ct, { name: 'X', code: 'x' })).status, 403);
  const cls = await api('POST', '/api/classes', tokens.admin, { name: '6', section: 'A', branch_id: bid });
  assert.equal(cls.status, 201, 'the same class name can exist in two branches: ' + JSON.stringify(cls.data));
  const stN = await api('POST', '/api/students', tokens.admin, { name: 'North Kid', mobile: '9833300001', class_id: cls.data.id }); assert.equal(stN.status, 201, JSON.stringify(stN.data));
  assert.equal(get('SELECT branch_id FROM students WHERE id = ?', stN.data.id).branch_id, bid, 'a student takes the branch of their class');
  const north = await api('GET', '/api/students', tokens.admin, null, { 'X-Branch-Id': String(bid) });
  assert.deepEqual(north.data.rows.map((x) => x.name), ['North Kid']);
  const all_ = await api('GET', '/api/students', tokens.admin); assert.ok(all_.data.rows.length > 5);
  assert.equal((await api('GET', '/api/students', tokens.admin, null, { 'X-Branch-Id': '9999' })).status, 400);
  const dash = await api('GET', '/api/dashboard', tokens.admin, null, { 'X-Branch-Id': String(bid) }); assert.equal(dash.data.counts.students, 1);
  // a branch-restricted staff login cannot step into another branch
  const rest = await api('POST', '/api/users', tokens.admin, { name: 'North Clerk', email: 'clerk.north@school.test', role: 'finance', password: 'Clerk@1234', branch_id: bid });
  assert.equal(rest.status, 201, JSON.stringify(rest.data));
  const lg = await api('POST', '/api/auth/login', null, { identifier: 'clerk.north@school.test', password: 'Clerk@1234', school: 'main' });
  assert.equal(lg.status, 200, JSON.stringify(lg.data)); const ct = lg.data.token; const own = await api('GET', '/api/students', ct, null, { 'X-Branch-Id': '1' }); assert.equal(own.status, 200, JSON.stringify(own.data));
  assert.deepEqual(own.data.rows.map((x) => x.name), ['North Kid'], 'header cannot widen a restricted user');
  assert.equal((await api('DELETE', `/api/branches/${bid}`, tokens.admin)).status, 409, 'cannot delete a branch with records');
  assert.equal((await api('DELETE', '/api/branches/1', tokens.admin)).status >= 400, true, 'the main campus cannot be deleted');
});

// ================================================================== student care
test('health: class teacher edits, parent reads, others are kept out; growth + camps', async () => {
  const kid = get("SELECT s.id FROM students s JOIN classes c ON c.id = s.class_id JOIN users u ON u.id = c.class_teacher_id WHERE u.email = 'anita@school.test' AND s.status='active' LIMIT 1").id;
  const parentKid = get("SELECT student_id id FROM parent_students ps JOIN users u ON u.id = ps.parent_user_id WHERE u.mobile = '9000000001' LIMIT 1").id;
  const mine = get("SELECT s.id FROM students s JOIN classes c ON c.id = s.class_id JOIN users u ON u.id = c.class_teacher_id WHERE u.email = 'anita@school.test' AND s.id = ?", parentKid);
  assert.equal((await api('PUT', `/api/care/students/${kid}/health`, tokens.ct, { allergies: 'Peanuts', diet: 'veg', doctor_name: 'Dr Rao' })).status, 200);
  assert.equal((await api('PUT', `/api/care/students/${kid}/health`, tokens.ct, { diet: 'junk' })).status, 400);
  assert.equal((await api('PUT', `/api/care/students/${kid}/health`, tokens.sub, { allergies: 'x' })).status, 403, 'subject teacher may not edit');
  assert.equal((await api('GET', `/api/care/students/${kid}`, tokens.finance)).status, 403, 'finance has no access to health');
  const m1 = await api('POST', `/api/care/students/${kid}/measurements`, tokens.ct, { measured_on: day(-30), height_cm: 140, weight_kg: 35 }); assert.equal(m1.status, 201, JSON.stringify(m1.data));
  await api('POST', `/api/care/students/${kid}/measurements`, tokens.ct, { measured_on: day(-1), height_cm: 142 });
  await api('POST', `/api/care/students/${kid}/measurements`, tokens.ct, { measured_on: day(-1), weight_kg: 36 });   // same day: merged, not replaced
  assert.equal((await api('POST', `/api/care/students/${kid}/measurements`, tokens.ct, { measured_on: day(3), height_cm: 100 })).status, 400);
  assert.equal((await api('POST', `/api/care/students/${kid}/measurements`, tokens.ct, { height_cm: 900 })).status, 400);
  const prof = await api('GET', `/api/care/students/${kid}`, tokens.ct);
  assert.equal(prof.data.latest.height_cm, 142); assert.equal(prof.data.latest.weight_kg, 36); assert.equal(prof.data.latest.bmi, 17.9);
  assert.ok(prof.data.flags.some((f) => /Peanuts/.test(f)));
  const camp = await api('POST', '/api/care/camps', tokens.admin, { name: 'Dental camp', camp_date: day(-5), doctor_name: 'Dr Mehta' }); assert.equal(camp.status, 201);
  assert.equal((await api('POST', `/api/care/camps/${camp.data.id}/records`, tokens.ct, { student_id: kid, findings: 'Cavity', follow_up: true, follow_up_date: day(10) })).status, 201);
  assert.equal((await api('POST', '/api/care/camps', tokens.ct, { name: 'x', camp_date: day() })).status, 403);
  assert.equal((await api('GET', `/api/care/students/${kid}`, tokens.parent)).status, mine ? 200 : 403, 'a parent sees only their own child');
  assert.ok((await api('GET', `/api/care/classes/${get('SELECT class_id c FROM students WHERE id = ?', kid).c}`, tokens.ct)).data.rows.some((x) => x.student_id === kid && x.height_cm === 142));
  assert.equal((await api('DELETE', `/api/care/camps/${camp.data.id}`, tokens.admin)).status, 409);
});

// ================================================================== uniforms
test('uniforms: stock, issue creates an invoice, paid-now, return restocks, tracking', async () => {
  const sid = get("SELECT id FROM students WHERE status='active' ORDER BY id LIMIT 1").id;
  const it = await api('POST', '/api/uniforms/items', tokens.finance, { name: 'Blazer', size: 'M', price: 350, stock: 3 }); assert.equal(it.status, 201);
  assert.equal((await api('POST', '/api/uniforms/items', tokens.finance, { name: 'blazer', size: 'M', price: 1 })).status, 409, 'case-insensitive duplicate');
  assert.equal((await api('POST', '/api/uniforms/issue', tokens.finance, { student_id: sid, items: [{ item_id: it.data.id, qty: 4 }] })).status, 409, 'not enough stock');
  const iss = await api('POST', '/api/uniforms/issue', tokens.finance, { student_id: sid, items: [{ item_id: it.data.id, qty: 2 }] });
  assert.equal(iss.status, 201, JSON.stringify(iss.data)); assert.equal(iss.data.total, 700);
  assert.equal(get('SELECT stock FROM uniform_items WHERE id = ?', it.data.id).stock, 1);
  const inv = get('SELECT * FROM invoices WHERE id = ?', iss.data.invoice_id); assert.equal(inv.amount, 700); assert.match(inv.description, /Blazer M x2/);
  const trk = await api('GET', '/api/uniforms/tracking', tokens.admin); assert.equal(trk.data.rows.find((x) => x.student_id === sid).state, 'payment_pending');
  const paid = await api('POST', '/api/uniforms/issue', tokens.finance, { student_id: sid, items: [{ item_id: it.data.id, qty: 1 }], collect: 'paid_now', method: 'cash' });
  assert.equal(paid.status, 201, JSON.stringify(paid.data)); assert.ok(paid.data.receipt_no);
  const ret = await api('POST', `/api/uniforms/issues/${iss.data.issues[0]}/return`, tokens.finance); assert.equal(ret.status, 200);
  assert.equal(get('SELECT status FROM invoices WHERE id = ?', iss.data.invoice_id).status, 'cancelled'); assert.equal(get('SELECT stock FROM uniform_items WHERE id = ?', it.data.id).stock, 2);
  assert.equal((await api('POST', `/api/uniforms/issues/${paid.data.issues[0]}/return`, tokens.finance)).status, 409, 'paid uniform must be refunded first');
  assert.equal((await api('POST', '/api/uniforms/items', tokens.parent, { name: 'x' })).status, 403);
});

// ================================================================== activities
test('activities: student fee through invoices, outsiders have their own dues and receipts', async () => {
  const sk = await api('POST', '/api/activities', tokens.admin, { name: 'Karate', student_fee: 1200, outsider_fee: 1500, schedule: 'Mon/Wed 5pm', capacity: 3 }); assert.equal(sk.status, 201);
  const cr = await api('POST', '/api/activities', tokens.admin, { name: 'Chess', student_fee: 800, outsider_fee: 1000 });
  assert.equal((await api('POST', '/api/activities', tokens.admin, { name: 'karate' })).status, 409);
  const sid = get("SELECT id FROM students WHERE status='active' ORDER BY id LIMIT 1").id;
  const e1 = await api('POST', `/api/activities/${sk.data.id}/enroll`, tokens.finance, { student_id: sid }); assert.equal(e1.status, 201, JSON.stringify(e1.data));
  assert.equal((await api('POST', `/api/activities/${sk.data.id}/enroll`, tokens.finance, { student_id: sid })).status, 409);
  const e2 = await api('POST', `/api/activities/${cr.data.id}/enroll`, tokens.finance, { is_outsider: true, participant_name: 'Ravi Outsider', participant_mobile: '9844400001' }); assert.equal(e2.status, 201);
  assert.equal(get('SELECT monthly_fee FROM activity_enrollments WHERE id = ?', e2.data.id).monthly_fee, 1000, 'outsider fee applied');
  assert.equal((await api('POST', `/api/activities/${cr.data.id}/enroll`, tokens.finance, { is_outsider: true, participant_name: 'Dup', participant_mobile: '9844400001' })).status, 409);
  const month = day().slice(0, 7);
  const g = await api('POST', '/api/activities/dues/generate', tokens.finance, { month }); assert.equal(g.status, 200); assert.equal(g.data.dues, 2); assert.equal(g.data.invoices, 1);
  assert.equal((await api('POST', '/api/activities/dues/generate', tokens.finance, { month })).data.dues, 0, 'idempotent');
  const dues = await api('GET', `/api/activities/dues?month=${month}`, tokens.finance);
  const out = dues.data.rows.find((x) => x.is_outsider); const stu = dues.data.rows.find((x) => !x.is_outsider);
  assert.equal(out.balance, 1000); assert.ok(stu.invoice_no);
  assert.equal((await api('POST', `/api/activities/dues/${stu.id}/pay`, tokens.finance, { amount: 100, method: 'cash' })).status, 400, 'students pay through fees');
  const p1 = await api('POST', `/api/activities/dues/${out.id}/pay`, tokens.finance, { amount: 400, method: 'upi', reference: 'U1' }); assert.equal(p1.status, 201);
  assert.equal((await api('POST', `/api/activities/dues/${out.id}/pay`, tokens.finance, { amount: 700, method: 'cash' })).status, 400, 'over-payment refused');
  await api('POST', `/api/activities/dues/${out.id}/pay`, tokens.finance, { amount: 600, method: 'cash' });
  assert.equal(get('SELECT status FROM activity_dues WHERE id = ?', out.id).status, 'paid');
  const rc = await api('GET', `/api/activities/receipt/${p1.data.payment.id}`, tokens.finance); assert.equal(rc.data.amount_in_words, 'Rupees Four Hundred Only'); assert.equal(rc.data.balance, 600);
  // the school student's activity fee shows in normal fee dues
  const fdues = await api('GET', `/api/fees/invoices?student_id=${sid}`, tokens.admin); assert.ok(fdues.data.rows.some((x) => /Karate fee/.test(x.description)));
  const par = await api('GET', '/api/activities/mine', tokens.parent); assert.equal(par.status, 200);
  assert.equal((await api('POST', '/api/activities', tokens.parent, { name: 'Judo' })).status, 403);
});

// ================================================================== lesson plans
test('lesson plans: only for real timetable slots, teachers plan their own periods', async () => {
  // the demo has no timetable yet: give the subject teacher two periods of one class, and another teacher the next one
  const cs = get(`SELECT cs.class_id, cs.subject_id, cs.teacher_id FROM class_subjects cs JOIN users u ON u.id = cs.teacher_id WHERE u.email = 'meera@school.test' LIMIT 1`);
  const ps = all('SELECT id FROM periods WHERE is_break = 0 ORDER BY seq LIMIT 3');
  const rahulId = get("SELECT id FROM users WHERE email = 'rahul@school.test'").id;
  run('DELETE FROM lesson_plans'); run('DELETE FROM timetable');   // start from an empty timetable (the demo seed fills one)
  run('INSERT INTO timetable(class_id, day, period_id, subject_id, teacher_id) VALUES (?,?,?,?,?)', cs.class_id, 1, ps[0].id, cs.subject_id, cs.teacher_id);
  run('INSERT INTO timetable(class_id, day, period_id, subject_id, teacher_id) VALUES (?,?,?,?,?)', cs.class_id, 1, ps[1].id, cs.subject_id, rahulId);
  const slot = get('SELECT t.* FROM timetable t WHERE t.class_id = ? AND t.day = 1 AND t.period_id = ?', cs.class_id, ps[0].id);
  const dateOf = (dow) => { let d = day(7); while (new Date(`${d}T00:00:00Z`).getUTCDay() !== dow) d = new Date(Date.parse(d) + 864e5).toISOString().slice(0, 10); return d; };
  const when = dateOf(slot.day);
  const ok = await api('PUT', '/api/lessons', tokens.sub, { class_id: slot.class_id, plan_date: when, period_id: slot.period_id, topic: 'Fractions', objectives: 'Add fractions', homework: 'Ex 3' });
  assert.equal(ok.status, 200, JSON.stringify(ok.data)); assert.equal(ok.data.subject_id, slot.subject_id, 'subject comes from the timetable');
  const again = await api('PUT', '/api/lessons', tokens.sub, { class_id: slot.class_id, plan_date: when, period_id: slot.period_id, topic: 'Fractions 2', status: 'in_progress' }); assert.equal(again.data.id, ok.data.id, 'upsert');
  const free = get(`SELECT p.id FROM periods p WHERE p.is_break = 0 AND NOT EXISTS (SELECT 1 FROM timetable t WHERE t.class_id = ? AND t.day = ? AND t.period_id = p.id) LIMIT 1`, slot.class_id, slot.day);
  if (free) assert.equal((await api('PUT', '/api/lessons', tokens.sub, { class_id: slot.class_id, plan_date: when, period_id: free.id, topic: 'x' })).status, 400, 'no timetable entry');
  const other = get(`SELECT t.period_id, t.day FROM timetable t WHERE t.class_id = ? AND t.teacher_id <> ? LIMIT 1`, slot.class_id, slot.teacher_id);
  if (other) assert.equal((await api('PUT', '/api/lessons', tokens.sub, { class_id: slot.class_id, plan_date: dateOf(other.day), period_id: other.period_id, topic: 'steal' })).status, 403, 'not their period');
  assert.equal((await api('PUT', '/api/lessons', tokens.sub, { class_id: slot.class_id, plan_date: dateOf(0), period_id: slot.period_id, topic: 'Sunday' })).status, 400);
  assert.equal((await api('PUT', '/api/lessons', tokens.parent, { class_id: slot.class_id, plan_date: when, period_id: slot.period_id, topic: 'x' })).status, 403);
  const week = await api('GET', `/api/lessons/week?class_id=${slot.class_id}&date=${when}`, tokens.sub);
  const cell = week.data.days.flatMap((d) => d.cells).find((c) => c.plan?.id === ok.data.id); assert.ok(cell && cell.can_edit);
  assert.equal((await api('POST', '/api/lessons/copy-week', tokens.admin, { class_id: slot.class_id, from_date: when, to_date: day(28) })).data.copied, 1);
  const pr = await api('GET', `/api/lessons/print?class_id=${slot.class_id}&from=${when}&to=${when}`, tokens.admin); assert.equal(pr.data.rows.length, 1); assert.ok(pr.data.brand.name);
});

// ================================================================== question papers
test('question papers: bank, auto-generate with a clear shortage error, print with answers, final lock', async () => {
  const subj = get(`SELECT cs.subject_id, cs.class_id FROM class_subjects cs JOIN users u ON u.id = cs.teacher_id WHERE u.email = 'meera@school.test' LIMIT 1`);
  const mkq = (o) => api('POST', '/api/qpapers/questions', tokens.sub, { subject_id: subj.subject_id, class_id: subj.class_id, chapter: 'Ch1', marks: 1, ...o });
  for (let i = 0; i < 4; i++) assert.equal((await mkq({ kind: 'mcq', text: `MCQ ${i}?`, options: ['a', 'b', 'c'], answer: 'a' })).status, 201);
  for (let i = 0; i < 2; i++) await mkq({ kind: 'short', text: `Short ${i}`, marks: 3, difficulty: 'hard' });
  assert.equal((await mkq({ kind: 'mcq', text: 'bad', options: ['only'] })).status, 400);
  assert.equal((await mkq({ kind: 'mcq', text: 'bad', options: ['a', 'b'], answer: 'z' })).status, 400);
  assert.equal((await api('POST', '/api/qpapers/questions', tokens.ct, { subject_id: 999999, kind: 'short', text: 'x', marks: 1 })).status >= 400, true);
  const p = await api('POST', '/api/qpapers', tokens.sub, { title: 'Unit Test 1', exam_name: 'UT1', class_id: subj.class_id, subject_id: subj.subject_id, duration_minutes: 45 }); assert.equal(p.status, 201, JSON.stringify(p.data));
  const short = await api('POST', `/api/qpapers/${p.data.id}/generate`, tokens.sub, { blueprint: [{ section: 'A', kind: 'mcq', count: 9 }] });
  assert.equal(short.status, 400); assert.match(short.data.error, /need 9, the bank has 4/);
  const gen = await api('POST', `/api/qpapers/${p.data.id}/generate`, tokens.sub, { blueprint: [{ section: 'A', kind: 'mcq', count: 4, marks: 1 }, { section: 'B', kind: 'short', count: 2 }] });
  assert.equal(gen.status, 200, JSON.stringify(gen.data)); assert.equal(gen.data.total_marks, 10);
  const ids = all('SELECT question_id FROM question_paper_items WHERE paper_id = ?', p.data.id).map((x) => x.question_id); assert.equal(new Set(ids).size, 6, 'no question repeated');
  const pr = await api('GET', `/api/qpapers/${p.data.id}/print?answers=1`, tokens.sub);
  assert.equal(pr.data.sections.length, 2); assert.equal(pr.data.total_marks, 10); assert.equal(pr.data.sections[0].questions[0].answer, 'a'); assert.ok(pr.data.brand.name);
  assert.equal((await api('GET', `/api/qpapers/${p.data.id}/print`, tokens.sub)).data.sections[0].questions[0].answer, undefined, 'no key unless asked');
  // external paper: typed questions, no bank
  const ext = await api('POST', '/api/qpapers', tokens.sub, { title: 'External', class_id: subj.class_id, subject_id: subj.subject_id });
  assert.equal((await api('PUT', `/api/qpapers/${ext.data.id}/items`, tokens.sub, { items: [{ section: 'A', kind: 'long', text: 'Explain photosynthesis.', marks: 5 }, { section: 'A', kind: 'short', text: 'Define osmosis.', marks: 2 }] })).data.total_marks, 7);
  await api('POST', `/api/qpapers/${ext.data.id}/finalize`, tokens.sub);
  assert.equal((await api('PUT', `/api/qpapers/${ext.data.id}/items`, tokens.sub, { items: [] })).status, 409, 'final papers are locked');
  assert.equal((await api('GET', `/api/qpapers/${p.data.id}`, tokens.ct)).status, 403, 'another teacher cannot open it');
  assert.equal((await api('GET', `/api/qpapers/${p.data.id}`, tokens.admin)).status, 200);
  assert.equal((await api('GET', '/api/qpapers', tokens.parent)).status, 403);
});

// ================================================================== posters
test('posters: school uploads, parents see them, real images only', async () => {
  const a = await api('POST', '/api/announcements', tokens.admin, { kind: 'holiday', title: 'Diwali holiday', start_date: day(5), end_date: day(9), audience: 'parents' }); assert.equal(a.status, 201, JSON.stringify(a.data));
  const fd = () => { const f = new FormData(); f.append('poster', new Blob([PNG], { type: 'image/png' }), 'p.png'); return f; };
  assert.equal((await api('POST', `/api/announcements/${a.data.id}/poster`, tokens.parent, fd())).status, 403);
  assert.equal((await api('POST', `/api/announcements/${a.data.id}/poster`, tokens.admin, fd())).status, 200);
  const bad = new FormData(); bad.append('poster', new Blob([Buffer.from('GIF89a....')], { type: 'image/gif' }), 'x.gif');
  assert.equal((await api('POST', `/api/announcements/${a.data.id}/poster`, tokens.admin, bad)).status, 400);
  const list = await api('GET', '/api/announcements', tokens.parent); const row = list.data.rows.find((x) => x.id === a.data.id); assert.equal(row.has_poster, 1); assert.equal(row.poster_path, undefined, 'storage path never leaves the server');
  const img = await raw('GET', `/api/announcements/${a.data.id}/poster`, tokens.parent); assert.equal(img.status, 200); assert.equal(img.headers.get('content-type'), 'image/png');
  assert.equal((await raw('GET', `/api/announcements/${a.data.id}/poster`)).status, 401);
  const staffOnly = await api('POST', '/api/announcements', tokens.admin, { kind: 'notice', title: 'Staff only', audience: 'staff' });
  await api('POST', `/api/announcements/${staffOnly.data.id}/poster`, tokens.admin, fd());
  assert.equal((await raw('GET', `/api/announcements/${staffOnly.data.id}/poster`, tokens.parent)).status, 403, 'poster follows the audience of the notice');
  const board = await api('GET', '/api/announcements/../posters', tokens.parent).catch(() => null);
  assert.equal((await api('GET', '/api/posters', tokens.parent)).data.rows.some((x) => x.id === a.data.id), true);
  assert.equal((await api('GET', '/api/posters', tokens.parent)).data.rows.some((x) => x.id === staffOnly.data.id), false);
  void board;
});
