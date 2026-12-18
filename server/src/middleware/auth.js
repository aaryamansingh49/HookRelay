import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { HttpError } from '../lib/http.js';
import { query } from '../db/pool.js';

export function signToken(user) {
  return jwt.sign({ sub: user.id }, config.jwtSecret, { expiresIn: config.jwtExpiresIn });
}

export async function requireAuth(req, _res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return next(new HttpError(401, 'Not signed in'));
  let payload;
  try {
    payload = jwt.verify(token, config.jwtSecret);
  } catch {
    return next(new HttpError(401, 'Session expired, please sign in again'));
  }
  try {
    // Tokens issued before the last password change are revoked (reset = log out everywhere)
    const { rows } = await query('SELECT password_changed_at FROM users WHERE id = $1', [payload.sub]);
    if (!rows[0]) return next(new HttpError(401, 'Account no longer exists'));
    const changed = rows[0].password_changed_at;
    if (changed && payload.iat < Math.floor(changed.getTime() / 1000)) {
      return next(new HttpError(401, 'Your password was changed. Please sign in again.'));
    }
    req.userId = payload.sub;
    next();
  } catch (err) {
    next(err);
  }
}
