import { Router } from 'express';
import { get, all, run, tx } from '../db/index.js';
import { ah, bad, notFound, forbidden, conflict, str, num, int, oneOf } from '../utils/http.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { audit } from '../utils/audit.js';
import { branchOf } from '../utils/branch.js';
import { branding } from '../utils/brand.js';

/** Question bank, question-paper builder (manual, from the bank, or auto-generated from a blueprint) and the print view. */
const r = Router();
r.use(authenticate, requireRole('admin', 'teacher'));
const KINDS = ['mcq', 'fill', 'truefalse', 'short', 'long'];
const T = (v, n, max = 300) => str(v ?? null, n, { required: false, max });

/** A teacher may add questions for a subject they teach (any class); the office for any subject. */
function canTeach(user, subjectId) { return user.role === 'admin' || !!get('SELECT 1 x FROM class_subjects WHERE subject_id = ? AND teacher_id = ?', subjectId, user.id); }
function qBody(b, ex = {}) {
  const m = { ...ex, ...b }; const kind = oneOf(m.kind, KINDS, 'Question type');
  let options = null, answer = T(m.answer, 'Answer', 500);
  if (kind === 'mcq') {
    const o = (Array.isArray(m.options) ? m.options : (typeof m.options === 'string' && m.options ? JSON.parse(m.options) : [])).map((x) => String(x).trim()).filter(Boolean);
    if (o.length < 2 || o.length > 6) throw bad('A multiple choice question needs 2 to 6 options');
    if (new Set(o.map((x) => x.toLowerCase())).size !== o.length) throw bad('Options must be different from each other');
    if (answer && !o.includes(answer)) throw bad('The answer must be one of the options');
    options = JSON.stringify(o);
  }
  if (kind === 'truefalse' && answer && !['True', 'False'].includes(answer)) throw bad('Answer must be True or False');
  return { subject_id: int(m.subject_id, 'subject'), class_id: m.class_id === '' || m.class_id == null ? null : int(m.class_id, 'class'), chapter: T(m.chapter, 'Chapter', 100), kind, marks: num(m.marks ?? 1, 'Marks', { min: 0.5, max: 100 }),
    difficulty: oneOf(m.difficulty || 'medium', ['easy', 'medium', 'hard'], 'difficulty'), text: str(m.text, 'Question', { max: 1500 }), options, answer };
}
const parse = (q) => ({ ...q, options: q.options ? JSON.parse(q.options) : null });

r.get('/questions', ah((req, res) => {
  const where = ['1=1']; const p = [];
  for (const [k, col] of [['subject_id', 'q.subject_id'], ['kind', 'q.kind'], ['difficulty', 'q.difficulty']]) if (req.query[k]) { where.push(`${col} = ?`); p.push(req.query[k]); }
  if (req.query.class_id) { where.push('(q.class_id = ? OR q.class_id IS NULL)'); p.push(Number(req.query.class_id)); }
  if (req.query.chapter) { where.push('q.chapter = ? COLLATE NOCASE'); p.push(req.query.chapter); }
  if (req.query.q) { where.push('q.text LIKE ?'); p.push(`%${req.query.q}%`); }
  res.json({ rows: all(`SELECT q.*, s.name AS subject, u.name AS author FROM questions q JOIN subjects s ON s.id = q.subject_id LEFT JOIN users u ON u.id = q.created_by WHERE ${where.join(' AND ')} ORDER BY q.id DESC LIMIT 500`, ...p).map(parse),
    chapters: req.query.subject_id ? all("SELECT DISTINCT chapter FROM questions WHERE subject_id = ? AND chapter IS NOT NULL ORDER BY chapter", req.query.subject_id).map((x) => x.chapter) : [] });
}));
r.post('/questions', ah((req, res) => {
  const v = qBody(req.body); if (!canTeach(req.user, v.subject_id)) throw forbidden('You can add questions for the subjects you teach');
  if (!get('SELECT 1 x FROM subjects WHERE id = ?', v.subject_id)) throw notFound('Subject not found');
  const id = run('INSERT INTO questions(subject_id, class_id, chapter, kind, marks, difficulty, text, options, answer, created_by) VALUES (?,?,?,?,?,?,?,?,?,?)', v.subject_id, v.class_id, v.chapter, v.kind, v.marks, v.difficulty, v.text, v.options, v.answer, req.user.id).lastInsertRowid;
  res.status(201).json({ id });
}));
r.put('/questions/:id', ah((req, res) => {
  const ex = get('SELECT * FROM questions WHERE id = ?', req.params.id); if (!ex) throw notFound();
  if (req.user.role !== 'admin' && ex.created_by !== req.user.id) throw forbidden('You can edit only your own questions');
  const v = qBody(req.body, { ...ex, options: ex.options ? JSON.parse(ex.options) : null });
  run('UPDATE questions SET subject_id=?, class_id=?, chapter=?, kind=?, marks=?, difficulty=?, text=?, options=?, answer=? WHERE id=?', v.subject_id, v.class_id, v.chapter, v.kind, v.marks, v.difficulty, v.text, v.options, v.answer, ex.id); res.json({ ok: true });
}));
r.delete('/questions/:id', ah((req, res) => {
  const ex = get('SELECT * FROM questions WHERE id = ?', req.params.id); if (!ex) throw notFound();
  if (req.user.role !== 'admin' && ex.created_by !== req.user.id) throw forbidden('You can delete only your own questions');
  run('DELETE FROM questions WHERE id = ?', ex.id); res.json({ ok: true });   // papers keep their own copy of the text
}));

