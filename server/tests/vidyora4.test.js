// VIDYORA: duplicate faces, face deletion, admission portal, feature switches, costs, announcements.
process.env.DB_PATH = ':memory:';
process.env.ENABLE_CRON = '0';
process.env.NODE_ENV = 'test';
process.env.PLATFORM_ADMIN_EMAIL = 'owner@vidyora.test';
process.env.PLATFORM_ADMIN_PASSWORD = 'Owner@12345';
process.env.UPLOAD_DIR = (await import('node:fs')).mkdtempSync((await import('node:path')).join((await import('node:os')).tmpdir(), 'vidyora4-uploads-'));
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
const http = (await import('node:http')).default;

// A fake face service that keeps a gallery, so duplicates and deletions can be seen.
const KEY = 'test-frs-key-0123456789';
const frs = { people: [], faces: [], nextId: 1, deleted: [] };
const frsServer = http.createServer((req, res) => {
  const chunks = []; req.on('data', (c) => chunks.push(c)); req.on('end', () => {
    res.setHeader('Content-Type', 'application/json');
    if (req.url.startsWith('/api/health')) return res.end('{"status":"ok"}');
    if (req.headers['x-api-key'] !== KEY) { res.statusCode = 401; return res.end('{"detail":"bad key"}'); }
    if (req.url.startsWith('/api/recognize')) return res.end(JSON.stringify({ faces: frs.faces, gallery_empty: !frs.people.length }));
    const del = /^\/api\/persons\/(\d+)$/.exec(req.url);
    if (del && req.method === 'DELETE') { frs.deleted.push(Number(del[1])); frs.people = frs.people.filter((p) => p.id !== Number(del[1])); return res.end('{"ok":true}'); }
    if (req.url.startsWith('/api/persons') && req.method === 'GET') return res.end(JSON.stringify(frs.people));
    if (req.url.startsWith('/api/persons')) {
      const body = Buffer.concat(chunks).toString('latin1'); const code = /name="person_code"\r\n\r\n([^\r]+)/.exec(body)?.[1];
      frs.people.push({ id: frs.nextId++, person_code: code, name: code, embedding_count: 2 });
      return res.end(JSON.stringify({ success_count: 2, results: [] }));
    }
    res.statusCode = 404; res.end('{}');
  });
});
await new Promise((r) => frsServer.listen(0, '127.0.0.1', r));
process.env.FRS_URL = `http://127.0.0.1:${frsServer.address().port}/`;
process.env.FRS_API_KEY = KEY;

const { migrate } = await import('../src/db/migrate.js');
const { db, get } = await import('../src/db/index.js');
const { seedDemo } = await import('../src/db/seed.js');
const { createApp } = await import('../src/app.js');

let server, base; const tok = {};
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('fake-jpeg-body')]);
const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), Buffer.alloc(40)]);
async function call(method, path, token, body, headers = {}) {
  const res = await fetch(base + path, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body && !(body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined });
  let data = null; const ct = res.headers.get('content-type') || ''; try { data = ct.includes('json') ? await res.json() : await res.text(); } catch { /* */ } return { status: res.status, data, headers: res.headers };
}
const photos = (n = 2) => { const fd = new FormData(); for (let i = 0; i < n; i++) fd.append('photos', new Blob([JPG], { type: 'image/jpeg' }), `p${i}.jpg`); return fd; };
const login = async (identifier, password, school = 'main') => (await call('POST', '/api/auth/login', null, { identifier, password, school })).data.token;
before(async () => {
  migrate({ quiet: true }); db.transaction(seedDemo)();
  server = createApp().listen(0); await new Promise((r) => server.once('listening', r)); base = `http://127.0.0.1:${server.address().port}`;
  tok.admin = await login('admin@school.test', 'Admin@123'); tok.anita = await login('anita@school.test', 'Teacher@123'); tok.parent = await login('9000000001', 'Parent@123');
  tok.owner = (await call('POST', '/api/auth/login', null, { identifier: 'owner@vidyora.test', password: 'Owner@12345', school: 'platform' })).data.token;
});
after(() => { server.close(); frsServer.closeAllConnections?.(); frsServer.close(); });
const emp = (email) => get('SELECT e.* FROM employees e JOIN users u ON u.id = e.user_id WHERE u.email = ?', email);

