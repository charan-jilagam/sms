import { currentTenant } from '../db/index.js';
import { platform } from '../db/tenants.js';

/**
 * Screens ("features") the group owner can switch on or off for each school.
 * `paths` are the client routes the feature owns; `api` are the server paths it protects (a switched-off feature answers 403).
 * Anything not listed here (dashboard, students, classes & subjects, accounts, settings, notifications ...) is core and always on.
 */
export const CATALOG = [
  { key: 'admissions', label: 'Admission portal', group: 'Students', desc: 'Online application form, applications pipeline, intake sessions', paths: ['/admissions'], api: [/^\/admissions(\/|$)/] },
  { key: 'attendance', label: 'Student attendance', group: 'Students', desc: 'Daily attendance of students', paths: ['/attendance'], api: [/^\/attendance(\/|$)/] },
  { key: 'timetable', label: 'Timetable', group: 'Students', desc: 'Class timetable', paths: ['/timetable'], api: [/^\/timetable(\/|$)/] },
  { key: 'exams', label: 'Exams & marks', group: 'Academic', desc: 'Exams, marks and results', paths: ['/exams'], api: [/^\/(exams|results)(\/|$)/] },
  { key: 'papers', label: 'Question paper files', group: 'Academic', desc: 'Upload and share question paper files', paths: ['/papers'], api: [/^\/papers(\/|$)/] },
  { key: 'question_bank', label: 'Question bank & paper builder', group: 'Academic', desc: 'Build and print question papers', paths: ['/question-papers'], api: [/^\/qpapers(\/|$)/] },
  { key: 'lessons', label: 'Lesson plans', group: 'Academic', desc: 'Period-wise lesson planning', paths: ['/lessons'], api: [/^\/lessons(\/|$)/] },
  { key: 'diary', label: 'Class diary', group: 'Academic', desc: 'Daily class diary and homework', paths: ['/diary'], api: [/^\/diary(\/|$)/] },
  { key: 'care', label: 'Health & growth', group: 'Student care', desc: 'Medical details, height/weight, camps', paths: ['/care'], api: [/^\/care(\/|$)/] },
  { key: 'uniforms', label: 'Uniforms', group: 'Student care', desc: 'Uniform stock, issue and collection', paths: ['/uniforms'], api: [/^\/uniforms(\/|$)/] },
  { key: 'activities', label: 'Activities & clubs', group: 'Student care', desc: 'Skating, cricket and other activities with their fees', paths: ['/activities'], api: [/^\/activities(\/|$)/] },
  { key: 'requests', label: 'Leave & change requests', group: 'Requests', desc: 'Student leave and detail-change requests', paths: ['/leaves', '/requests'], api: [/^\/(leaves|change-requests)(\/|$)/] },
  { key: 'tickets', label: 'Support tickets', group: 'Requests', desc: 'Parent to class-teacher support tickets', paths: ['/tickets'], api: [/^\/tickets(\/|$)/] },
  { key: 'fees', label: 'Fees, dues & reminders', group: 'Finance', desc: 'Fee plans, invoices, receipts, dues and reminders', paths: ['/fees', '/fee-desk'], api: [/^\/fees(\/|$)/] },
  { key: 'finance', label: 'Cash, expenses & budget', group: 'Finance', desc: 'Cashbook, expenses and budgets', paths: ['/finance'], api: [/^\/finance(\/|$)/] },
  { key: 'reports', label: 'Reports', group: 'Finance', desc: 'Fee, strength and outstanding reports', paths: ['/reports'], api: [/^\/reports(\/|$)/] },
  { key: 'staff_attendance', label: 'Staff attendance (face)', group: 'People', desc: 'Face attendance, timings, late alerts, faculty live view', paths: ['/staff-attendance', '/my-attendance', '/faculty-live', '/kiosk'], api: [/^\/biometric(\/|$)/, /^\/hr\/(punches|alerts|shifts|live|attendance\/(monthly|finalize)|my\/attendance)(\/|$)/] },
  { key: 'hr', label: 'HRMS, payroll & letters', group: 'People', desc: 'Employees, leave policy, payroll, offer/relieving letters', paths: ['/hr', '/my-work', '/hr-letters'], api: [/^\/hr(\/|$)/] },
  { key: 'transport', label: 'Transport & bus tracking', group: 'People', desc: 'Routes, vehicles, live bus tracking on OpenStreetMap', paths: ['/transport', '/bus', '/drive'], api: [/^\/transport(\/|$)/] },
  { key: 'notices', label: 'Notices, events & posters', group: 'Communicate', desc: 'Announcements, holiday and function posters', paths: ['/notices'], api: [] },
  { key: 'community', label: 'Community', group: 'Communicate', desc: 'Parent and teacher community board', paths: ['/community'], api: [/^\/community(\/|$)/] },
];
export const KEYS = CATALOG.map((f) => f.key);
const byKey = Object.fromEntries(CATALOG.map((f) => [f.key, f]));

const cache = new Map();            // school code -> { at, set }
export const clearFeatureCache = () => cache.clear();

/** The keys switched ON for a school. A school the owner never touched has everything on. */
export function enabledKeys(code) {
  const hit = cache.get(code); if (hit && Date.now() - hit.at < 3000) return hit.set;
  const row = platform().prepare('SELECT features FROM schools WHERE code = ?').get(code);
  let set = new Set(KEYS);
  if (row?.features) { try { const list = JSON.parse(row.features); if (Array.isArray(list)) set = new Set(list.filter((k) => byKey[k])); } catch { /* unreadable: leave everything on */ } }
  cache.set(code, { at: Date.now(), set }); return set;
}
export const featureOn = (key, code = currentTenant().code) => enabledKeys(code).has(key);

/** The feature owning an API path (path after /api, no query string), or null when the path is core. */
export function featureOfApi(p) {
  for (const f of CATALOG) if (f.api.some((re) => re.test(p))) return f.key;
  return null;
}
/** Throws a 403 when this API path belongs to a feature switched off for the school. */
export function assertApiAllowed(code, p) {
  const key = featureOfApi(p); if (!key) return;
  if (!enabledKeys(code).has(key)) throw Object.assign(new Error(`"${byKey[key].label}" is not part of your school's plan. Please contact VIDYORA to enable it.`), { status: 403, feature: key });
}
/** What the browser needs: which routes are on. */
export function viewFor(code) {
  const on = enabledKeys(code);
  return { enabled: KEYS.filter((k) => on.has(k)), features: CATALOG.map((f) => ({ key: f.key, label: f.label, paths: f.paths })) };
}
