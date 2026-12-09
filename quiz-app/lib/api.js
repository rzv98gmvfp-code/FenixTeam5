// API REST: cuentas, trivias, plantillas, historial, pagos y administración.
const express = require('express');
const crypto = require('crypto');
const { q, one, getSettings, setSetting, log } = require('./db');
const auth = require('./auth');
const { PLANS, planOf } = require('./plans');
const dlocal = require('./dlocal');
const mail = require('./mail');
const ACT = require('./activities');

const router = express.Router();
const ADMIN_EMAILS = (process.env.ADMIN_EMAILS || '').toLowerCase().split(',').map(s => s.trim()).filter(Boolean);
const AVATARS = ['🦊', '🐼', '🐯', '🦁', '🐸', '🐵', '🦄', '🐙', '🐳', '🦉', '🐧', '🐨', '🐶', '🐱', '🐰', '🐻', '🦖', '🐝', '🦋', '🐢', '🚀', '⚡', '🔥', '🌟'];

const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const publicUrl = req => (process.env.PUBLIC_URL || `${(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0]}://${req.headers['x-forwarded-host'] || req.headers.host}`).replace(/\/$/, '');
const isEmail = e => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e);

// ---------- Utilidades de trivias ----------
function cleanImage(img) {
  if (typeof img !== 'string' || !img) return null;
  if (/^data:image\/(png|jpe?g|gif|webp);base64,[A-Za-z0-9+/=]+$/.test(img) && img.length < 2_000_000) return img;
  if (/^https:\/\/\S+$/i.test(img) && img.length < 1000) return img;
  return null;
}
function cleanQuestions(raw, plan) {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 200).map(qq => ACT.isActivity(qq) ? ACT.cleanForStorage(qq) : ({
    text: String(qq?.text || '').slice(0, 300),
    options: [0, 1, 2, 3].map(i => String(qq?.options?.[i] ?? '').slice(0, 120)),
    correct: [0, 1, 2, 3].includes(Number(qq?.correct)) ? Number(qq.correct) : 0,
    time: plan.customTime ? Math.min(120, Math.max(0, parseInt(qq?.time, 10) || 0)) : 0,
    image: plan.images ? cleanImage(qq?.image) : null,
  }));
}
const isComplete = qq => ACT.isComplete(qq);
function quizSummary(row) {
  let qs = [];
  try { qs = JSON.parse(row.questions); } catch {}
  return {
    id: row.id, title: row.title, description: row.description, timeLimit: row.time_limit,
    questionsCount: qs.length, completeCount: qs.filter(isComplete).length, imagesCount: qs.filter(x => x.image).length,
    activitiesCount: qs.filter(x => ACT.isActivity(x) && isComplete(x)).length,
    plays: row.plays, isTemplate: !!row.is_template, templateTier: row.template_tier, templateCategory: row.template_category,
    createdAt: row.created_at, updatedAt: row.updated_at,
  };
}
function quizFull(row) { return { ...quizSummary(row), questions: JSON.parse(row.questions || '[]') }; }

function publicUser(u) {
  const plan = planOf(u);
  return {
    id: u.id, email: u.email, name: u.name, avatar: u.avatar, organization: u.organization, role: u.role,
    createdAt: u.created_at, emailVerified: !!u.email_verified_at, proUntil: u.pro_until, trialUntil: u.trial_until, subscriptionActive: !!u.subscription_active,
    plan: { key: plan.key, name: plan.name, status: plan.status, until: plan.until || null },
    limits: plan,
  };
}

router.use(express.json({ limit: '25mb' }));

const HOUR = 3600 * 1000;
async function sendVerification(req, user) {
  const s = await getSettings();
  const token = await auth.createUserToken(user.id, 'verify', 7 * 24 * HOUR);
  const base = publicUrl(req);
  const t = mail.templates.verify(base, user, `${base}/api/auth/verify?token=${token}`, user.trial_until ? s.trial_days : 0);
  return mail.send({ to: user.email, ...t });
}
async function sendReset(req, user) {
  const token = await auth.createUserToken(user.id, 'reset', HOUR);
  const base = publicUrl(req);
  const t = mail.templates.reset(base, user, `${base}/login?reset=${token}`);
  return mail.send({ to: user.email, ...t });
}

