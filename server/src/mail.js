// Email (optional): password reset links. Set QC_SMTP_URL (any SMTP provider, e.g. smtps://user:pass@smtp.example.com)
// and QC_PUBLIC_URL (the address people open Agram at). Links are only ever built from QC_PUBLIC_URL,
// never from the request, so nobody can make the server email a link to their own site.
import crypto from 'node:crypto';
import { appendFileSync } from 'node:fs';
import nodemailer from 'nodemailer';
import { hashPassword } from './hashing.js';
import { accounts, now } from './db.js';

accounts.exec(`
CREATE TABLE IF NOT EXISTS password_resets (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
`);

const PUBLIC_URL = (process.env.QC_PUBLIC_URL || '').replace(/\/+$/, '');
const FROM = process.env.QC_MAIL_FROM || 'Agram <no-reply@localhost>';
// Either one URL (QC_SMTP_URL) or separate parts (no special-character encoding needed):
//   QC_SMTP_HOST=smtp-relay.brevo.com  QC_SMTP_PORT=587  QC_SMTP_USER=…@smtp-brevo.com  QC_SMTP_PASS=<SMTP key>
let transport = null;
try {
  if (process.env.QC_SMTP_HOST) {
    const port = Number(process.env.QC_SMTP_PORT || 587);
    transport = nodemailer.createTransport({ host: process.env.QC_SMTP_HOST, port, secure: port === 465, auth: { user: process.env.QC_SMTP_USER, pass: process.env.QC_SMTP_PASS } });
  } else if (process.env.QC_SMTP_URL) {
    transport = nodemailer.createTransport(process.env.QC_SMTP_URL);
  }
} catch (e) { console.error('Email is not set up correctly:', e.message); }

/** What an admin may see about email (never the login or key). */
export const emailStatus = () => ({ enabled: resetAvailable(), from: FROM.replace(/^.*<([^>]+)>.*$/, '$1'), public_url: PUBLIC_URL || null, missing: [!transport && !process.env.QC_MAIL_TEST_LOG && 'email server (QC_SMTP_HOST or QC_SMTP_URL)', !PUBLIC_URL && 'public address (QC_PUBLIC_URL)'].filter(Boolean) });

let lastTest = 0;
/** Send a test email to the admin themself, so setup can be checked in one click. */
export async function sendTestEmail(to) {
  if (!resetAvailable()) throw new Error(`Email isn't switched on yet. Missing: ${emailStatus().missing.join(', ')}.`);
  if (Date.now() - lastTest < 30e3) throw new Error('Please wait 30 seconds between test emails.');
  lastTest = Date.now();
  if (transport && !process.env.QC_MAIL_TEST_LOG) await transport.verify();
  await send(to, 'Agram test email', `It works! Agram can send email from ${FROM}. Password reset links will point to ${PUBLIC_URL}.\n`,
    `<p><b>It works!</b> Agram can send email from ${FROM.replace(/[<>&]/g, '')}.</p><p style="color:#666">Password reset links will point to ${PUBLIC_URL}.</p>`);
}
export const resetAvailable = () => !!PUBLIC_URL && (!!transport || !!process.env.QC_MAIL_TEST_LOG);

async function send(to, subject, text, html) {
  if (process.env.QC_MAIL_TEST_LOG) { appendFileSync(process.env.QC_MAIL_TEST_LOG, `${JSON.stringify({ to, subject, text })}\n`); return; }
  await transport.sendMail({ from: FROM, to, subject, text, html });
}

/**
 * The first name for "Hi …". People choose their own name, and a code goes to an address that isn't confirmed yet, so
 * a "name" holding a link or HTML would let a stranger write their own message in Agram's email. Then it says "there".
 */
