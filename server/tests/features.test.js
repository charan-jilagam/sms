// Run with:  npm test   (in-memory SQLite; uploads go to a temp folder, nothing is written to the repo)
process.env.DB_PATH = ':memory:';
process.env.ENABLE_CRON = '0';
process.env.NODE_ENV = 'test';
process.env.UPLOAD_DIR = (await import('node:fs')).mkdtempSync((await import('node:path')).join((await import('node:os')).tmpdir(), 'erp-uploads-'));

import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';

const { migrate } = await import('../src/db/migrate.js');
const { db, get, all, run } = await import('../src/db/index.js');
const { seedDemo } = await import('../src/db/seed.js');
const { createApp } = await import('../src/app.js');

let server, base;
const tokens = {};
async function api(method, path, token, body) {
  const res = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await res.json(); } catch { /* not json */ }
  return { status: res.status, data };
}
async function upload(token, studentId, bytes, type, name) {
  const fd = new FormData();
  fd.append('photo', new Blob([bytes], { type }), name);
  const res = await fetch(`${base}/api/students/${studentId}/photo`, { method: 'POST', headers: token ? { Authorization: `Bearer ${token}` } : {}, body: fd });
  let data = null; try { data = await res.json(); } catch { /* none */ }
  return { status: res.status, data };
}
const daysFromToday = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('pretend-image-body')]);

before(async () => {
  migrate({ quiet: true });
  db.transaction(seedDemo)();
  server = createApp().listen(0); await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
  for (const [k, id, pw] of [['admin', 'admin@school.test', 'Admin@123'], ['ct', 'anita@school.test', 'Teacher@123'], ['sub', 'meera@school.test', 'Teacher@123'],
    ['parent', '9000000001', 'Parent@123']]) {
    const r = await api('POST', '/api/auth/login', null, { identifier: id, password: pw });
    assert.equal(r.status, 200, `login ${k}`); tokens[k] = r.data.token;
  }
});
after(() => server.close());

// ------------------------------------------------------------------ admission sessions
test('admission sessions: validation, duplicate names, enrolment through an open session', async () => {
  const bad = await api('POST', '/api/admissions/sessions', tokens.admin, { name: 'X', starts_on: daysFromToday(5), ends_on: daysFromToday(1) });
  assert.equal(bad.status, 400);
  assert.match(bad.data.error, /End date/);

  const s = await api('POST', '/api/admissions/sessions', tokens.admin, { name: 'Nursery 2027', academic_year: '2027', starts_on: daysFromToday(-2), ends_on: daysFromToday(30), seats: 1, class_id: 1 });
  assert.equal(s.status, 201);
  assert.equal(s.data.phase, 'open');
  assert.equal(s.data.accepting, true);

  const dup = await api('POST', '/api/admissions/sessions', tokens.admin, { name: 'nursery 2027', academic_year: '2027', starts_on: daysFromToday(1), ends_on: daysFromToday(2) });
  assert.equal(dup.status, 400, 'same name in the same year is refused, case-insensitively');

  const one = await api('POST', '/api/students', tokens.admin, { name: 'Session Kid One', mobile: '9777700001', class_id: 1, admission_session_id: s.data.id });
  assert.ok(one.status < 300, JSON.stringify(one.data));
  const two = await api('POST', '/api/students', tokens.admin, { name: 'Session Kid Two', mobile: '9777700002', class_id: 1, admission_session_id: s.data.id });
  assert.equal(two.status, 400);
  assert.match(two.data.error, /full/);

  const list = (await api('GET', '/api/admissions/sessions', tokens.admin)).data.rows.find((r) => r.id === s.data.id);
  assert.equal(list.admitted, 1);
  assert.equal(list.seats_left, 0);
  assert.equal(list.accepting, false);

  const who = await api('GET', `/api/admissions/sessions/${s.data.id}/students`, tokens.admin);
  assert.equal(who.data.rows.length, 1);
  assert.equal(who.data.rows[0].name, 'Session Kid One');

  assert.equal((await api('DELETE', `/api/admissions/sessions/${s.data.id}`, tokens.admin)).status, 400, 'a session with admitted students cannot be deleted');
  assert.equal((await api('PUT', `/api/admissions/sessions/${s.data.id}`, tokens.admin, { name: 'Nursery 2027', academic_year: '2027', starts_on: daysFromToday(-2), ends_on: daysFromToday(30), seats: 0, class_id: 1 })).status, 400, 'seats cannot drop below admitted');
});