// ======================= Público =======================
router.get('/public/plans', wrap(async (req, res) => {
  const s = await getSettings();
  res.json({ price: s.pro_price, currency: s.currency, trialDays: s.trial_days, plans: PLANS });
}));

// ======================= Cuentas =======================
router.post('/auth/register', wrap(async (req, res) => {
  const name = String(req.body.name || '').trim().slice(0, 80);
  const email = String(req.body.email || '').trim().toLowerCase().slice(0, 190);
  const password = String(req.body.password || '');
  const organization = String(req.body.organization || '').trim().slice(0, 120) || null;
  if (!name) return res.status(400).json({ error: 'Escribe tu nombre.' });
  if (!isEmail(email)) return res.status(400).json({ error: 'Escribe un correo válido.' });
  if (password.length < 8) return res.status(400).json({ error: 'La contraseña debe tener al menos 8 caracteres.' });
  if (auth.tooManyAttempts('reg:' + req.ip)) return res.status(429).json({ error: 'Demasiados intentos. Espera unos minutos.' });
  auth.noteAttempt('reg:' + req.ip);
  if (await one('SELECT id FROM users WHERE email = ?', [email])) return res.status(409).json({ error: 'Ya existe una cuenta con ese correo. Inicia sesión.' });
  const s = await getSettings();
  const role = ADMIN_EMAILS.includes(email) ? 'admin' : 'user';
  const trial = role === 'user' && s.trial_days > 0 ? new Date(Date.now() + s.trial_days * 864e5) : null;
  const avatar = AVATARS[crypto.randomInt(AVATARS.length)];
  const r = await q('INSERT INTO users (email, name, password_hash, role, avatar, organization, trial_until, last_login_at) VALUES (?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())',
    [email, name, auth.hashPassword(password), role, avatar, organization, trial]);
  await auth.createSession(res, req, r.insertId);
  await log(r.insertId, 'signup');
  await log(r.insertId, 'login');
  const user = await one('SELECT * FROM users WHERE id = ?', [r.insertId]);
  sendVerification(req, user).catch(e => console.error('[mail] verificación', e.message));
  res.json({ ok: true });
}));

router.post('/auth/login', wrap(async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  const key = 'login:' + email;
  if (auth.tooManyAttempts(key) || auth.tooManyAttempts('ip:' + req.ip)) return res.status(429).json({ error: 'Demasiados intentos. Espera 15 minutos.' });
  const user = await one('SELECT * FROM users WHERE email = ?', [email]);
  if (!user || !auth.verifyPassword(password, user.password_hash)) {
    auth.noteAttempt(key); auth.noteAttempt('ip:' + req.ip);
    return res.status(401).json({ error: 'Correo o contraseña incorrectos.' });
  }
  auth.clearAttempts(key);
  if (ADMIN_EMAILS.includes(email) && user.role !== 'admin') await q("UPDATE users SET role = 'admin' WHERE id = ?", [user.id]);
  await q('UPDATE users SET last_login_at = UTC_TIMESTAMP() WHERE id = ?', [user.id]);
  await auth.createSession(res, req, user.id);
  await log(user.id, 'login');
  res.json({ ok: true });
}));

// Olvidé mi contraseña: siempre responde lo mismo para no revelar qué correos existen
router.post('/auth/forgot', wrap(async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  if (!isEmail(email)) return res.status(400).json({ error: 'Escribe un correo válido.' });
  if (auth.tooManyAttempts('forgot:' + req.ip) || auth.tooManyAttempts('forgot:' + email)) return res.status(429).json({ error: 'Demasiadas solicitudes. Espera unos minutos.' });
  auth.noteAttempt('forgot:' + req.ip); auth.noteAttempt('forgot:' + email);
  const user = await one('SELECT * FROM users WHERE email = ?', [email]);
  if (user) {
    await sendReset(req, user).catch(e => console.error('[mail] reset', e.message));
    await log(user.id, 'password_reset_requested');
  }
  res.json({ ok: true });
}));

