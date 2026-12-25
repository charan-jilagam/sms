import { getSetting } from '../db/index.js';
import { config } from '../config.js';

/** The school's time zone (Settings > timezone). Attendance, late marks and punches are all measured in school-local time. */
export const schoolTz = () => getSetting('timezone') || config.timezone;

/** { date: 'YYYY-MM-DD', time: 'HH:MM:SS', minutes: minutes since midnight, stamp: 'YYYY-MM-DD HH:MM:SS', dow: 0..6 } for an instant, in the school's time zone. */
export function localParts(at = new Date(), tz = schoolTz()) {
  const d = at instanceof Date ? at : new Date(at);
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', weekday: 'short' });
  const p = Object.fromEntries(f.formatToParts(d).map((x) => [x.type, x.value]));
  const date = `${p.year}-${p.month}-${p.day}`, time = `${p.hour}:${p.minute}:${p.second}`;
  return { date, time, minutes: Number(p.hour) * 60 + Number(p.minute), stamp: `${date} ${time}`, dow: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday) };
}
export const localToday = () => localParts().date;
export const hhmmToMinutes = (t) => { const [h, m] = String(t).split(':').map(Number); return h * 60 + (m || 0); };
export const minutesToHhmm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
export const dowOf = (date) => new Date(`${date}T00:00:00Z`).getUTCDay();

/** A client-supplied time: an ISO instant (with Z / offset) is converted into school time; a bare "YYYY-MM-DD HH:MM[:SS]" is taken as already local. */
export function toLocalStamp(input) {
  if (input === undefined || input === null || input === '') return localParts().stamp;
  const s = String(input).trim();
  if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2})?$/.test(s) && !/[zZ]|[+-]\d{2}:?\d{2}$/.test(s)) { const t = s.replace('T', ' '); return t.length === 16 ? `${t}:00` : t; }
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return null;
  return localParts(d).stamp;
}