export const greetingName = (name) => { const first = String(name || '').trim().split(/\s+/)[0] || ''; return /^[\p{L}\p{M}'’-]{1,40}\.?$/u.test(first) ? first : 'there'; };

const NOTICES = {
  password: ['Your Agram password was changed', 'The password of your Agram account was just changed, and every other device was signed out.'],
  two_step_off: ['Two-step sign-in was turned off', 'Two-step sign-in was just turned off for your Agram account.'],
  admin_reset: ['A team admin reset your Agram password', 'An admin of your team just set a temporary password for your Agram account. Two-step sign-in was turned off and every device was signed out. Sign in with the temporary password they give you, then choose your own in Settings and turn two-step sign-in on again.'],
};
/** Something about the account's security changed: tell the person, in case it wasn't them. */
export async function sendSecurityNotice(account, what) {
  if (!resetAvailable() || !account?.email || !NOTICES[what]) return;
  const [subject, line] = NOTICES[what];
  const help = `If this wasn't you, choose “Forgot password?” on the sign-in page right away (${PUBLIC_URL}/app), then look at Settings → Security.`;
  const first = greetingName(account.name);
  await send(account.email, subject, `Hi ${first},\n\n${line}\n\n${help}\n`, `<p>Hi ${first},</p><p>${line}</p><p>${help}</p>`);
}

/** A link into Agram, always built from QC_PUBLIC_URL (null when this server has no public address). */
export const publicLink = (pathAndQuery) => (PUBLIC_URL ? `${PUBLIC_URL}${pathAndQuery}` : null);

/** An invite to a shared chat with another organisation. Returns whether it was sent. */
export async function sendSharedChatInvite(to, { from, org, chat, note, link }) {
  if (!resetAvailable() || !link) return false;
  const esc = (x) => String(x || '').replace(/[<>&"]/g, '');
  const extra = note ? `\n\n${from} wrote: “${note}”` : '';
  await send(to, `${from} (${org}) invited you to a shared chat on Agram`,
    `Hi,\n\n${from} from ${org} invited you to “${chat}”, a chat between your organisations on Agram.${extra}\n\nOpen the invite: ${link}\n\nYou can join with your own organisation (your admins stay in control of it) or just as yourself. The link works once, for ${7} days, and only for ${to}.\n\nNot expecting this? You can ignore this email.\n`,
    `<p>Hi,</p><p><b>${esc(from)}</b> from <b>${esc(org)}</b> invited you to <b>“${esc(chat)}”</b>, a chat between your organisations on Agram.</p>${note ? `<p style="color:#555">${esc(from)} wrote: “${esc(note)}”</p>` : ''}<p><a href="${esc(link)}" style="display:inline-block;background:#0e8f83;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">Open the invite</a></p><p style="color:#666">You can join with your own organisation (your admins stay in control of it) or just as yourself. The link works once, for 7 days, and only for ${esc(to)}. Not expecting this? You can ignore this email.</p>`);
  return true;
}

/** "New sign-in to your account": sent when someone signs in from a device or network not used before. */
export async function sendLoginAlert(account, req) {
  if (!resetAvailable()) return;
  const { describeDevice, maskIp } = await import('./security.js');
  const when = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });
  const device = describeDevice(req?.headers?.['user-agent']);
  const first = greetingName(account.name);
  const esc = (x) => String(x).replace(/[<>&]/g, '');
  await send(account.email, 'New sign-in to your Agram account',
    `Hi ${first},\n\nYour Agram account was just signed in to from ${device} (network ${maskIp(req?.ip)}) on ${when} IST.\n\nIf this was you, there is nothing to do. If it wasn't, open Agram → Settings → Security, sign that device out, change your password and turn on two-step sign-in.\n`,
    `<p>Hi ${esc(first)},</p><p>Your Agram account was just signed in to from <b>${esc(device)}</b> (network ${esc(maskIp(req?.ip))}) on ${esc(when)} IST.</p><p>If this was you, there is nothing to do. If it wasn't, open Agram → <b>Settings → Security</b>, sign that device out, change your password and turn on two-step sign-in.</p>`);
}

/** A one-time sign-in code by email. */
export async function sendSignInCode(account, code, purpose = 'sign-in') {
  const first = greetingName(account.name);
  const what = purpose === 'verify' ? 'confirm your email address and start using Agram' : purpose === 'setup' ? 'turn on two-step sign-in' : purpose === 'change' ? 'change your security settings' : 'finish signing in';
  await send(account.email, `${code} is your Agram code`,
    `Hi ${first},\n\nYour Agram code is: ${code}\n\nEnter it to ${what}. It works once, for 10 minutes.\n\nDidn't try to sign in? Someone may know your password: change it in Settings → Security. Never share this code with anyone, including people who say they are from Agram.\n`,
    `<p>Hi ${first},</p><p>Your Agram code is:</p><p style="font-size:30px;font-weight:700;letter-spacing:6px;margin:8px 0">${code}</p><p>Enter it to ${what}. It works once, for 10 minutes.</p><p style="color:#666">Didn't try to sign in? Someone may know your password: change it in Settings → Security. Never share this code with anyone, including people who say they are from Agram.</p>`);
}

const hash = (t) => crypto.createHash('sha256').update(t).digest('hex');

/** Email a one-hour reset link. Says nothing about whether the address has an account. */
export async function requestReset(email) {
  if (!resetAvailable()) return;
  const u = accounts.prepare('SELECT * FROM users WHERE email = ?').get(String(email || '').trim());
  if (!u) return;
  // At most 3 live links per person
  accounts.prepare("DELETE FROM password_resets WHERE expires_at < strftime('%Y-%m-%dT%H:%M:%fZ','now')").run();
  if (accounts.prepare('SELECT COUNT(*) c FROM password_resets WHERE user_id = ?').get(u.id).c >= 3) return;
  const token = crypto.randomBytes(32).toString('base64url');
  accounts.prepare('INSERT INTO password_resets (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(hash(token), u.id, new Date(Date.now() + 3600e3).toISOString());
  const link = `${PUBLIC_URL}/?reset=${token}`;
  const first = greetingName(u.name);
  await send(u.email, 'Reset your Agram password',
    `Hi ${first},\n\nSomeone asked to reset the password for your Agram account. If it was you, open this link within the next hour:\n\n${link}\n\nIf it wasn't you, you can ignore this email; your password stays the same.\n`,
    `<p>Hi ${first.replace(/[<>&]/g, '')},</p><p>Someone asked to reset the password for your Agram account. If it was you, open this link within the next hour:</p><p><a href="${link}">Choose a new password</a></p><p style="color:#666">If it wasn't you, you can ignore this email; your password stays the same.</p>`);
}

/** Set a new password with a reset link. Signs the account out everywhere. Returns the account or an error. */
export async function completeReset(token, password) {
  if (!token || String(password || '').length < 8) return { error: 'Choose a password of at least 8 characters' };
  // Used up the moment it's checked, so the same link can never work twice (even with two quick clicks)
  const row = accounts.prepare('DELETE FROM password_resets WHERE token_hash = ? RETURNING *').get(hash(String(token)));
  if (!row || row.expires_at < now()) return { error: 'That reset link has expired or was already used. Ask for a new one.' };
  const hashed = await hashPassword(password);
  accounts.prepare('UPDATE users SET password_hash = ?, token_version = token_version + 1 WHERE id = ?').run(hashed, row.user_id);
  accounts.prepare('DELETE FROM password_resets WHERE user_id = ?').run(row.user_id);
  return { account: accounts.prepare('SELECT * FROM users WHERE id = ?').get(row.user_id) };
}