test('admission sessions: derived phase blocks enrolment outside the window and when closed; admin only', async () => {
  const past = await api('POST', '/api/admissions/sessions', tokens.admin, { name: 'Late 2026', academic_year: '2026', starts_on: daysFromToday(-60), ends_on: daysFromToday(-10) });
  assert.equal(past.data.phase, 'ended');
  const blocked = await api('POST', '/api/students', tokens.admin, { name: 'Too Late', mobile: '9777700003', class_id: 1, admission_session_id: past.data.id });
  assert.equal(blocked.status, 400);
  assert.match(blocked.data.error, /ended/);

  const future = await api('POST', '/api/admissions/sessions', tokens.admin, { name: 'Next Year', academic_year: '2028', starts_on: daysFromToday(100), ends_on: daysFromToday(200) });
  assert.equal(future.data.phase, 'upcoming');

  const closed = await api('PUT', `/api/admissions/sessions/${future.data.id}`, tokens.admin, { name: 'Next Year', academic_year: '2028', starts_on: daysFromToday(100), ends_on: daysFromToday(200), status: 'closed' });
  assert.equal(closed.data.phase, 'closed');

  assert.equal((await api('GET', '/api/admissions/sessions', tokens.ct)).status, 403, 'teachers cannot see admission sessions');
});

// ------------------------------------------------------------------ student photos + ID card
test('student photos: type checks, size limit, access rules, ID card embedding', async () => {
  const childId = (await api('GET', '/api/students', tokens.parent)).data.rows[0].id;

  assert.equal((await upload(tokens.admin, childId, Buffer.from('not an image'), 'image/png', 'fake.png')).status, 400, 'bytes must match an image signature');
  assert.equal((await upload(tokens.sub, childId, PNG, 'image/png', 'face.png')).status, 403, 'subject teacher cannot change photos');
  assert.equal((await upload(tokens.parent, childId, PNG, 'image/png', 'face.png')).status, 403, 'parents cannot change photos');
  assert.equal((await upload(tokens.admin, childId, Buffer.alloc(2 * 1024 * 1024 + 10, 0x41), 'image/png', 'big.png')).status, 400, 'over 2 MB is refused');

  const ok = await upload(tokens.admin, childId, PNG, 'image/png', 'face.png');
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
  assert.equal(ok.data.has_photo, true);

  const viaParent = await fetch(`${base}/api/students/${childId}/photo`, { headers: { Authorization: `Bearer ${tokens.parent}` } });
  assert.equal(viaParent.status, 200);
  assert.equal(viaParent.headers.get('content-type'), 'image/png');

  const detail = (await api('GET', `/api/students/${childId}`, tokens.admin)).data;
  assert.equal(detail.has_photo, 1);

  const card = (await api('GET', `/api/students/${childId}/idcard`, tokens.admin)).data;
  assert.match(card.student.photo_data, /^data:image\/png;base64,/, 'ID card carries the photo');

  run('UPDATE id_templates SET show_photo = 0');
  assert.equal((await api('GET', `/api/students/${childId}/idcard`, tokens.admin)).data.student.photo_data, null, 'template can hide the photo');
  run('UPDATE id_templates SET show_photo = 1');

  const replaced = await upload(tokens.admin, childId, PNG, 'image/png', 'face2.png');
  assert.equal(replaced.status, 200, 'a second upload replaces the first');
  const files = all("SELECT photo_path FROM students WHERE id = ?", childId);
  assert.match(files[0].photo_path, /^student-photos\/.+\.png$/);

  const del = await api('DELETE', `/api/students/${childId}/photo`, tokens.admin);
  assert.equal(del.data.has_photo, false);
  assert.equal((await fetch(`${base}/api/students/${childId}/photo`, { headers: { Authorization: `Bearer ${tokens.admin}` } })).status, 404);
});

