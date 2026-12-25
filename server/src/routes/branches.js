import { Router } from 'express';
import { get, all, run } from '../db/index.js';
import { ah, bad, notFound, conflict, forbidden, str, int, num, flag } from '../utils/http.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { audit } from '../utils/audit.js';
import { branding } from '../utils/brand.js';

/** Branches (campuses) of one school. Everyone may see the list; only a school-wide administrator changes it. */
const r = Router();
r.use(authenticate);
const schoolWide = (req, _res, next) => (req.user.role === 'admin' && !req.user.branch_id ? next() : next(forbidden('Only a school-wide administrator can manage branches')));

const STATS = `(SELECT COUNT(*) FROM students s WHERE s.status = 'active' AND COALESCE(s.branch_id, 1) = b.id) AS students,
  (SELECT COUNT(*) FROM employees e WHERE e.status = 'active' AND COALESCE(e.branch_id, 1) = b.id) AS staff,
  (SELECT COUNT(*) FROM classes c WHERE COALESCE(c.branch_id, 1) = b.id) AS classes`;

r.get('/', ah((req, res) => {
  const rows = all(`SELECT b.*, ${STATS} FROM branches b ${req.query.all === '1' && req.user.role === 'admin' ? '' : "WHERE b.status = 'active'"} ORDER BY b.is_main DESC, b.name`);
  res.json({ rows, current: req.branchId, school: branding() });
}));

function body(b, ex = {}) {
  const m = { ...ex, ...b };
  const code = str(m.code, 'Branch code', { max: 12 }).toUpperCase();
  if (!/^[A-Z0-9-]+$/.test(code)) throw bad('Branch code may use letters, digits and dashes only');
  const lat = num(m.lat ?? null, 'Latitude', { required: false, min: -90, max: 90 }), lng = num(m.lng ?? null, 'Longitude', { required: false, min: -180, max: 180 });
  if ((lat == null) !== (lng == null)) throw bad('Give both latitude and longitude, or neither');
  return [code, str(m.name, 'Branch name', { max: 100 }), str(m.address, 'Address', { required: false, max: 300 }), str(m.phone, 'Phone', { required: false, max: 30 }),
    str(m.email, 'Email', { required: false, max: 120 }), str(m.principal_name, 'Principal', { required: false, max: 100 }), lat, lng, int(m.geofence_m ?? 150, 'Geofence radius (m)', { min: 20, max: 5000 })];
}
r.post('/', schoolWide, ah((req, res) => {
  const id = run('INSERT INTO branches(code, name, address, phone, email, principal_name, lat, lng, geofence_m) VALUES (?,?,?,?,?,?,?,?,?)', ...body(req.body)).lastInsertRowid;
  audit(req, 'create_branch', 'branch', id); res.status(201).json({ id });
}));
r.put('/:id', schoolWide, ah((req, res) => {
  const ex = get('SELECT * FROM branches WHERE id = ?', req.params.id); if (!ex) throw notFound('Branch not found');
  const status = req.body.status ?? ex.status;
  if (!['active', 'inactive'].includes(status)) throw bad('status must be active or inactive');
  if (ex.is_main && status !== 'active') throw conflict('The main campus cannot be deactivated');
  if (status === 'inactive' && get("SELECT 1 x FROM students WHERE branch_id = ? AND status = 'active'", ex.id)) throw conflict('Move this branch\'s active students first');
  run('UPDATE branches SET code=?, name=?, address=?, phone=?, email=?, principal_name=?, lat=?, lng=?, geofence_m=?, status=? WHERE id=?', ...body(req.body, ex), status, ex.id);
  audit(req, 'update_branch', 'branch', ex.id); res.json({ ok: true });
}));
r.delete('/:id', schoolWide, ah((req, res) => {
  const ex = get('SELECT * FROM branches WHERE id = ?', req.params.id); if (!ex) throw notFound('Branch not found');
  if (ex.is_main) throw conflict('The main campus cannot be deleted');
  const used = ['classes', 'students', 'employees', 'vehicles', 'routes'].some((t) => get(`SELECT 1 x FROM ${t} WHERE branch_id = ?`, ex.id));
  if (used || get('SELECT 1 x FROM users WHERE branch_id = ?', ex.id)) throw conflict('This branch has data. Deactivate it instead.');
  run('DELETE FROM branches WHERE id = ?', ex.id); audit(req, 'delete_branch', 'branch', ex.id); res.json({ ok: true });
}));

// Tie a staff login to one branch (NULL = may work in every branch).
r.put('/assign/user/:userId', schoolWide, ah((req, res) => {
  const u = get('SELECT id FROM users WHERE id = ?', req.params.userId); if (!u) throw notFound('User not found');
  const bid = req.body.branch_id ? int(req.body.branch_id, 'branch', { min: 1 }) : null;
  if (bid && !get('SELECT 1 x FROM branches WHERE id = ?', bid)) throw notFound('Branch not found');
  run('UPDATE users SET branch_id = ? WHERE id = ?', bid, u.id);
  run('UPDATE employees SET branch_id = COALESCE(?, branch_id) WHERE user_id = ?', bid, u.id);
  audit(req, 'assign_branch', 'user', u.id, { branch_id: bid }); res.json({ ok: true });
}));

export default r;
