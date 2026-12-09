// Contraseñas (scrypt), sesiones en base de datos y cookies.
const crypto = require('crypto');
const { q, one } = require('./db');

const COOKIE = 'tsid';
const SESSION_DAYS = 30;

function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(pw, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}
function verifyPassword(pw, stored) {
  const [alg, saltHex, hashHex] = String(stored || '').split('$');
  if (alg !== 'scrypt' || !saltHex || !hashHex) return false;
  const hash = crypto.scryptSync(pw, Buffer.from(saltHex, 'hex'), 64, { N: 16384, r: 8, p: 1 });
  const expected = Buffer.from(hashHex, 'hex');
  return expected.length === hash.length && crypto.timingSafeEqual(expected, hash);
}

const sha256 = s => crypto.createHash('sha256').update(s).digest('hex');

function parseCookies(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}
function isHttps(req) { return (req.headers['x-forwarded-proto'] || req.protocol || '').split(',')[0] === 'https'; }

async function createSession(res, req, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const expires = new Date(Date.now() + SESSION_DAYS * 864e5);
  await q('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)', [sha256(token), userId, expires]);
  res.setHeader('Set-Cookie', `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${isHttps(req) ? '; Secure' : ''}`);
}
async function destroySession(res, req) {
  const token = parseCookies(req.headers.cookie)[COOKIE];
  if (token) await q('DELETE FROM sessions WHERE token_hash = ?', [sha256(token)]);
  res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
}
async function userFromCookieHeader(cookieHeader) {
  const token = parseCookies(cookieHeader)[COOKIE];
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  return one(
    `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.expires_at > UTC_TIMESTAMP()`, [sha256(token)]);
}

// Middleware: carga req.user si hay sesión
async function loadUser(req, res, next) {
  try { req.user = await userFromCookieHeader(req.headers.cookie); } catch (e) { req.user = null; }
  next();
}
const requireUser = (req, res, next) => req.user ? next() : res.status(401).json({ error: 'Inicia sesión para continuar.' });
const requireAdmin = (req, res, next) => req.user?.role === 'admin' ? next() : res.status(403).json({ error: 'Solo para administradores.' });

// Límite simple de intentos de inicio de sesión
const attempts = new Map();
function tooManyAttempts(key) {
  const now = Date.now();
  const a = (attempts.get(key) || []).filter(t => now - t < 15 * 60 * 1000);
  attempts.set(key, a);
  return a.length >= 10;
}
function noteAttempt(key) { const a = attempts.get(key) || []; a.push(Date.now()); attempts.set(key, a); }
function clearAttempts(key) { attempts.delete(key); }

module.exports = {
  hashPassword, verifyPassword, createSession, destroySession, userFromCookieHeader,
  loadUser, requireUser, requireAdmin, tooManyAttempts, noteAttempt, clearAttempts,
};