test('duplicate faces are rejected; re-enrolling the same person replaces; admin and teacher can delete', async () => {
  const anita = emp('anita@school.test'); const rahul = emp('rahul@school.test');
  assert.ok(anita && rahul && anita.biometric_code !== rahul.biometric_code);
  frs.faces = [{ person_code: null, similarity: 0.1, is_known: false }];
  const post = (e, t = tok.admin) => fetch(`${base}/api/biometric/enroll/${e.id}`, { method: 'POST', headers: { Authorization: `Bearer ${t}` }, body: photos() }).then(async (x) => ({ status: x.status, data: await x.json() }));
  assert.equal((await post(anita)).status, 201);
  assert.equal(frs.people.length, 1);
  // Rahul tries with a face the service already knows as Anita
  frs.faces = [{ person_code: frs.people[0].person_code, similarity: 0.9, is_known: true }];
  const dup = await post(rahul); assert.equal(dup.status, 409); assert.match(dup.data.error, new RegExp(anita.name));
  assert.equal(frs.people.length, 1, 'nothing was stored for the duplicate'); assert.ok(!get('SELECT face_enrolled_at FROM employees WHERE id = ?', rahul.id).face_enrolled_at);
  // two faces in one photo
  frs.faces = [{ person_code: null, is_known: false, similarity: 0 }, { person_code: null, is_known: false, similarity: 0 }];
  assert.equal((await post(rahul)).status, 400);
  frs.faces = [];
  assert.equal((await post(rahul)).status, 400, 'no face in the picture');
  // Anita again with her own face: replaces
  frs.faces = [{ person_code: frs.people[0].person_code, similarity: 0.95, is_known: true }];
  const again = await post(anita); assert.equal(again.status, 201); assert.equal(again.data.replaced, true); assert.equal(frs.people.length, 1);
  // delete: admin
  assert.equal((await call('DELETE', `/api/biometric/enroll/${anita.id}`, tok.anita)).status, 403, 'a teacher cannot delete someone through the admin route');
  const del = await call('DELETE', `/api/biometric/enroll/${anita.id}`, tok.admin); assert.equal(del.status, 200);
  assert.equal(frs.people.length, 0); assert.ok(!get('SELECT face_enrolled_at FROM employees WHERE id = ?', anita.id).face_enrolled_at);
  // enrol again, then the teacher removes her own
  frs.faces = [{ person_code: null, similarity: 0.1, is_known: false }]; assert.equal((await post(anita)).status, 201);
  assert.equal((await call('DELETE', '/api/biometric/my-face', tok.anita)).status, 200); assert.equal(frs.people.length, 0);
  assert.equal((await call('DELETE', '/api/biometric/my-face', tok.parent)).status, 403);
});

test('monthly attendance carries weekly offs and holidays for the calendar', async () => {
  const m = new Date().toISOString().slice(0, 7);
  const r = await call('GET', `/api/hr/attendance/monthly?month=${m}`, tok.admin); assert.equal(r.status, 200);
  const x = r.data.rows[0]; assert.ok(Array.isArray(x.off_days) && x.off_days.some((d) => d.off === 'weekly')); assert.ok(x.today);
});

test('demo data has a timetable and lesson plans', () => {
  assert.ok(get('SELECT COUNT(*) n FROM timetable').n > 20); assert.ok(get('SELECT COUNT(*) n FROM lesson_plans').n > 20);
});

