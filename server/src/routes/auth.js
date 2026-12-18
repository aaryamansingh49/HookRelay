import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { query } from '../db/pool.js';
import { ah, parse, HttpError } from '../lib/http.js';
import { signToken, requireAuth } from '../middleware/auth.js';
import { ipLimiter, hit } from '../lib/rateLimit.js';
import { pool } from '../db/pool.js';
import { config } from '../config.js';
import { hashToken, newResetToken, sendResetEmail } from '../services/passwordReset.js';

const router = Router();
const userOut = (u) => ({ id: u.id, name: u.name, email: u.email, createdAt: u.created_at });

const registerSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(80),
  email: z.string().trim().toLowerCase().email('Enter a valid email'),
  password: z.string().min(8, 'Use at least 8 characters').max(200),
});
const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid email'),
  password: z.string().min(1, 'Password is required'),
});

router.post('/register', ipLimiter('register', 10), ah(async (req, res) => {
  const { name, email, password } = parse(registerSchema, req.body);
  const hash = await bcrypt.hash(password, 10);
  const { rows } = await query(
    `INSERT INTO users (name, email, password_hash) VALUES ($1, $2, $3)
     ON CONFLICT (email) DO NOTHING RETURNING *`,
    [name, email, hash],
  );
  if (!rows[0]) throw new HttpError(409, 'An account with this email already exists', { email: 'Already registered' });
  res.status(201).json({ token: signToken(rows[0]), user: userOut(rows[0]) });
}));

router.post('/login', ipLimiter('login', 20), ah(async (req, res) => {
  const { email, password } = parse(loginSchema, req.body);
  const { rows } = await query('SELECT * FROM users WHERE email = $1', [email]);
  const user = rows[0];
  // Always run bcrypt so response time doesn't reveal whether the email exists
  const ok = await bcrypt.compare(password, user?.password_hash ?? '$2a$10$invalidinvalidinvalidinvalidinvalidinvalidinvalidinv');
  if (!user || !ok) throw new HttpError(401, 'Email or password is incorrect');
  res.json({ token: signToken(user), user: userOut(user) });
}));

router.get('/me', requireAuth, ah(async (req, res) => {
  const { rows } = await query('SELECT * FROM users WHERE id = $1', [req.userId]);
  if (!rows[0]) throw new HttpError(401, 'Account no longer exists');
  res.json({ user: userOut(rows[0]) });
}));

// ---- Forgot / reset password ----

const forgotSchema = z.object({ email: z.string().trim().toLowerCase().email('Enter a valid email') });
const resetSchema = z.object({
  token: z.string().min(20, 'Reset link is invalid').max(200),
  password: z.string().min(8, 'Use at least 8 characters').max(200),
});
const GENERIC_SENT = 'If an account exists for that email, a reset link is on its way.';

router.post('/forgot-password', ipLimiter('forgot-ip', 10, 15 * 60), ah(async (req, res) => {
  const { email } = parse(forgotSchema, req.body);

  // Same answer whether or not the email exists, so nobody can probe which emails are registered
  res.json({ message: GENERIC_SENT });

  // Everything below runs after the response, so timing doesn't leak existence either
  try {
    const perEmail = await hit(`forgot-email:${email}`, 3, 15 * 60);
    if (!perEmail.allowed) return;
    const { rows } = await query('SELECT id, name, email FROM users WHERE email = $1', [email]);
    const user = rows[0];
    if (!user) return;

    const token = newResetToken();
    await query('DELETE FROM password_resets WHERE user_id = $1 AND used_at IS NULL', [user.id]); // only latest link works
    await query(
      `INSERT INTO password_resets (user_id, token_hash, expires_at, requested_ip)
       VALUES ($1, $2, now() + ($3 || ' minutes')::interval, $4)`,
      [user.id, hashToken(token), String(config.resetTokenTtlMinutes), req.ip],
    );
    await sendResetEmail(user, token);
  } catch (err) {
    console.error('[auth] forgot-password failed:', err.message);
  }
}));

// Lets the reset page say "link expired" before the user types a new password
router.get('/reset-password/validate', ah(async (req, res) => {
  const token = String(req.query.token || '');
  if (token.length < 20) return res.json({ valid: false });
  const { rows } = await query(
    'SELECT 1 FROM password_resets WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now()',
    [hashToken(token)],
  );
  res.json({ valid: rows.length > 0 });
}));

router.post('/reset-password', ipLimiter('reset', 20, 15 * 60), ah(async (req, res) => {
  const { token, password } = parse(resetSchema, req.body);
  const hash = await bcrypt.hash(password, 10);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // Lock the row so the same link can't be used twice in parallel
    const { rows } = await client.query(
      `SELECT id, user_id FROM password_resets
        WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now() FOR UPDATE`,
      [hashToken(token)],
    );
    if (!rows[0]) {
      await client.query('ROLLBACK');
      throw new HttpError(400, 'This reset link is invalid or has expired. Request a new one.');
    }
    const { rows: [user] } = await client.query(
      'UPDATE users SET password_hash = $2, password_changed_at = now() WHERE id = $1 RETURNING *',
      [rows[0].user_id, hash],
    );
    await client.query('UPDATE password_resets SET used_at = now() WHERE id = $1', [rows[0].id]);
    await client.query('DELETE FROM password_resets WHERE user_id = $1 AND used_at IS NULL', [user.id]);
    await client.query('COMMIT');
    // Sign them straight in with a fresh token (old tokens are now rejected)
    res.json({ token: signToken(user), user: userOut(user) });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}));

export default router;
