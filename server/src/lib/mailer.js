/**
 * Email over HTTPS only. Free hosts (Render free, Railway hobby) block SMTP ports 25/465/587,
 * so Nodemailer/SMTP times out after deploy. HTTP APIs use port 443, which is never blocked.
 *
 * Drivers: console | mailpit | brevo
 */

export function buildBrevoRequest(msg, { apiKey, from, fromName }) {
  return {
    url: 'https://api.brevo.com/v3/smtp/email',
    init: {
      method: 'POST',
      headers: { 'api-key': apiKey, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        sender: { email: from, name: fromName },
        to: [{ email: msg.to, ...(msg.toName ? { name: msg.toName } : {}) }],
        subject: msg.subject,
        htmlContent: msg.html,
        textContent: msg.text,
      }),
    },
  };
}

export function buildMailpitRequest(msg, { baseUrl, from, fromName }) {
  return {
    url: `${baseUrl}/api/v1/send`,
    init: {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        From: { Email: from, Name: fromName },
        To: [{ Email: msg.to, Name: msg.toName || '' }],
        Subject: msg.subject,
        Text: msg.text,
        HTML: msg.html,
      }),
    },
  };
}

/**
 * Send one email. Throws on failure.
 * opts lets tests inject config and fetch.
 */
export async function sendMail(msg, opts) {
  const { driver, fetchImpl = fetch } = opts;
  if (driver === 'console') {
    console.log(`\n[mail:console] To: ${msg.to}\nSubject: ${msg.subject}\n${msg.text}\n`);
    return { driver };
  }
  let req;
  if (driver === 'brevo') {
    if (!opts.apiKey) throw new Error('BREVO_API_KEY is not set');
    req = buildBrevoRequest(msg, opts);
  } else if (driver === 'mailpit') {
    req = buildMailpitRequest(msg, opts);
  } else {
    throw new Error(`Unknown MAIL_DRIVER "${driver}" (use console, mailpit or brevo)`);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const res = await fetchImpl(req.url, { ...req.init, signal: controller.signal });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`${driver} responded ${res.status}: ${body.slice(0, 300)}`);
    }
    return { driver };
  } finally {
    clearTimeout(timer);
  }
}