// ------------------------------------------------------------------ e-mail alerts and password reset
test('accounts: creating a user with an e-mail queues a welcome message; admin reset queues a notice', async () => {
  const created = await api('POST', '/api/users', tokens.admin, { name: 'New Teacher', email: 'new.teacher@school.test', role: 'teacher' });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  assert.equal(created.data.emailed, true);
  const welcome = get("SELECT subject, body FROM outbox WHERE to_addr = 'new.teacher@school.test' ORDER BY id DESC LIMIT 1");
  assert.match(welcome.body, /Temporary password: /);

  const reset = await api('POST', `/api/users/${created.data.id}/reset-password`, tokens.admin);
  assert.equal(reset.data.emailed, true);
  const notice = get("SELECT body FROM outbox WHERE to_addr = 'new.teacher@school.test' ORDER BY id DESC LIMIT 1");
  assert.match(notice.body, /reset by the school administrator/);
});

test('password reset: generic answer, single-use and expiring links, confirmation e-mail', async () => {
  const unknown = await api('POST', '/api/auth/forgot-password', null, { email: 'nobody@nowhere.test' });
  assert.equal(unknown.status, 200);
  assert.match(unknown.data.message, /If an account uses that e-mail/);
  assert.equal(get("SELECT COUNT(*) n FROM outbox WHERE to_addr = 'nobody@nowhere.test'").n, 0, 'no mail for unknown addresses');

  assert.equal((await api('POST', '/api/auth/forgot-password', null, { email: 'admin@school.test' })).status, 200);
  const mail = get("SELECT body FROM outbox WHERE to_addr = 'admin@school.test' AND subject LIKE '%Reset%' ORDER BY id DESC LIMIT 1");
  const token = mail.body.match(/reset-password\?token=([A-Za-z0-9_-]+)/)[1];
  assert.match(get("SELECT body FROM outbox WHERE to_addr='admin@school.test' AND subject LIKE '%Reset%' ORDER BY id DESC LIMIT 1").body, /within 30 minutes/);

  assert.equal((await api('POST', '/api/auth/reset-password', null, { token: 'wrong-token', new_password: 'Brand-New-1' })).status, 400);
  assert.equal((await api('POST', '/api/auth/reset-password', null, { token, new_password: 'short' })).status, 400, 'minimum length enforced');

  const ok = await api('POST', '/api/auth/reset-password', null, { token, new_password: 'Brand-New-1' });
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
  assert.equal((await api('POST', '/api/auth/reset-password', null, { token, new_password: 'Another-One-2' })).status, 400, 'a link works once');
  assert.equal((await api('POST', '/api/auth/login', null, { identifier: 'admin@school.test', password: 'Brand-New-1' })).status, 200, 'new password signs in');
  assert.equal((await api('POST', '/api/auth/login', null, { identifier: 'admin@school.test', password: 'Admin@123' })).status, 401, 'old password is gone');
  assert.ok(get("SELECT id FROM outbox WHERE to_addr = 'admin@school.test' AND subject LIKE '%password changed%'"), 'confirmation e-mail queued');

  await api('POST', '/api/auth/forgot-password', null, { email: 'admin@school.test' });
  run("UPDATE password_resets SET expires_at = '2000-01-01 00:00:00' WHERE used_at IS NULL");
  const expiredToken = get("SELECT body FROM outbox WHERE to_addr = 'admin@school.test' AND subject LIKE '%Reset%' ORDER BY id DESC LIMIT 1").body.match(/token=([A-Za-z0-9_-]+)/)[1];
  assert.equal((await api('POST', '/api/auth/reset-password', null, { token: expiredToken, new_password: 'Expired-Try-3' })).status, 400, 'expired links are refused');
});