router.post('/auth/reset', wrap(async (req, res) => {
  const password = String(req.body.password || '');
  if (password.length < 8) return res.status(400).json({ error: 'La contraseña debe tener al menos 8 caracteres.' });
  const userId = await auth.consumeUserToken(req.body.token, 'reset');
  if (!userId) return res.status(400).json({ error: 'La liga ya no es válida (caduca en 1 hora y solo se puede usar una vez). Pide una nueva.' });
  // Quien recibió el correo demostró que es dueño de la cuenta: también queda verificado
  await q('UPDATE users SET password_hash = ?, email_verified_at = COALESCE(email_verified_at, UTC_TIMESTAMP()) WHERE id = ?', [auth.hashPassword(password), userId]);
  await auth.destroyAllSessions(userId);
  await auth.createSession(res, req, userId);
  await log(userId, 'password_reset');
  res.json({ ok: true });
}));

// Liga del correo de confirmación
router.get('/auth/verify', wrap(async (req, res) => {
  const userId = await auth.consumeUserToken(req.query.token, 'verify');
  if (!userId) return res.redirect('/login?verificado=error');
  await q('UPDATE users SET email_verified_at = COALESCE(email_verified_at, UTC_TIMESTAMP()) WHERE id = ?', [userId]);
  await log(userId, 'email_verified');
  res.redirect('/host?verificado=1');
}));

router.post('/auth/logout', wrap(async (req, res) => { await auth.destroySession(res, req); res.json({ ok: true }); }));

router.use(auth.loadUser);

router.get('/me', wrap(async (req, res) => {
  if (!req.user) return res.json({ user: null });
  const u = req.user;
  const stats = await one(`SELECT COUNT(*) games, COALESCE(SUM(players_count),0) players, COALESCE(SUM(questions_count),0) questions FROM games WHERE user_id = ?`, [u.id]);
  const quizzes = await one('SELECT COUNT(*) n FROM quizzes WHERE user_id = ?', [u.id]);
  const s = await getSettings();
  res.json({ user: publicUser(u), stats: { games: Number(stats.games), players: Number(stats.players), questions: Number(stats.questions), quizzes: Number(quizzes.n) }, price: s.pro_price, currency: s.currency });
}));

router.patch('/me', auth.requireUser, wrap(async (req, res) => {
  const name = String(req.body.name ?? req.user.name).trim().slice(0, 80) || req.user.name;
  const avatar = AVATARS.includes(req.body.avatar) ? req.body.avatar : req.user.avatar;
  const organization = req.body.organization === undefined ? req.user.organization : (String(req.body.organization).trim().slice(0, 120) || null);
  await q('UPDATE users SET name = ?, avatar = ?, organization = ? WHERE id = ?', [name, avatar, organization, req.user.id]);
  res.json({ ok: true });
}));

router.post('/me/verify', auth.requireUser, wrap(async (req, res) => {
  if (req.user.email_verified_at) return res.json({ ok: true, already: true });
  if (auth.tooManyAttempts('verify:' + req.user.id)) return res.status(429).json({ error: 'Ya enviamos varios correos. Revisa tu bandeja (y spam) o espera unos minutos.' });
  auth.noteAttempt('verify:' + req.user.id);
  const r = await sendVerification(req, req.user);
  if (!r.ok) return res.status(503).json({ error: 'No se pudo enviar el correo en este momento. Intenta más tarde.' });
  res.json({ ok: true });
}));

router.post('/me/password', auth.requireUser, wrap(async (req, res) => {
  if (!auth.verifyPassword(String(req.body.current || ''), req.user.password_hash)) return res.status(400).json({ error: 'La contraseña actual no es correcta.' });
  const next = String(req.body.next || '');
  if (next.length < 8) return res.status(400).json({ error: 'La nueva contraseña debe tener al menos 8 caracteres.' });
  await q('UPDATE users SET password_hash = ? WHERE id = ?', [auth.hashPassword(next), req.user.id]);
  res.json({ ok: true });
}));

// ======================= Trivias =======================
router.get('/quizzes', auth.requireUser, wrap(async (req, res) => {
  const rows = await q('SELECT * FROM quizzes WHERE user_id = ? ORDER BY updated_at DESC', [req.user.id]);
  res.json({ quizzes: rows.map(quizSummary) });
}));

router.get('/quizzes/:id', auth.requireUser, wrap(async (req, res) => {
  const row = await one('SELECT * FROM quizzes WHERE id = ? AND user_id = ?', [req.params.id, req.user.id]);
  if (!row) return res.status(404).json({ error: 'Trivia no encontrada.' });
  res.json({ quiz: quizFull(row) });
}));

