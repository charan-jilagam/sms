import bcrypt from 'bcryptjs';
import { get, run, setSetting } from './index.js';

/** Everything a brand-new school needs before anyone signs in: settings, bell schedule, ID-card templates, the first administrator. */
export function bootstrapSchool({ schoolName = 'My School', adminName = 'School Admin', adminEmail, adminPassword, address = '', phone = '', demo = false } = {}) {
  const defaults = {
    school_name: schoolName, school_address: address, school_phone: phone, currency: 'INR', academic_year: `${new Date().getFullYear()}-${String((new Date().getFullYear() + 1) % 100).padStart(2, '0')}`,
    late_fee_percent: '2', reminder_days_before: '3', fiscal_start_month: '4', timezone: 'Asia/Kolkata', leave_year_start_month: '4', late_marks_for_half_day: '0',
  };
  for (const [k, v] of Object.entries(defaults)) if (!get('SELECT 1 x FROM settings WHERE key = ?', k)) setSetting(k, v);
  const P = [['Period 1', '09:00', '09:45'], ['Period 2', '09:45', '10:30'], ['Break', '10:30', '10:50', 1], ['Period 3', '10:50', '11:35'], ['Period 4', '11:35', '12:20'], ['Lunch', '12:20', '13:00', 1], ['Period 5', '13:00', '13:45'], ['Period 6', '13:45', '14:30']];
  P.forEach((p, i) => run('INSERT OR IGNORE INTO periods(name, seq, start_time, end_time, is_break) VALUES (?,?,?,?,?)', p[0], i + 1, p[1], p[2], p[3] || 0));
  if (!get('SELECT 1 x FROM id_templates')) {
    run("INSERT INTO id_templates(name, orientation, primary_color, accent_color, is_default) VALUES ('Classic Indigo','portrait','#4f46e5','#f59e0b',1)");
    run("INSERT INTO id_templates(name, orientation, primary_color, accent_color) VALUES ('Fresh Green','landscape','#059669','#f97316')");
  }
  let admin = null;
  if (!get("SELECT 1 x FROM users WHERE role='admin'") && adminEmail && adminPassword) {
    const info = run("INSERT INTO users(name, email, password_hash, role, status, must_change_password) VALUES (?,?,?, 'admin', 'active', ?)", adminName, adminEmail, bcrypt.hashSync(adminPassword, 10), demo ? 0 : 1);
    admin = { id: info.lastInsertRowid, email: adminEmail };
  }
  return admin;
}