const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
test('admission portal: public apply, track, pipeline, admit', async () => {
  // admin opens a session for class 1
  const cls = get('SELECT name FROM classes ORDER BY id LIMIT 1');
  const closed = await call('GET', '/api/public/admissions/options', null, null, { 'X-School': 'main' }); assert.equal(closed.status, 200); assert.equal(closed.data.accepting, false);
  const form = { applicant_name: 'Aarav Test', dob: '2020-05-04', gender: 'male', guardian_name: 'Ravi Test', mobile: '9876500011', email: 'ravi@example.com', applying_class: cls.name, session_id: 1 };
  assert.equal((await call('POST', '/api/public/admissions/apply', null, form, { 'X-School': 'main' })).status, 400, 'no open session yet');
  const s = await call('POST', '/api/admissions/sessions', tok.admin, { name: 'Intake 2027', academic_year: '2027', starts_on: day(-1), ends_on: day(30), seats: 5 }); assert.equal(s.status, 201);
  form.session_id = s.data.id;
  const opt = await call('GET', '/api/public/admissions/options', null, null, { 'X-School': 'main' }); assert.equal(opt.data.accepting, true); assert.ok(opt.data.class_names.length);
  assert.equal((await call('POST', '/api/public/admissions/apply', null, { ...form, mobile: '123' }, { 'X-School': 'main' })).status, 400);
  assert.equal((await call('POST', '/api/public/admissions/apply', null, { ...form, website: 'bot.example' }, { 'X-School': 'main' })).data.ref_no, 'APP-0000');
  const fd = new FormData(); for (const [k, v] of Object.entries(form)) fd.append(k, v);
  fd.append('docs', new Blob([Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(30)])], { type: 'application/pdf' }), 'birth.pdf'); fd.append('doc_kinds', 'birth_certificate');
  const ok = await call('POST', '/api/public/admissions/apply', null, fd, { 'X-School': 'main' }); assert.equal(ok.status, 201, JSON.stringify(ok.data)); const ref = ok.data.ref_no; assert.match(ref, /^APP/);
  assert.equal((await call('POST', '/api/public/admissions/apply', null, form, { 'X-School': 'main' })).status, 409, 'same child twice');
  assert.equal((await call('POST', '/api/public/admissions/track', null, { ref_no: ref, mobile: '9000000000' }, { 'X-School': 'main' })).status, 404);
  const tr = await call('POST', '/api/public/admissions/track', null, { ref_no: ref, mobile: '9876500011' }, { 'X-School': 'main' }); assert.equal(tr.status, 200); assert.equal(tr.data.status, 'new');
  assert.ok(!JSON.stringify(tr.data).includes('internal'));
  // office side
  const list = await call('GET', '/api/admissions/applications', tok.admin); const a = list.data.rows.find((x) => x.ref_no === ref); assert.ok(a); assert.equal(a.docs, 1);
  assert.equal((await call('GET', '/api/admissions/applications', tok.parent)).status, 403);
  assert.equal((await call('POST', `/api/admissions/applications/${a.id}/status`, tok.admin, { status: 'bogus' })).status, 400);
  assert.equal((await call('POST', `/api/admissions/applications/${a.id}/status`, tok.admin, { status: 'interview', interview_at: 'tomorrow' })).status, 400);
  assert.equal((await call('POST', `/api/admissions/applications/${a.id}/status`, tok.admin, { status: 'shortlisted' })).status, 200);
  const iv = await call('POST', `/api/admissions/applications/${a.id}/status`, tok.admin, { status: 'interview', interview_at: `${day(3)}T10:30` }); assert.equal(iv.status, 200);
  assert.equal((await call('POST', '/api/public/admissions/track', null, { ref_no: ref, mobile: '9876500011' }, { 'X-School': 'main' })).data.interview_at, `${day(3)}T10:30`);
  assert.ok(get("SELECT COUNT(*) n FROM outbox WHERE body LIKE ?", `%${ref}%`).n >= 1, 'guardian was told');
  const stats = await call('GET', '/api/admissions/applications/stats', tok.admin); assert.equal(stats.status, 200);
  const classId = get('SELECT id FROM classes WHERE name = ? ORDER BY id LIMIT 1', cls.name).id;
  const adm = await call('POST', `/api/admissions/applications/${a.id}/admit`, tok.admin, { class_id: classId }); assert.equal(adm.status, 201, JSON.stringify(adm.data));
  assert.ok(get('SELECT id FROM students WHERE name = ?', 'Aarav Test'));
  assert.equal((await call('POST', `/api/admissions/applications/${a.id}/admit`, tok.admin, { class_id: classId })).status, 400, 'admitted once only');
  assert.equal((await call('DELETE', `/api/admissions/applications/${a.id}`, tok.admin)).status, 400, 'admitted ones are kept');
  assert.equal((await call('POST', '/api/public/admissions/track', null, { ref_no: ref, mobile: '9876500011' }, { 'X-School': 'main' })).data.status, 'admitted');
});