async function checkQuizLimits(user, plan, questions, isNew) {
  if (isNew) {
    const n = (await one('SELECT COUNT(*) n FROM quizzes WHERE user_id = ?', [user.id])).n;
    if (n >= plan.maxQuizzes) return `Tu plan ${plan.name} permite hasta ${plan.maxQuizzes} trivias. Pásate a Pro para crear más.`;
  }
  if (questions.length > plan.maxQuestions) return `Tu plan ${plan.name} permite hasta ${plan.maxQuestions} preguntas por trivia. Pásate a Pro para agregar más.`;
  return null;
}

router.post('/quizzes', auth.requireUser, wrap(async (req, res) => {
  const plan = planOf(req.user);
  const questions = cleanQuestions(req.body.questions || [{}], plan);
  const err = await checkQuizLimits(req.user, plan, questions, true);
  if (err) return res.status(403).json({ error: err, upgrade: true });
  const id = crypto.randomUUID();
  await q('INSERT INTO quizzes (id, user_id, title, description, time_limit, questions) VALUES (?, ?, ?, ?, ?, ?)',
    [id, req.user.id, String(req.body.title || 'Nueva trivia').slice(0, 120), String(req.body.description || '').slice(0, 300),
     Math.min(120, Math.max(5, parseInt(req.body.timeLimit, 10) || 20)), JSON.stringify(questions)]);
  await log(req.user.id, 'quiz_created', id);
  res.json({ quiz: quizFull(await one('SELECT * FROM quizzes WHERE id = ?', [id])) });
}));

router.put('/quizzes/:id', auth.requireUser, wrap(async (req, res) => {
  const row = await one('SELECT * FROM quizzes WHERE id = ? AND user_id = ?', [req.params.id, req.user.id]);
  if (!row) return res.status(404).json({ error: 'Trivia no encontrada.' });
  const plan = planOf(req.user);
  const questions = cleanQuestions(req.body.questions || [], plan);
  const err = await checkQuizLimits(req.user, plan, questions, false);
  if (err) return res.status(403).json({ error: err, upgrade: true });
  await q('UPDATE quizzes SET title = ?, description = ?, time_limit = ?, questions = ?, updated_at = UTC_TIMESTAMP() WHERE id = ?',
    [String(req.body.title || row.title).slice(0, 120), String(req.body.description ?? row.description).slice(0, 300),
     Math.min(120, Math.max(5, parseInt(req.body.timeLimit, 10) || row.time_limit)), JSON.stringify(questions), row.id]);
  res.json({ quiz: quizFull(await one('SELECT * FROM quizzes WHERE id = ?', [row.id])) });
}));

router.delete('/quizzes/:id', auth.requireUser, wrap(async (req, res) => {
  await q('DELETE FROM quizzes WHERE id = ? AND user_id = ?', [req.params.id, req.user.id]);
  res.json({ ok: true });
}));

router.post('/quizzes/:id/duplicate', auth.requireUser, wrap(async (req, res) => {
  const row = await one('SELECT * FROM quizzes WHERE id = ? AND user_id = ?', [req.params.id, req.user.id]);
  if (!row) return res.status(404).json({ error: 'Trivia no encontrada.' });
  const plan = planOf(req.user);
  const err = await checkQuizLimits(req.user, plan, [], true);
  if (err) return res.status(403).json({ error: err, upgrade: true });
  const id = crypto.randomUUID();
  await q('INSERT INTO quizzes (id, user_id, title, description, time_limit, questions) VALUES (?, ?, ?, ?, ?, ?)',
    [id, req.user.id, (row.title + ' (copia)').slice(0, 120), row.description, row.time_limit, row.questions]);
  res.json({ ok: true, id });
}));

// ======================= Plantillas =======================
router.get('/templates', auth.requireUser, wrap(async (req, res) => {
  const plan = planOf(req.user);
  const rows = await q('SELECT * FROM quizzes WHERE is_template = 1 ORDER BY template_tier, template_category, title');
  res.json({ templates: rows.map(r => ({ ...quizSummary(r), locked: r.template_tier === 'pro' && !plan.proTemplates })) });
}));

router.get('/templates/:id', auth.requireUser, wrap(async (req, res) => {
  const row = await one('SELECT * FROM quizzes WHERE id = ? AND is_template = 1', [req.params.id]);
  if (!row) return res.status(404).json({ error: 'Plantilla no encontrada.' });
  const full = quizFull(row);
  const plan = planOf(req.user);
  const locked = row.template_tier === 'pro' && !plan.proTemplates;
  // Vista previa: el plan Básico ve solo 3 preguntas de las plantillas Pro
  res.json({ template: { ...full, locked, questions: locked ? full.questions.slice(0, 3) : full.questions } });
}));

