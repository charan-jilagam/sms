import { Router } from 'express';
import { ah, bad, str } from '../utils/http.js';
import { config } from '../config.js';
import { platform } from '../db/tenants.js';
import { rateLimit } from '../utils/ratelimit.js';

/**
 * Public "Contact us / Book a demo" form of the VIDYORA website. Enquiries are stored in the group registry (platform.db),
 * shown to the group owner under "Enquiries", and e-mailed to CONTACT_TO_EMAIL when Brevo is configured.
 * Protected by a honeypot field, a minimum fill-in time, strict validation and per-address rate limits.
 */
const r = Router();
const TOPICS = ['demo', 'pricing', 'support', 'partnership', 'other'];
const clean = (v, max) => { const s = String(v ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim(); return s.length > max ? s.slice(0, max) : s; };
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

async function notifyOwner(m) {
  if (!config.contactTo || !config.brevoApiKey || !config.emailFrom) return false;
  try {
    const text = [`New website enquiry (${m.topic})`, '', `Name: ${m.name}`, `E-mail: ${m.email}`, `Phone: ${m.phone || '-'}`, `School / organisation: ${m.organisation || '-'}`, `Role: ${m.role || '-'}`, `Students: ${m.students || '-'}`, '', m.message].join('\n');
    const resp = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST', headers: { 'api-key': config.brevoApiKey, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ sender: { name: 'VIDYORA website', email: config.emailFrom }, to: [{ email: config.contactTo }], replyTo: { email: m.email, name: m.name }, subject: `[VIDYORA] ${m.topic}: ${m.name}${m.organisation ? ` (${m.organisation})` : ''}`, textContent: text }),
    });
    return resp.ok;
  } catch { return false; }
}

r.post('/', rateLimit({ windowMs: 10 * 60_000, max: 6, name: 'contact', message: 'You have sent several messages already. Please wait a few minutes, or write to us by e-mail.' }), ah(async (req, res) => {
  const b = req.body || {};
  // Bots fill every field: a hidden "website" input must stay empty, and a human takes more than 2 seconds to write a message.
  if (clean(b.website, 200)) return res.status(201).json({ ok: true });
  const opened = Number(b.opened_at); if (opened && Date.now() - opened < 2000) return res.status(201).json({ ok: true });
  const name = str(clean(b.name, 100), 'Name', { max: 100, min: 2 });
  const email = str(clean(b.email, 160), 'E-mail', { max: 160 }).toLowerCase();
  if (!EMAIL.test(email)) throw bad('Please enter a valid e-mail address');
  const phone = clean(b.phone, 25); if (phone && !/^[+\d][\d\s\-()]{6,24}$/.test(phone)) throw bad('Please enter a valid phone number, or leave it empty');
  const message = str(clean(b.message, 3000), 'Message', { max: 3000, min: 10 });
  if ((message.match(/https?:\/\//gi) || []).length > 2) throw bad('Please remove the extra links from your message');
  const topic = TOPICS.includes(b.topic) ? b.topic : 'other';
  const row = { name, email, phone: phone || null, organisation: clean(b.organisation, 150) || null, role: clean(b.role, 60) || null, students: clean(b.students, 30) || null, topic, message };
  const id = platform().prepare('INSERT INTO contact_messages(name, email, phone, organisation, role, students, topic, message, ip, user_agent) VALUES (?,?,?,?,?,?,?,?,?,?)')
    .run(row.name, row.email, row.phone, row.organisation, row.role, row.students, row.topic, row.message, req.ip, clean(req.get('user-agent'), 200)).lastInsertRowid;
  notifyOwner(row).then((ok) => { if (ok) platform().prepare('UPDATE contact_messages SET emailed = 1 WHERE id = ?').run(id); });
  res.status(201).json({ ok: true, message: 'Thank you. We will get back to you within one working day.' });
}));

export default r;