// ------------------------------------------------------------------ papers
const mine = (user) => (user.role === 'admin' ? { sql: '1=1', params: [] } : { sql: 'p.created_by = ?', params: [user.id] });
const paperOr404 = (user, id) => { const p = get('SELECT * FROM question_papers WHERE id = ?', id); if (!p) throw notFound('Paper not found'); if (user.role !== 'admin' && p.created_by !== user.id) throw forbidden('This is another teacher\'s paper'); return p; };
const itemsOf = (id) => all('SELECT * FROM question_paper_items WHERE paper_id = ? ORDER BY section, seq', id).map(parse);
const paperHead = (b, ex = {}) => { const m = { ...ex, ...b }; return { title: str(m.title, 'Title', { max: 120 }), exam_name: T(m.exam_name, 'Exam', 100), class_id: int(m.class_id, 'class'), subject_id: int(m.subject_id, 'subject'), duration: int(m.duration_minutes ?? 60, 'Duration', { min: 5, max: 360 }), instructions: T(m.instructions, 'Instructions', 1000) }; };
r.get('/', ah((req, res) => {
  const m = mine(req.user);
  res.json({ rows: all(`SELECT p.*, c.name || '-' || c.section AS class_label, s.name AS subject, u.name AS author, (SELECT COUNT(*) FROM question_paper_items i WHERE i.paper_id = p.id) AS questions, COALESCE((SELECT SUM(marks) FROM question_paper_items i WHERE i.paper_id = p.id),0) AS total_marks
    FROM question_papers p JOIN classes c ON c.id = p.class_id JOIN subjects s ON s.id = p.subject_id LEFT JOIN users u ON u.id = p.created_by WHERE ${m.sql} ORDER BY p.id DESC LIMIT 300`, ...m.params) });
}));
r.post('/', ah((req, res) => {
  const v = paperHead(req.body); if (!get('SELECT 1 x FROM classes WHERE id = ?', v.class_id) || !get('SELECT 1 x FROM subjects WHERE id = ?', v.subject_id)) throw notFound('Class or subject not found');
  if (!canTeach(req.user, v.subject_id)) throw forbidden('You can build papers for the subjects you teach');
  const id = run('INSERT INTO question_papers(title, exam_name, class_id, subject_id, duration_minutes, instructions, created_by) VALUES (?,?,?,?,?,?,?)', v.title, v.exam_name, v.class_id, v.subject_id, v.duration, v.instructions, req.user.id).lastInsertRowid;
  audit(req, 'create_paper', 'question_paper', id); res.status(201).json({ id });
}));
r.get('/:id', ah((req, res) => { const p = paperOr404(req.user, req.params.id); res.json({ paper: p, items: itemsOf(p.id) }); }));
r.put('/:id', ah((req, res) => {
  const p = paperOr404(req.user, req.params.id); if (p.status === 'final') throw conflict('This paper is final. Re-open it to edit.');
  const v = paperHead(req.body, { ...p, duration_minutes: p.duration_minutes });
  run("UPDATE question_papers SET title=?, exam_name=?, class_id=?, subject_id=?, duration_minutes=?, instructions=?, updated_at=datetime('now') WHERE id=?", v.title, v.exam_name, v.class_id, v.subject_id, v.duration, v.instructions, p.id); res.json({ ok: true });
}));
const saveItems = (paperId, items) => {
  run('DELETE FROM question_paper_items WHERE paper_id = ?', paperId);
  const seqBySection = {};
  items.forEach((x) => {
    const section = String(x.section || 'A').trim().slice(0, 20) || 'A'; seqBySection[section] = (seqBySection[section] || 0);
    const seq = (Object.keys(seqBySection).indexOf(section) + 1) * 1000 + ++seqBySection[section];
    run('INSERT INTO question_paper_items(paper_id, seq, section, question_id, kind, text, options, marks) VALUES (?,?,?,?,?,?,?,?)', paperId, seq, section, x.question_id ?? null, x.kind, x.text, x.options ? JSON.stringify(x.options) : null, x.marks);
  });
  run("UPDATE question_papers SET updated_at = datetime('now') WHERE id = ?", paperId);
};
/** Replace the whole question list: bank questions by id or typed ones (external papers). */
r.put('/:id/items', ah((req, res) => {
  const p = paperOr404(req.user, req.params.id); if (p.status === 'final') throw conflict('This paper is final. Re-open it to edit.');
  const src = Array.isArray(req.body.items) ? req.body.items : []; if (src.length > 200) throw bad('Too many questions (max 200)');
  const items = src.map((x, i) => {
    if (x.question_id) { const q = get('SELECT * FROM questions WHERE id = ?', x.question_id); if (!q) throw notFound(`Question ${i + 1} no longer exists`); return { section: x.section, question_id: q.id, kind: q.kind, text: q.text, options: q.options ? JSON.parse(q.options) : null, marks: x.marks ? num(x.marks, 'Marks', { min: 0.5 }) : q.marks }; }
    const v = qBody({ kind: x.kind || 'short', text: x.text, options: x.options, marks: x.marks, subject_id: p.subject_id, answer: null }); return { section: x.section, question_id: null, kind: v.kind, text: v.text, options: v.options ? JSON.parse(v.options) : null, marks: v.marks };
  });
  tx(() => saveItems(p.id, items)); res.json({ ok: true, count: items.length, total_marks: items.reduce((a, b) => a + b.marks, 0) });
}));
/**
 * Auto-generate from a blueprint: [{ section: 'A', kind: 'mcq', count: 10, marks: 1, difficulty?: 'easy', chapters?: [..] }].
 * Fails with a clear message when the bank does not hold enough questions, rather than building a short paper.
 */
