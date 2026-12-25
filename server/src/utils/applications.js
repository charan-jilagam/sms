import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { get, all, run, getSetting } from '../db/index.js';
import { bad } from './http.js';
import { uploadRoot } from './paths.js';
import { detectImage } from './photo.js';
import { flushSoon } from './dispatch.js';

/** Admission pipeline. "admitted" is reached only through the admit action (it creates the student). */
export const STATUSES = ['new', 'shortlisted', 'interview', 'offered', 'admitted', 'rejected', 'withdrawn'];
export const NEXT = {
  new: ['shortlisted', 'interview', 'offered', 'rejected', 'withdrawn'],
  shortlisted: ['new', 'interview', 'offered', 'rejected', 'withdrawn'],
  interview: ['shortlisted', 'offered', 'rejected', 'withdrawn'],
  offered: ['interview', 'rejected', 'withdrawn'],
  rejected: ['new'],
  withdrawn: ['new'],
  admitted: [],
};
export const STATUS_LABEL = { new: 'Received', shortlisted: 'Shortlisted', interview: 'Interview scheduled', offered: 'Seat offered', admitted: 'Admitted', rejected: 'Not selected', withdrawn: 'Withdrawn' };

export const lastTen = (m) => String(m || '').replace(/\D/g, '').slice(-10);

/** Message to the guardian (SMS + e-mail through the outbox; without gateway keys it is only logged). */
export function tellGuardian(app, subject, body) {
  if (app.mobile) run("INSERT INTO outbox(channel, to_addr, subject, body) VALUES ('sms', ?, ?, ?)", app.mobile, subject, `${subject}: ${body}`);
  if (app.email) run("INSERT INTO outbox(channel, to_addr, subject, body) VALUES ('email', ?, ?, ?)", app.email, subject, body);
  flushSoon();
}
const school = () => getSetting('school_name', 'the school');
export const MESSAGES = {
  received: (a) => [`Application received (${a.ref_no})`, `Dear ${a.guardian_name}, we received the application of ${a.applicant_name} for ${a.applying_class} at ${school()}. Reference: ${a.ref_no}. You can follow its progress on the admission page with this reference and your mobile number.`],
  shortlisted: (a) => [`Application shortlisted (${a.ref_no})`, `${a.applicant_name}'s application to ${school()} has been shortlisted. We will contact you about the next step.`],
  interview: (a) => [`Interview for ${a.applicant_name} (${a.ref_no})`, `${school()} has scheduled an interview for ${a.applicant_name}${a.interview_at ? ` on ${a.interview_at.replace('T', ' ')}` : ''}. Please bring the original documents.`],
  offered: (a) => [`Seat offered (${a.ref_no})`, `Good news: ${school()} is pleased to offer ${a.applicant_name} a seat in ${a.applying_class}. Please contact the school office to complete admission.`],
  admitted: (a) => [`Admission confirmed (${a.ref_no})`, `${a.applicant_name} is now admitted to ${school()}. Welcome! The school office will share the login details.`],
  rejected: (a) => [`Application update (${a.ref_no})`, `Thank you for applying to ${school()}. We are unable to offer ${a.applicant_name} a seat at this time.`],
  withdrawn: () => null,
  new: () => null,
};

export function addEvent(appId, status, note, { by = null, pub = 1 } = {}) {
  run('INSERT INTO application_events(application_id, status, note, public, by_name) VALUES (?,?,?,?,?)', appId, status, note || null, pub, by);
}

// ------------------------------------------------------------------ documents
const MAX_DOC = 2 * 1024 * 1024;
export const MAX_DOCS = 4;
const isPdf = (b) => b.subarray(0, 5).toString() === '%PDF-';
export const DOC_KINDS = ['birth_certificate', 'photo', 'marksheet', 'transfer_certificate', 'address_proof', 'other'];

/** Validates by file signature (never by the browser's MIME type) and stores the files. Returns what to insert. */
export function prepareDocs(files, kinds = []) {
  const list = files || [];
  if (list.length > MAX_DOCS) throw bad(`Attach at most ${MAX_DOCS} documents`);
  return list.map((f, i) => {
    if (!f.buffer?.length) throw bad(`Document ${i + 1} is empty`);
    if (f.buffer.length > MAX_DOC) throw bad(`Document "${f.originalname}" is larger than 2 MB`);
    const img = detectImage(f.buffer); const pdf = isPdf(f.buffer);
    if (!img && !pdf) throw bad(`Document "${f.originalname}" must be a PDF, JPEG, PNG or WEBP file`);
    const kind = DOC_KINDS.includes(kinds[i]) ? kinds[i] : 'other';
    return { buf: f.buffer, kind, mime: img ? img.mime : 'application/pdf', ext: img ? img.ext : 'pdf', name: String(f.originalname || `document-${i + 1}`).replace(/[^\w.\- ]+/g, '_').slice(0, 80) };
  });
}
export function storeDocs(appId, docs) {
  for (const d of docs) {
    const rel = `admissions/${appId}-${crypto.randomBytes(6).toString('hex')}.${d.ext}`;
    const abs = path.join(uploadRoot(), rel); fs.mkdirSync(path.dirname(abs), { recursive: true }); fs.writeFileSync(abs, d.buf);
    run('INSERT INTO application_docs(application_id, kind, original_name, stored_path, mime, size) VALUES (?,?,?,?,?,?)', appId, d.kind, d.name, rel, d.mime, d.buf.length);
  }
}
export function docFile(doc) {
  const root = path.resolve(uploadRoot()); const abs = path.resolve(root, doc.stored_path);
  return abs.startsWith(root + path.sep) && fs.existsSync(abs) ? abs : null;
}
export function removeDocFiles(appId) {
  for (const d of all('SELECT * FROM application_docs WHERE application_id = ?', appId)) { const f = docFile(d); if (f) fs.rmSync(f, { force: true }); }
}

/** The class names a parent can pick (distinct class names of the school). */
export const classNames = () => all('SELECT DISTINCT name FROM classes ORDER BY CAST(name AS INTEGER), name').map((x) => x.name);
export const sessionById = (id) => get('SELECT * FROM admission_sessions WHERE id = ?', id);