router.post('/templates/:id/use', auth.requireUser, wrap(async (req, res) => {
  const row = await one('SELECT * FROM quizzes WHERE id = ? AND is_template = 1', [req.params.id]);
  if (!row) return res.status(404).json({ error: 'Plantilla no encontrada.' });
  const plan = planOf(req.user);
  if (row.template_tier === 'pro' && !plan.proTemplates) return res.status(403).json({ error: 'Esta plantilla es exclusiva del plan Pro.', upgrade: true });
  const err = await checkQuizLimits(req.user, plan, [], true);
  if (err) return res.status(403).json({ error: err, upgrade: true });
  let qs = JSON.parse(row.questions);
  if (qs.length > plan.maxQuestions) qs = qs.slice(0, plan.maxQuestions);
  const id = crypto.randomUUID();
  await q('INSERT INTO quizzes (id, user_id, title, description, time_limit, questions, source_template_id) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [id, req.user.id, row.title, row.description, row.time_limit, JSON.stringify(cleanQuestions(qs, plan)), row.id]);
  await log(req.user.id, 'template_used', row.title);
  res.json({ ok: true, id });
}));

// ======================= Historial =======================
router.get('/games', auth.requireUser, wrap(async (req, res) => {
  const plan = planOf(req.user);
  const rows = await q(`SELECT id, quiz_id, title, pin, players_count, questions_count, winner_name, started_at, finished_at
    FROM games WHERE user_id = ? ORDER BY started_at DESC LIMIT ?`, [req.user.id, plan.historyLimit]);
  const total = (await one('SELECT COUNT(*) n FROM games WHERE user_id = ?', [req.user.id])).n;
  res.json({ games: rows, total: Number(total), limited: Number(total) > rows.length, detail: plan.historyDetail });
}));

router.get('/games/:id', auth.requireUser, wrap(async (req, res) => {
  const row = await one('SELECT * FROM games WHERE id = ? AND user_id = ?', [req.params.id, req.user.id]);
  if (!row) return res.status(404).json({ error: 'Partida no encontrada.' });
  const plan = planOf(req.user);
  const results = JSON.parse(row.results || '{}');
  if (!plan.historyDetail) results.questions = null; // detalle por pregunta: solo Pro
  res.json({ game: { ...row, results, detailLocked: !plan.historyDetail } });
}));

// ======================= Suscripción (dLocal Go) =======================
router.get('/billing', auth.requireUser, wrap(async (req, res) => {
  const s = await getSettings();
  const url = await dlocal.subscribeUrlFor(req.user).catch(() => null);
  const needsVerify = !req.user.email_verified_at && req.user.role !== 'admin';
  const payments = await q('SELECT amount, currency, status, created_at FROM payments WHERE user_id = ? ORDER BY created_at DESC LIMIT 24', [req.user.id]);
  res.json({ price: s.pro_price, currency: s.currency, available: !!url, needsVerify, subscribeUrl: needsVerify ? null : url, user: publicUser(req.user), payments });
}));

router.post('/billing/sync', auth.requireUser, wrap(async (req, res) => {
  const r = await dlocal.reconcile().catch(e => ({ ok: false, error: e.message }));
  const user = await one('SELECT * FROM users WHERE id = ?', [req.user.id]);
  res.json({ sync: r, user: publicUser(user) });
}));

router.post('/billing/cancel', auth.requireUser, wrap(async (req, res) => {
  try { await dlocal.cancelSubscription(req.user); }
  catch (e) { return res.status(400).json({ error: e.message }); }
  res.json({ ok: true });
}));

// ======================= Administración =======================
const admin = express.Router();
admin.use(auth.requireUser, auth.requireAdmin);

admin.get('/stats', wrap(async (req, res) => {
  const days = Math.min(180, Math.max(7, parseInt(req.query.days, 10) || 30));
  const s = await getSettings();
  const c = await one(`SELECT
      COUNT(*) total,
      SUM(role = 'admin') admins,
      SUM(role <> 'admin' AND pro_until > UTC_TIMESTAMP()) pro,
      SUM(role <> 'admin' AND (pro_until IS NULL OR pro_until <= UTC_TIMESTAMP()) AND trial_until > UTC_TIMESTAMP()) trial,
      SUM(role <> 'admin' AND (pro_until IS NULL OR pro_until <= UTC_TIMESTAMP()) AND (trial_until IS NULL OR trial_until <= UTC_TIMESTAMP())) free,
      SUM(subscription_active = 1) subs_active,
      SUM(created_at > UTC_TIMESTAMP() - INTERVAL 7 DAY) new7,
      SUM(created_at > UTC_TIMESTAMP() - INTERVAL ? DAY) newN,
      SUM(last_login_at > UTC_TIMESTAMP() - INTERVAL 7 DAY) active7
    FROM users`, [days]);
  const act = await one(`SELECT
      SUM(kind = 'subscribed') subs, SUM(kind = 'unsubscribed') unsubs, COUNT(DISTINCT IF(kind = 'login', user_id, NULL)) logins
    FROM activity WHERE created_at > UTC_TIMESTAMP() - INTERVAL ? DAY`, [days]);
  const g = await one(`SELECT COUNT(*) games, COALESCE(SUM(players_count),0) players FROM games WHERE started_at > UTC_TIMESTAMP() - INTERVAL ? DAY`, [days]);
  const gAll = await one('SELECT COUNT(*) games, COALESCE(SUM(players_count),0) players FROM games');
  const rev = await one(`SELECT
      COALESCE(SUM(IF(created_at >= DATE_FORMAT(UTC_TIMESTAMP(), '%Y-%m-01'), amount, 0)),0) month,
      COALESCE(SUM(amount),0) total
    FROM payments WHERE status IN ('COMPLETED','PAID')`);
  // Series diarias
  const series = {};
  const add = (rows, key) => rows.forEach(r => { const d = r.d instanceof Date ? r.d.toISOString().slice(0, 10) : String(r.d).slice(0, 10); (series[d] ||= {})[key] = Number(r.n); });
  add(await q(`SELECT DATE(created_at) d, COUNT(*) n FROM users WHERE created_at > UTC_TIMESTAMP() - INTERVAL ? DAY GROUP BY d`, [days]), 'signups');
  add(await q(`SELECT DATE(created_at) d, COUNT(*) n FROM activity WHERE kind = 'subscribed' AND created_at > UTC_TIMESTAMP() - INTERVAL ? DAY GROUP BY d`, [days]), 'subscriptions');
  add(await q(`SELECT DATE(created_at) d, COUNT(DISTINCT user_id) n FROM activity WHERE kind = 'login' AND created_at > UTC_TIMESTAMP() - INTERVAL ? DAY GROUP BY d`, [days]), 'logins');
  add(await q(`SELECT DATE(started_at) d, COUNT(*) n FROM games WHERE started_at > UTC_TIMESTAMP() - INTERVAL ? DAY GROUP BY d`, [days]), 'games');
  const out = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(Date.now() - i * 864e5).toISOString().slice(0, 10);
    out.push({ date: d, signups: 0, subscriptions: 0, logins: 0, games: 0, ...(series[d] || {}) });
  }
  const N = v => Number(v || 0);
  res.json({
    days,
    users: { total: N(c.total), free: N(c.free), trial: N(c.trial), pro: N(c.pro), admins: N(c.admins), new7: N(c.new7), newN: N(c.newN), active7: N(c.active7) },
    subscriptions: { active: N(c.subs_active), newN: N(act.subs), cancelledN: N(act.unsubs) },
    logins: { uniqueN: N(act.logins) },
    games: { n: N(g.games), playersN: N(g.players), total: N(gAll.games), playersTotal: N(gAll.players) },
    revenue: { month: Number(rev.month), total: Number(rev.total), currency: s.currency },
    series: out,
  });
}));