r.post('/:id/generate', ah((req, res) => {
  const p = paperOr404(req.user, req.params.id); if (p.status === 'final') throw conflict('This paper is final. Re-open it to edit.');
  const bp = Array.isArray(req.body.blueprint) ? req.body.blueprint : []; if (!bp.length) throw bad('Add at least one section to the blueprint');
  const used = new Set(); const items = []; const short = [];
  for (const row of bp) {
    const kind = oneOf(row.kind, KINDS, 'Question type'); const count = int(row.count, 'Number of questions', { min: 1, max: 100 }); const marks = row.marks ? num(row.marks, 'Marks', { min: 0.5, max: 100 }) : null;
    const where = ['subject_id = ?', "kind = ?", '(class_id = ? OR class_id IS NULL)']; const prm = [p.subject_id, kind, p.class_id];
    if (row.difficulty) { where.push('difficulty = ?'); prm.push(oneOf(row.difficulty, ['easy', 'medium', 'hard'], 'difficulty')); }
    if (Array.isArray(row.chapters) && row.chapters.length) { where.push(`chapter COLLATE NOCASE IN (${row.chapters.map(() => '?').join(',')})`); prm.push(...row.chapters); }
    const pool = all(`SELECT * FROM questions WHERE ${where.join(' AND ')}`, ...prm).filter((q) => !used.has(q.id));
    for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
    if (pool.length < count) short.push(`${kind}: need ${count}, the bank has ${pool.length}${row.difficulty ? ` ${row.difficulty}` : ''}`);
    for (const q of pool.slice(0, count)) { used.add(q.id); items.push({ section: row.section || 'A', question_id: q.id, kind: q.kind, text: q.text, options: q.options ? JSON.parse(q.options) : null, marks: marks ?? q.marks }); }
  }
  if (short.length) throw bad(`Not enough questions in the bank - ${short.join('; ')}`);
  tx(() => saveItems(p.id, items)); res.json({ ok: true, count: items.length, total_marks: items.reduce((a, b) => a + b.marks, 0) });
}));
r.post('/:id/finalize', ah((req, res) => {
  const p = paperOr404(req.user, req.params.id); if (!get('SELECT 1 x FROM question_paper_items WHERE paper_id = ?', p.id)) throw bad('Add questions before finalising');
  run("UPDATE question_papers SET status = 'final', updated_at = datetime('now') WHERE id = ?", p.id); audit(req, 'finalize_paper', 'question_paper', p.id); res.json({ ok: true });
}));
r.post('/:id/reopen', ah((req, res) => { const p = paperOr404(req.user, req.params.id); run("UPDATE question_papers SET status = 'draft' WHERE id = ?", p.id); res.json({ ok: true }); }));
r.post('/:id/duplicate', ah((req, res) => {
  const p = paperOr404(req.user, req.params.id);
  const id = tx(() => { const nid = run('INSERT INTO question_papers(title, exam_name, class_id, subject_id, duration_minutes, instructions, created_by) VALUES (?,?,?,?,?,?,?)', `${p.title} (copy)`.slice(0, 120), p.exam_name, p.class_id, p.subject_id, p.duration_minutes, p.instructions, req.user.id).lastInsertRowid;
    saveItems(nid, itemsOf(p.id)); return nid; });
  res.status(201).json({ id });
}));
r.delete('/:id', ah((req, res) => { const p = paperOr404(req.user, req.params.id); run('DELETE FROM question_papers WHERE id = ?', p.id); res.json({ ok: true }); }));
// Everything the print page needs. ?answers=1 adds the answer key for the teacher's copy.
r.get('/:id/print', ah((req, res) => {
  const p = paperOr404(req.user, req.params.id);
  const cls = get('SELECT * FROM classes WHERE id = ?', p.class_id); const items = itemsOf(p.id);
  const key = req.query.answers === '1' ? Object.fromEntries(all('SELECT id, answer FROM questions WHERE id IN (SELECT question_id FROM question_paper_items WHERE paper_id = ? AND question_id IS NOT NULL)', p.id).map((x) => [x.id, x.answer])) : null;
  const sections = [...new Set(items.map((x) => x.section))].map((s) => { const q = items.filter((x) => x.section === s); return { section: s, marks: q.reduce((a, b) => a + b.marks, 0), questions: q.map((x, i) => ({ no: i + 1, kind: x.kind, text: x.text, options: x.options, marks: x.marks, ...(key ? { answer: key[x.question_id] ?? null } : {}) })) }; });
  res.json({ paper: p, class_label: `${cls.name}-${cls.section}`, subject: get('SELECT name FROM subjects WHERE id = ?', p.subject_id).name, total_marks: items.reduce((a, b) => a + b.marks, 0), sections, brand: branding(branchOf(cls.branch_id)), with_answers: !!key });
}));

export default r;
