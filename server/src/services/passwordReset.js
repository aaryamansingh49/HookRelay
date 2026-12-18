import crypto from 'node:crypto';
import { config } from '../config.js';
import { sendMail } from '../lib/mailer.js';

export const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');
export const newResetToken = () => crypto.randomBytes(32).toString('base64url');

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function resetEmail({ name, link, ttlMinutes }) {
  const text = [
    `Hi ${name},`,
    '',
    'Someone (hopefully you) asked to reset your HookRelay password.',
    `Open this link to choose a new password. It works once and expires in ${ttlMinutes} minutes:`,
    '',
    link,
    '',
    "If you didn't ask for this, ignore this email. Your password stays the same.",
  ].join('\n');

  const html = `<!doctype html><html><body style="margin:0;background:#f1f5f9;font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#0f172a">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
    <table role="presentation" width="100%" style="max-width:480px;background:#ffffff;border-radius:12px;border:1px solid #e2e8f0">
      <tr><td style="padding:28px 28px 8px;font-size:18px;font-weight:700">HookRelay</td></tr>
      <tr><td style="padding:8px 28px;font-size:15px;line-height:1.6">
        <p style="margin:0 0 12px">Hi ${escapeHtml(name)},</p>
        <p style="margin:0 0 20px">Someone (hopefully you) asked to reset your password. The link works once and expires in <strong>${ttlMinutes} minutes</strong>.</p>
        <p style="margin:0 0 24px"><a href="${escapeHtml(link)}" style="display:inline-block;background:#16a34a;color:#ffffff;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:8px">Reset password</a></p>
        <p style="margin:0 0 8px;font-size:13px;color:#475569">Button not working? Copy this link into your browser:</p>
        <p style="margin:0 0 20px;font-size:12px;word-break:break-all;color:#475569">${escapeHtml(link)}</p>
        <p style="margin:0 0 24px;font-size:13px;color:#475569">If you didn't ask for this, ignore this email. Your password stays the same.</p>
      </td></tr>
    </table>
  </td></tr></table></body></html>`;

  return { subject: 'Reset your HookRelay password', text, html };
}

export async function sendResetEmail(user, token) {
  const link = `${config.appUrl}/reset-password?token=${encodeURIComponent(token)}`;
  const { subject, text, html } = resetEmail({ name: user.name, link, ttlMinutes: config.resetTokenTtlMinutes });
  await sendMail({ to: user.email, toName: user.name, subject, text, html }, {
    driver: config.mailDriver,
    apiKey: config.brevoApiKey,
    baseUrl: config.mailpitUrl,
    from: config.mailFrom,
    fromName: config.mailFromName,
  });
}
