// Integración con dLocal Go (suscripciones mensuales).
// Documentación: https://docs.dlocalgo.com/integration-api
const crypto = require('crypto');
const { q, one, getSettings, setSetting, log } = require('./db');

const secrets = require('./secrets');

// Las llaves salen de las variables de entorno o, si no están, de la base de datos
// (guardadas cifradas desde Administración → Precio y dLocal Go).
let ENV = 'sandbox', KEY = '', SECRET = '', SOURCE = 'none';
const normEnv = e => String(e || '').toLowerCase() === 'production' ? 'production' : 'sandbox';
const baseUrl = () => ENV === 'production' ? 'https://api.dlocalgo.com' : 'https://api-sbx.dlocalgo.com';
async function loadCreds() {
  if (process.env.DLOCAL_API_KEY && process.env.DLOCAL_SECRET_KEY) {
    KEY = process.env.DLOCAL_API_KEY; SECRET = process.env.DLOCAL_SECRET_KEY; ENV = normEnv(process.env.DLOCAL_ENV); SOURCE = 'env';
    return;
  }
  const rows = await q("SELECT k, v FROM settings WHERE k IN ('dlocal_api_key', 'dlocal_secret_key', 'dlocal_env')");
  const s = Object.fromEntries(rows.map(r => [r.k, r.v]));
  try {
    KEY = s.dlocal_api_key ? secrets.decrypt(s.dlocal_api_key) : '';
    SECRET = s.dlocal_secret_key ? secrets.decrypt(s.dlocal_secret_key) : '';
  } catch (e) { console.error('[dlocal] no se pudieron leer las llaves guardadas', e.message); KEY = SECRET = ''; }
  ENV = normEnv(s.dlocal_env || process.env.DLOCAL_ENV);
  SOURCE = KEY && SECRET ? 'db' : 'none';
}
// Prueba unas llaves contra GET /v1/me sin guardarlas
async function testCreds(key, secret, env) {
  const res = await fetch((normEnv(env) === 'production' ? 'https://api.dlocalgo.com' : 'https://api-sbx.dlocalgo.com') + '/v1/me', {
    headers: { Authorization: `Bearer ${key}:${secret}` },
  });
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { data = {}; }
  if (!res.ok) throw new Error(res.status === 401 || res.status === 403 ? 'dLocal Go rechazó las llaves. Revisa que sean del ambiente correcto (pruebas o producción).' : `dLocal Go respondió ${res.status}: ${data.message || text.slice(0, 120)}`);
  return data;
}
async function saveCreds(key, secret, env) {
  await testCreds(key, secret, env);
  await setSetting('dlocal_api_key', secrets.encrypt(key));
  await setSetting('dlocal_secret_key', secrets.encrypt(secret));
  await setSetting('dlocal_env', normEnv(env));
  await loadCreds();
}
const configured = () => !!(KEY && SECRET);