admin.get('/users', wrap(async (req, res) => {
  const search = `%${String(req.query.search || '').trim()}%`;
  const plan = String(req.query.plan || '');
  const where = ['(email LIKE ? OR name LIKE ? OR COALESCE(organization, \'\') LIKE ?)'];
  if (plan === 'pro') where.push("role <> 'admin' AND pro_until > UTC_TIMESTAMP()");
  if (plan === 'trial') where.push("role <> 'admin' AND (pro_until IS NULL OR pro_until <= UTC_TIMESTAMP()) AND trial_until > UTC_TIMESTAMP()");
  if (plan === 'free') where.push("role <> 'admin' AND (pro_until IS NULL OR pro_until <= UTC_TIMESTAMP()) AND (trial_until IS NULL OR trial_until <= UTC_TIMESTAMP())");
  if (plan === 'admin') where.push("role = 'admin'");
  const rows = await q(`SELECT u.*,
      (SELECT COUNT(*) FROM quizzes WHERE user_id = u.id) quizzes,
      (SELECT COUNT(*) FROM games WHERE user_id = u.id) games,
      (SELECT COALESCE(SUM(players_count),0) FROM games WHERE user_id = u.id) players
    FROM users u WHERE ${where.join(' AND ')} ORDER BY u.created_at DESC LIMIT 500`, [search, search, search]);
  res.json({ users: rows.map(u => ({ ...publicUser(u), lastLoginAt: u.last_login_at, quizzes: Number(u.quizzes), games: Number(u.games), players: Number(u.players), proSource: u.pro_source })) });
}));