test('feature switches: owner selects screens per school and the school is blocked from the rest', async () => {
  const cat = await call('GET', '/api/platform/features', tok.owner); assert.equal(cat.status, 200); assert.ok(cat.data.catalog.length > 15);
  assert.ok([401, 403].includes((await call('GET', '/api/platform/features', tok.admin)).status), 'school users cannot reach the owner routes');
  const before_ = await call('GET', '/api/system/features', tok.admin); assert.equal(before_.data.enabled.length, cat.data.catalog.length, 'a new school gets everything');
  assert.equal((await call('GET', '/api/lessons/week?class_id=1', tok.admin)).status === 403, false);
  const all_ = cat.data.catalog.map((f) => f.key);
  assert.equal((await call('PUT', '/api/platform/schools/main/features', tok.owner, { enabled: ['nonsense'] })).status, 400);
  const on = await call('PUT', '/api/platform/schools/main/features', tok.owner, { enabled: all_.filter((k) => !['lessons', 'transport'].includes(k)) }); assert.equal(on.status, 200);
  const off = await call('GET', '/api/lessons/week?class_id=1&date=2026-01-05', tok.admin); assert.equal(off.status, 403); assert.match(off.data.error, /Lesson plans/);
  assert.equal((await call('GET', '/api/students', tok.admin)).status, 200, 'core screens stay');
  assert.ok(!(await call('GET', '/api/system/features', tok.admin)).data.enabled.includes('lessons'));
  // face attendance off => biometric and punches blocked, but other hr stays
  await call('PUT', '/api/platform/schools/main/features', tok.owner, { enabled: all_.filter((k) => k !== 'staff_attendance') });
  assert.equal((await call('GET', '/api/biometric/status', tok.admin)).status, 403);
  assert.equal((await call('GET', '/api/hr/alerts', tok.admin)).status, 403);
  assert.equal((await call('GET', '/api/hr/employees', tok.admin)).status, 200);
  await call('PUT', '/api/platform/schools/main/features', tok.owner, { enabled: all_ });
  assert.equal((await call('GET', '/api/biometric/status', tok.admin)).status, 200);
});

test('cost tracker: per school, who pays, split, school admin sees only theirs', async () => {
  const a = await call('POST', '/api/platform/costs', tok.owner, { school_code: 'main', category: 'server', amount: 1200, expense_date: day(-2), description: 'Hosting', borne_by: 'vidyora' }); assert.equal(a.status, 201);
  await call('POST', '/api/platform/costs', tok.owner, { school_code: 'main', category: 'sms', amount: 300.5, borne_by: 'school' });
  await call('POST', '/api/platform/costs', tok.owner, { school_code: 'main', category: 'support', amount: 99, borne_by: 'school', visible_to_school: 0 });
  assert.equal((await call('POST', '/api/platform/costs', tok.owner, { category: 'server', amount: -5 })).status, 400);
  assert.equal((await call('POST', '/api/platform/costs', tok.owner, { category: 'nope', amount: 5 })).status, 400);
  assert.equal((await call('POST', '/api/platform/costs', tok.owner, { school_code: 'zzz', category: 'server', amount: 5 })).status, 400);
  const split = await call('POST', '/api/platform/costs', tok.owner, { category: 'server', amount: 100, split_equally: true, borne_by: 'vidyora' }); assert.equal(split.status, 201);
  const list = await call('GET', '/api/platform/costs?school=main', tok.owner); assert.equal(list.status, 200);
  const m = list.data.by_school.find((s) => s.school_code === 'main'); assert.equal(m.school_pays, 399.5); assert.ok(m.vidyora >= 1200);
  const mine = await call('GET', '/api/system/platform-charges', tok.admin); assert.equal(mine.status, 200);
  assert.equal(mine.data.rows.length, 3, 'the hidden entry is not shown'); assert.equal(mine.data.totals.school_pays, 300.5);
  assert.equal((await call('GET', '/api/system/platform-charges', tok.anita)).status, 403);
  assert.equal((await call('GET', '/api/platform/costs', tok.admin)).status === 200, false);
  const csv = await call('GET', '/api/platform/costs?format=csv', tok.owner); assert.match(csv.headers.get('content-type'), /csv/); assert.match(csv.data, /Hosting/);
  assert.equal((await call('DELETE', `/api/platform/costs/${a.data.ids[0]}`, tok.owner)).status, 200);
});

