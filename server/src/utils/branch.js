import { get } from '../db/index.js';
import { bad } from './http.js';

/** SQL fragment limiting rows to the branch the user is working in (NULL branch = main campus). `col` is e.g. "s.branch_id". */
export function branchSql(req, col) {
  return req.branchId ? { sql: `COALESCE(${col}, 1) = ?`, params: [req.branchId] } : { sql: '1=1', params: [] };
}

/** Branch to store on a new record: the one named in the body, else the branch the user is working in, else the main campus. */
export function pickBranch(req, body = {}) {
  const raw = body.branch_id ?? req.branchId ?? 1;
  const id = Number(raw);
  if (!Number.isInteger(id) || !get("SELECT 1 x FROM branches WHERE id = ? AND status = 'active'", id)) throw bad('Branch does not exist or is inactive');
  if (req.branchId && id !== req.branchId) throw bad('You can only add records to your own branch');
  return id;
}

export const branchOf = (id) => get('SELECT * FROM branches WHERE id = ?', id || 1) || get('SELECT * FROM branches WHERE is_main = 1');