admin.patch('/users/:id', wrap(async (req, res) => {
  const u = await one('SELECT * FROM users WHERE id = ?', [req.params.id]);
  if (!u) return res.status(404).json({ error: 'Usuario no encontrado.' });
  if (req.body.grantProDays) {
    const days = Math.min(3650, Math.max(1, parseInt(req.body.grantProDays, 10)));
    const base = u.pro_until && new Date(u.pro_until) > new Date() ? new Date(u.pro_until) : new Date();
    await q("UPDATE users SET pro_until = ?, pro_source = 'admin' WHERE id = ?", [new Date(base.getTime() + days * 864e5), u.id]);
    await log(u.id, 'admin_grant_pro', `${days} días por ${req.user.email}`);
  }
  if (req.body.revokePro) {
    await q('UPDATE users SET pro_until = NULL, trial_until = NULL WHERE id = ?', [u.id]);
    await log(u.id, 'admin_revoke_pro', req.user.email);
  }
  if (req.body.sendReset) {
    const r = await sendReset(req, u);
    if (!r.ok) return res.status(503).json({ error: 'No se pudo enviar el correo. Revisa la configuración de correo.' });
    await log(u.id, 'admin_sent_reset', req.user.email);
  }
  if (req.body.markVerified) await q('UPDATE users SET email_verified_at = COALESCE(email_verified_at, UTC_TIMESTAMP()) WHERE id = ?', [u.id]);
  if (req.body.role && ['user', 'admin'].includes(req.body.role) && u.id !== req.user.id) {
    await q('UPDATE users SET role = ? WHERE id = ?', [req.body.role, u.id]);
  }
  res.json({ ok: true });
}));

admin.get('/payments', wrap(async (req, res) => {
  const rows = await q(`SELECT p.*, u.email, u.name FROM payments p LEFT JOIN users u ON u.id = p.user_id ORDER BY p.created_at DESC LIMIT 300`);
  res.json({ payments: rows });
}));

admin.get('/settings', wrap(async (req, res) => {
  res.json({ settings: await getSettings(), dlocal: await dlocal.status(), mail: { configured: mail.configured() }, publicUrl: publicUrl(req) });
}));

admin.put('/settings', wrap(async (req, res) => {
  const price = Number(req.body.pro_price);
  if (req.body.pro_price !== undefined) {
    if (!(price >= 10 && price <= 100000)) return res.status(400).json({ error: 'Precio inválido.' });
    await setSetting('pro_price', Math.round(price * 100) / 100);
  }
  if (req.body.trial_days !== undefined) await setSetting('trial_days', Math.min(90, Math.max(0, parseInt(req.body.trial_days, 10) || 0)));
  let plan = null, warning = null;
  // Si cambia el precio y ya hay plan en dLocal Go, se actualiza allá también
  const s = await getSettings();
  if (req.body.pro_price !== undefined && dlocal.configured() && s.dlocal_plan_id) {
    try { plan = await dlocal.ensurePlan(publicUrl(req)); } catch (e) { warning = 'Se guardó el precio, pero no se pudo actualizar en dLocal Go: ' + e.message; }
  }
  res.json({ ok: true, settings: await getSettings(), plan, warning });
}));

