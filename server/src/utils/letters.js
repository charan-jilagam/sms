import { getSetting } from '../db/index.js';
import { bad } from './http.js';

const fmtDate = (d) => { if (!d) return ''; const [y, m, day] = d.split('-'); return `${day} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(m) - 1]} ${y}`; };
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const workWeek = (s) => { const d = s.split(',').map(Number).sort(); return d.length === 6 && !d.includes(0) ? 'Monday to Saturday' : d.length === 5 && !d.includes(0) && !d.includes(6) ? 'Monday to Friday' : d.map((x) => DAYS[x]).join(', '); };
/** Length of service as "2 years 3 months". */
export function service(from, to) {
  const a = new Date(`${from}T00:00:00Z`), b = new Date(`${to}T00:00:00Z`);
  let months = (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + b.getUTCMonth() - a.getUTCMonth() - (b.getUTCDate() < a.getUTCDate() ? 1 : 0);
  if (months < 0) months = 0;
  const y = Math.floor(months / 12), m = months % 12;
  return [y ? `${y} year${y > 1 ? 's' : ''}` : '', m ? `${m} month${m > 1 ? 's' : ''}` : ''].filter(Boolean).join(' ') || 'less than a month';
}

/** Default text of a letter. Paragraphs are separated by a blank line and the admin can edit the text before printing. */
export function draftLetter(kind, emp, shift, f, brand) {
  const cur = getSetting('currency', 'INR'); const school = brand.name + (brand.branch && !brand.branch.is_main ? ` - ${brand.branch.name}` : '');
  const gross = Math.round((emp.basic_salary + emp.allowances) * 100) / 100;
  if (kind === 'offer') {
    if (!f.join_date) throw bad('Joining date is required');
    return {
      title: 'Offer of Appointment',
      body: [
        `Dear ${emp.name},`,
        `We are pleased to offer you the position of ${f.designation || emp.designation || 'Staff member'} at ${school}, with effect from ${fmtDate(f.join_date)}.`,
        `Your monthly gross salary will be ${cur} ${gross} (basic ${cur} ${emp.basic_salary} and allowances ${cur} ${emp.allowances}), less deductions as applicable by law. Your working hours are ${shift.start_time} to ${shift.end_time}, ${workWeek(shift.work_days)}.`,
        f.probation_months ? `The first ${f.probation_months} month${f.probation_months > 1 ? 's' : ''} of your service will be a probation period, after which your appointment will be confirmed in writing, subject to satisfactory performance.` : '',
        `This offer is subject to verification of your certificates and identity documents. Your appointment is governed by the policies of the school as amended from time to time.`,
        f.accept_by ? `Please sign and return a copy of this letter by ${fmtDate(f.accept_by)} to confirm your acceptance.` : 'Please sign and return a copy of this letter to confirm your acceptance.',
        'We look forward to welcoming you to our school family.',
      ].filter(Boolean).join('\n\n'),
    };
  }
  if (kind === 'relieving' || kind === 'experience') {
    if (!f.last_working_day) throw bad('Last working day is required');
    const from = emp.join_date || f.last_working_day;
    if (f.last_working_day < from) throw bad('Last working day cannot be before the joining date');
    const head = `This is to certify that ${emp.name} (Employee ID ${emp.emp_code}) was employed with ${school} as ${emp.designation || 'a staff member'} from ${fmtDate(from)} to ${fmtDate(f.last_working_day)}, a period of ${service(from, f.last_working_day)}.`;
    if (kind === 'experience') return { title: 'Experience Certificate', body: [head, `During this period ${emp.name} discharged the assigned duties sincerely. We wish ${emp.name} every success in the future.`].join('\n\n') };
    return {
      title: 'Relieving Letter',
      body: [
        `Dear ${emp.name},`,
        f.resignation_date ? `With reference to your resignation dated ${fmtDate(f.resignation_date)}, you stand relieved from your duties as ${emp.designation || 'a staff member'} at the close of working hours on ${fmtDate(f.last_working_day)}.` : `You stand relieved from your duties as ${emp.designation || 'a staff member'} at the close of working hours on ${fmtDate(f.last_working_day)}.`,
        head,
        'All dues, if any, have been settled in accordance with the school policy. We thank you for your contribution and wish you the very best for your future.',
      ].join('\n\n'),
    };
  }
  throw bad('Unknown letter type');
}