async function api(method, path, body) {
  if (!configured()) throw new Error('dLocal Go no está configurado (faltan las llaves API).');
  const res = await fetch(baseUrl() + path, {
    method,
    headers: { Authorization: `Bearer ${KEY}:${SECRET}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { data = { raw: text }; }
  if (!res.ok) {
    const err = new Error(`dLocal Go ${res.status}: ${data.message || data.code || text.slice(0, 200)}`);
    err.status = res.status; err.data = data; throw err;
  }
  return data;
}

// Firma de notificaciones: HMAC-SHA256(secret, apiKey + rawBody), en el encabezado Authorization
function verifySignature(rawBody, header) {
  if (!configured()) return false;
  const m = String(header || '').match(/Signature:\s*([a-f0-9]{64})/i);
  if (!m) return false;
  const expected = crypto.createHmac('sha256', SECRET).update(KEY + rawBody).digest('hex');
  return crypto.timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(m[1].toLowerCase(), 'hex'));
}

// Crea o actualiza el plan Pro mensual en dLocal Go
async function ensurePlan(publicUrl) {
  const s = await getSettings();
  const base = publicUrl.replace(/\/$/, '');
  const body = {
    name: 'Trivia en Vivo Pro',
    description: 'Suscripción mensual al plan Pro de Trivia en Vivo · Dojo Evolve',
    amount: s.pro_price,
    notification_url: `${base}/api/billing/dlocal/notify`,
    success_url: `${base}/host?pro=ok`,
    back_url: `${base}/host?pro=back`,
    error_url: `${base}/host?pro=error`,
  };
  let plan;
  if (s.dlocal_plan_id && s.dlocal_plan_env === ENV) {
    plan = await api('PATCH', `/v1/subscription/plan/${s.dlocal_plan_id}`, body);
  } else {
    plan = await api('POST', '/v1/subscription/plan', { ...body, country: 'MX', currency: s.currency, frequency_type: 'MONTHLY', frequency_value: 1 });
  }
  await setSetting('dlocal_plan_id', plan.id);
  await setSetting('dlocal_plan_token', plan.plan_token || '');
  await setSetting('dlocal_subscribe_url', plan.subscribe_url || '');
  await setSetting('dlocal_plan_env', ENV);
  return plan;
}

async function subscribeUrlFor(user) {
  const s = await getSettings();
  if (!configured() || !s.dlocal_subscribe_url || s.dlocal_plan_env !== ENV) return null;
  const u = new URL(s.dlocal_subscribe_url);
  u.searchParams.set('email', user.email);
  u.searchParams.set('external_id', `u${user.id}`);
  return u.toString();
}

async function listAll(pathBase) {
  const out = [];
  for (let page = 1; page <= 50; page++) {
    const r = await api('GET', `${pathBase}${pathBase.includes('?') ? '&' : '?'}page=${page}&page_size=50`);
    const data = r.data || [];
    out.push(...data);
    const totalPages = r.total_pages ?? r.totalPages ?? 1;
    if (!data.length || page >= totalPages) break;
  }
  return out;
}

const addMonths = (d, n) => { const x = new Date(d); x.setUTCMonth(x.getUTCMonth() + n); return x; };
const GRACE_DAYS = 3;

// Sincroniza suscripciones y cobros de dLocal Go con los usuarios
let syncing = null, lastSync = 0;
async function reconcile({ force = false } = {}) {
  if (!configured()) return { ok: false, reason: 'not_configured' };
  if (syncing) return syncing;
  if (!force && Date.now() - lastSync < 20 * 1000) return { ok: true, skipped: true };
  syncing = (async () => {
    const s = await getSettings();
    if (!s.dlocal_plan_id || s.dlocal_plan_env !== ENV) return { ok: false, reason: 'no_plan' };
    const subs = await listAll(`/v1/subscription/plan/${s.dlocal_plan_id}/subscription/all`);
    let linked = 0, payments = 0;
    for (const sub of subs) {
      const subId = String(sub.id);
      let user = await one('SELECT * FROM users WHERE dlocal_subscription_id = ?', [subId]);
      if (!user && sub.client_email) user = await one('SELECT * FROM users WHERE email = ?', [String(sub.client_email).toLowerCase()]);
      const execs = await listAll(`/v1/subscription/plan/${s.dlocal_plan_id}/subscription/${subId}/execution/all`);
      let lastPaid = null;
      for (const ex of execs) {
        const status = String(ex.status || '').toUpperCase();
        const r = await q(
          `INSERT INTO payments (user_id, provider, subscription_id, execution_id, order_id, amount, currency, status, payer_email, created_at)
           VALUES (?, 'dlocalgo', ?, ?, ?, ?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE status = VALUES(status), user_id = COALESCE(payments.user_id, VALUES(user_id)), updated_at = UTC_TIMESTAMP()`,
          [user?.id || null, subId, String(ex.id), ex.order_id || null, Number(ex.amount_paid || 0), ex.currency || s.currency, status,
           sub.client_email || null, ex.created_at ? new Date(ex.created_at + 'Z') : new Date()]);
        if (r.affectedRows === 1) payments++;
        if (status === 'COMPLETED' || status === 'PAID') {
          const d = new Date((ex.created_at || '') + 'Z');
          if (!isNaN(d) && (!lastPaid || d > lastPaid)) lastPaid = d;
        }
      }
      if (!user) continue;
      const wasNew = user.dlocal_subscription_id !== subId;
      const until = lastPaid ? new Date(addMonths(lastPaid, 1).getTime() + GRACE_DAYS * 864e5) : null;
      const current = user.pro_until ? new Date(user.pro_until) : null;
      await q(
        `UPDATE users SET dlocal_subscription_id = ?, dlocal_plan_id = ?, subscription_active = ?,
           pro_until = ?, pro_source = IF(? IS NULL, pro_source, 'dlocalgo') WHERE id = ?`,
        [subId, String(s.dlocal_plan_id), sub.active ? 1 : 0,
         until && (!current || until > current) ? until : current, until, user.id]);
      if (wasNew && lastPaid) {
        linked++;
        await log(user.id, 'subscribed', `dLocal Go suscripción ${subId}`);
        const base = (process.env.PUBLIC_URL || '').replace(/\/$/, '');
        if (base) require('./mail').send({ to: user.email, ...require('./mail').templates.proWelcome(base, user, until) }).catch(() => {});
      }
    }
    lastSync = Date.now();
    return { ok: true, subscriptions: subs.length, linked, newPayments: payments };
  })().finally(() => { syncing = null; });
  return syncing;
}

async function cancelSubscription(user) {
  const s = await getSettings();
  if (!user.dlocal_subscription_id) throw new Error('No tienes una suscripción activa con dLocal Go.');
  const planId = user.dlocal_plan_id || s.dlocal_plan_id;
  await api('PATCH', `/v1/subscription/plan/${planId}/subscription/${user.dlocal_subscription_id}/deactivate`);
  await q('UPDATE users SET subscription_active = 0 WHERE id = ?', [user.id]);
  await log(user.id, 'unsubscribed', `dLocal Go suscripción ${user.dlocal_subscription_id}`);
}

async function status() {
  if (!configured()) return { configured: false, env: ENV, source: SOURCE };
  try { const me = await api('GET', '/v1/me'); return { configured: true, env: ENV, source: SOURCE, ok: true, account: me?.name || me?.business_name || me?.email || null }; }
  catch (e) { return { configured: true, env: ENV, source: SOURCE, ok: false, error: e.message }; }
}

module.exports = { configured, verifySignature, ensurePlan, subscribeUrlFor, reconcile, cancelSubscription, status, loadCreds, saveCreds, getEnv: () => ENV };
