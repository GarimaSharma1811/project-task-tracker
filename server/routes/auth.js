const router = require('express').Router();
const bcrypt = require('bcryptjs');
const db = require('../db');
const { HttpError, bad } = require('../lib/errors');
const { createSession, clearSession, requireAuth } = require('../lib/auth');

// Tiny in-memory throttle: 8 failed attempts per email+IP per 15 minutes.
const fails = new Map();
const WINDOW = 15 * 60 * 1000;
const DUMMY = bcrypt.hashSync('not-a-real-password', 10); // keeps timing similar for unknown emails

router.post('/login', (req, res) => {
  const { email, password } = req.body || {};
  if (typeof email !== 'string' || typeof password !== 'string' || !email || !password) throw bad('Email and password are required.');
  const k = `${req.ip}|${email.toLowerCase()}`;
  const rec = (fails.get(k) || []).filter((t) => Date.now() - t < WINDOW);
  if (rec.length >= 8) throw new HttpError(429, 'Too many failed attempts. Try again in a few minutes.');

  const u = db.prepare('SELECT * FROM users WHERE email = ?').get(email.trim());
  const ok = bcrypt.compareSync(password, u ? u.password_hash : DUMMY) && !!u;
  if (!ok) { fails.set(k, [...rec, Date.now()]); throw new HttpError(401, 'Incorrect email or password.'); }
  fails.delete(k);
  createSession(res, u.id, req.secure);
  res.json({ user: { id: u.id, email: u.email, name: u.name, role: u.role } });
});

router.post('/logout', (req, res) => { clearSession(req, res); res.json({ ok: true }); });
// Not behind requireAuth: "nobody is signed in" is a normal answer here, not an error.
router.get('/me', (req, res) => requireAuth(req, res, (err) => res.json({ user: err ? null : req.user })));

module.exports = router;
