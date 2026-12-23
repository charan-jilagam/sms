import { run, getSetting } from '../db/index.js';
import { flushSoon } from './dispatch.js';
import { config } from '../config.js';

/**
 * Queue one e-mail in the outbox. dispatch.js delivers it through Brevo when configured;
 * otherwise the row stays "logged" so nothing crashes and nothing is lost.
 * Returns false (and queues nothing) when there is no address.
 */
export function queueEmail(to, subject, body) {
  if (!to || !/^\S+@\S+\.\S+$/.test(to)) return false;
  run("INSERT INTO outbox(channel, to_addr, subject, body) VALUES ('email', ?, ?, ?)", to, subject, body);
  flushSoon();
  return true;
}

const signOff = (school) => `\n\n— ${school || 'School'} office`;
const schoolName = () => getSetting('school_name', 'School ERP') || 'School ERP';

/** Sent when an account is created with an e-mail address. Includes the temporary password only when one was generated. */
export function welcomeEmail({ name, login, tempPassword }) {
  const school = schoolName();
  const lines = [
    `Dear ${name},`,
    '',
    `An account has been created for you at ${school}.`,
    `Sign in: ${config.appUrl}/login`,
    `Login: ${login}`,
  ];
  if (tempPassword) lines.push(`Temporary password: ${tempPassword}`, 'You will be asked to set a new password the first time you sign in.');
  else lines.push('Use the password your school administrator gave you.');
  return { subject: `Your ${school} account`, body: lines.join('\n') + signOff(school) };
}

export function passwordResetEmail({ name, link, minutes }) {
  const school = schoolName();
  return {
    subject: `Reset your ${school} password`,
    body: [
      `Dear ${name},`, '',
      'We received a request to reset your password.',
      `Open this link within ${minutes} minutes to choose a new one:`, link, '',
      'If you did not ask for this, you can ignore this e-mail. Your password stays the same.',
    ].join('\n') + signOff(school),
  };
}

export function passwordChangedEmail({ name, byAdmin, tempPassword }) {
  const school = schoolName();
  const lines = [`Dear ${name},`, '', byAdmin ? 'Your password was reset by the school administrator.' : 'Your password was changed.'];
  if (tempPassword) lines.push(`Temporary password: ${tempPassword}`, 'Sign in and set a new password straight away.');
  else lines.push('If this was not you, contact the school office immediately.');
  return { subject: `${school}: password ${byAdmin ? 'reset' : 'changed'}`, body: lines.join('\n') + signOff(school) };
}