// Guarda las llaves de dLocal Go (cifradas) después de probarlas
admin.put('/dlocal/keys', wrap(async (req, res) => {
  const apiKey = String(req.body.apiKey || '').trim(), secretKey = String(req.body.secretKey || '').trim();
  const env = req.body.env === 'production' ? 'production' : 'sandbox';
  if (!apiKey || !secretKey) return res.status(400).json({ error: 'Escribe la API Key y la Secret Key.' });
  if (apiKey.length > 200 || secretKey.length > 200) return res.status(400).json({ error: 'Las llaves no parecen válidas.' });
  if (process.env.DLOCAL_API_KEY) return res.status(400).json({ error: 'Las llaves están definidas en las variables de entorno del servidor; cámbialas ahí.' });
  try { await dlocal.saveCreds(apiKey, secretKey, env); }
  catch (e) { return res.status(400).json({ error: e.message }); }
  await log(req.user.id, 'dlocal_keys_saved', env);
  res.json({ ok: true, dlocal: await dlocal.status() });
}));

admin.post('/dlocal/plan', wrap(async (req, res) => {
  if (!dlocal.configured()) return res.status(400).json({ error: 'Faltan las llaves de dLocal Go (DLOCAL_API_KEY y DLOCAL_SECRET_KEY).' });
  let plan;
  try { plan = await dlocal.ensurePlan(publicUrl(req)); } catch (e) { return res.status(400).json({ error: 'dLocal Go respondió: ' + e.message }); }
  res.json({ ok: true, plan: { id: plan.id, subscribe_url: plan.subscribe_url, amount: plan.amount, currency: plan.currency } });
}));
admin.post('/dlocal/sync', wrap(async (req, res) => res.json(await dlocal.reconcile({ force: true }).catch(e => ({ ok: false, error: e.message })))));

admin.get('/templates', wrap(async (req, res) => {
  const rows = await q('SELECT q.*, u.email owner_email FROM quizzes q LEFT JOIN users u ON u.id = q.user_id WHERE q.is_template = 1 ORDER BY q.template_tier, q.title');
  res.json({ templates: rows.map(r => ({ ...quizSummary(r), owner: r.owner_email || 'Sistema' })) });
}));
admin.post('/quizzes/:id/publish', wrap(async (req, res) => {
  const row = await one('SELECT * FROM quizzes WHERE id = ?', [req.params.id]);
  if (!row) return res.status(404).json({ error: 'Trivia no encontrada.' });
  const tier = req.body.tier === 'pro' ? 'pro' : 'free';
  const publish = req.body.publish !== false;
  if (publish && row.user_id !== 0) {
    // Se publica una copia para que el admin pueda seguir editando la suya
    const id = crypto.randomUUID();
    await q('INSERT INTO quizzes (id, user_id, title, description, time_limit, questions, is_template, template_tier, template_category) VALUES (?, 0, ?, ?, ?, ?, 1, ?, ?)',
      [id, row.title, row.description, row.time_limit, row.questions, tier, String(req.body.category || 'General').slice(0, 60)]);
    return res.json({ ok: true, id });
  }
  await q('UPDATE quizzes SET is_template = ?, template_tier = ?, template_category = COALESCE(?, template_category) WHERE id = ?',
    [publish ? 1 : 0, tier, req.body.category ? String(req.body.category).slice(0, 60) : null, row.id]);
  if (!publish && row.user_id === 0) await q('DELETE FROM quizzes WHERE id = ?', [row.id]);
  res.json({ ok: true });
}));

router.use('/admin', admin);

// ======================= Notificación de dLocal Go =======================
// (el cuerpo se lee en crudo para validar la firma; se monta aparte en server.js)
async function dlocalNotify(req, res) {
  const raw = req.body instanceof Buffer ? req.body.toString('utf8') : String(req.body || '');
  if (!dlocal.verifySignature(raw, req.headers.authorization)) {
    console.warn('[dlocal] notificación con firma inválida');
    return res.status(401).end();
  }
  res.status(200).end();
  dlocal.reconcile({ force: true }).catch(e => console.error('[dlocal] reconcile', e.message));
}

router.use((err, req, res, next) => {
  console.error('[api]', err);
  res.status(err.status && err.status < 500 ? err.status : 500).json({ error: err.status && err.status < 500 ? err.message : 'Ocurrió un error en el servidor. Intenta de nuevo.' });
});

module.exports = { router, dlocalNotify, quizFull, publicUser };
