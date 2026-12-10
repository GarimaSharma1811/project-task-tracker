const crypto = require('crypto');
const db = require('../db');
const { HttpError, forbidden } = require('./errors');

const COOKIE = 'sid';
const TTL_DAYS = 7;

const parseCookies = (h = '') =>
  Object.fromEntries(h.split(';').map((c) => c.trim().split(/=(.*)/s).slice(0, 2)).filter(([k]) => k));

function createSession(res, userId, secure) {
  const token = crypto.randomBytes(32).toString('hex');
  const expires = new Date(Date.now() + TTL_DAYS * 864e5);
  db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?,?,?)').run(token, userId, expires.toISOString());
  res.cookie(COOKIE, token, { httpOnly: true, sameSite: 'lax', secure, expires, path: '/' });
}

function clearSession(req, res) {
  const token = parseCookies(req.headers.cookie)[COOKIE];
  if (token) db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
  res.clearCookie(COOKIE, { path: '/' });
}

// Resolves the session cookie to a user, or answers 401. Role is read from the DB on every
// request, so demoting a user takes effect immediately.
function requireAuth(req, res, next) {
  const token = parseCookies(req.headers.cookie)[COOKIE];
  const row = token && db.prepare(`SELECT u.id, u.email, u.name, u.role FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token = ? AND s.expires_at > ?`).get(token, new Date().toISOString());
  if (!row) return next(new HttpError(401, 'Please sign in.'));
  req.user = row;
  next();
}

const requireManager = (req, res, next) =>
  req.user.role === 'manager' ? next() : next(forbidden('Only managers can do that.'));

module.exports = { requireAuth, requireManager, createSession, clearSession };