test('announcements: flyer, video, notice, 24 hours, targeting, withdraw', async () => {
  const mk = (fields, file) => { const fd = new FormData(); for (const [k, v] of Object.entries(fields)) fd.append(k, v); if (file) fd.append('media', new Blob([file.buf], { type: file.type }), file.name); return fd; };
  assert.equal((await call('POST', '/api/platform/broadcasts', tok.owner, mk({ kind: 'flyer', title: 'Fest' }))).status, 400, 'flyer needs an image');
  assert.equal((await call('POST', '/api/platform/broadcasts', tok.owner, mk({ kind: 'flyer', title: 'Fest' }, { buf: Buffer.from('not an image'), type: 'image/png', name: 'x.png' }))).status, 400);
  const fly = await call('POST', '/api/platform/broadcasts', tok.owner, mk({ kind: 'flyer', title: 'Annual Day', body: 'Join us', schools: 'all' }, { buf: JPG, type: 'image/jpeg', name: 'f.jpg' })); assert.equal(fly.status, 201, JSON.stringify(fly.data));
  assert.equal((await call('POST', '/api/platform/broadcasts', tok.owner, mk({ kind: 'video', title: 'Long', media_seconds: 30 }, { buf: MP4, type: 'video/mp4', name: 'v.mp4' }))).status, 400, 'over 10 seconds');
  const vid = await call('POST', '/api/platform/broadcasts', tok.owner, mk({ kind: 'video', title: 'Teaser', media_seconds: 8 }, { buf: MP4, type: 'video/mp4', name: 'v.mp4' })); assert.equal(vid.status, 201, JSON.stringify(vid.data));
  const note = await call('POST', '/api/platform/broadcasts', tok.owner, { kind: 'notice', title: 'Server maintenance', body: 'Sunday 2-4 am', priority: 'important', hours: 6 }); assert.equal(note.status, 201);
  const { platform } = await import('../src/db/tenants.js'); platform().prepare("INSERT OR IGNORE INTO schools(code, name, db_file, status) VALUES ('greenfield','Greenfield','greenfield.db','active')").run();
  const only = await call('POST', '/api/platform/broadcasts', tok.owner, { kind: 'notice', title: 'Other school only', body: 'x', schools: 'greenfield' }); assert.equal(only.status, 201);
  assert.equal((await call('POST', '/api/platform/broadcasts', tok.owner, { kind: 'notice', title: 'x', body: 'y', schools: 'nowhere' })).status, 400);
  const act = await call('GET', '/api/broadcasts/active', tok.parent); assert.equal(act.status, 200);
  const titles = act.data.rows.map((x) => x.title); assert.ok(titles.includes('Annual Day') && titles.includes('Teaser') && titles.includes('Server maintenance')); assert.ok(!titles.includes('Other school only'));
  assert.equal(act.data.rows[0].title, 'Server maintenance', 'important first');
  const hrs = (new Date(fly.data.expires_at.replace(' ', 'T') + 'Z') - Date.now()) / 36e5; assert.ok(hrs > 23 && hrs <= 24.1, `expires in ${hrs}h`);
  const media = await fetch(`${base}/api/broadcasts/${fly.data.id}/media`, { headers: { Authorization: `Bearer ${tok.parent}` } }); assert.equal(media.status, 200); assert.equal(media.headers.get('content-type'), 'image/jpeg');
  assert.equal((await fetch(`${base}/api/broadcasts/${fly.data.id}/media`)).status, 401);
  assert.equal((await call('POST', '/api/platform/broadcasts', tok.admin, { kind: 'notice', title: 'x', body: 'y' })).status === 201, false, 'only the group owner posts');
  await call('POST', `/api/platform/broadcasts/${fly.data.id}/withdraw`, tok.owner);
  assert.ok(!(await call('GET', '/api/broadcasts/active', tok.parent)).data.rows.some((x) => x.title === 'Annual Day'));
  assert.equal((await fetch(`${base}/api/broadcasts/${fly.data.id}/media`, { headers: { Authorization: `Bearer ${tok.parent}` } })).status, 404);
});
