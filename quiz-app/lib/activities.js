// Actividades interactivas (sin puntaje) que se mezclan con las preguntas de trivia:
// nube de palabras, votación, ranking, reparto de 100 puntos, respuestas abiertas y Q&A.
const crypto = require('crypto');

const TYPES = ['quiz', 'wordcloud', 'poll', 'ranking', 'points', 'open', 'qa'];
const ACTIVITY_TYPES = TYPES.filter(t => t !== 'quiz');
const OPTION_TYPES = ['poll', 'ranking', 'points'];   // usan una lista de opciones
const MIN_OPTS = 2, MAX_OPTS = 6;
const LIMITS = {
  wordcloud: { perPlayer: 3, maxLen: 40 },
  open: { perPlayer: 3, maxLen: 200 },
  qa: { perPlayer: 5, maxLen: 200 },
};
const TOTAL_POINTS = 100;

const typeOf = q => (TYPES.includes(q?.type) ? q.type : 'quiz');
const isActivity = q => typeOf(q) !== 'quiz';

// Nube de palabras: se ignoran mayúsculas y espacios sobrantes.
function normalizeWord(s) {
  return String(s ?? '').normalize('NFC').replace(/\s+/g, ' ').trim().toLocaleLowerCase('es');
}
function cleanText(s, max) { return String(s ?? '').normalize('NFC').replace(/\s+/g, ' ').trim().slice(0, max); }

// ¿La pregunta/actividad está lista para jugarse?
function isComplete(q) {
  const t = typeOf(q);
  if (!String(q?.text || '').trim()) return false;
  if (t === 'quiz') return Array.isArray(q.options) && q.options.length === 4 && q.options.every(o => String(o || '').trim());
  if (OPTION_TYPES.includes(t)) {
    const opts = (q.options || []).map(o => String(o || '').trim()).filter(Boolean);
    return opts.length >= MIN_OPTS && opts.length <= MAX_OPTS;
  }
  return true;
}

// Limpieza para guardar en la base de datos (el editor puede guardar actividades incompletas).
function cleanForStorage(q) {
  const t = typeOf(q);
  const text = String(q?.text || '').slice(0, 300);
  if (t === 'quiz') return null; // la trivia clásica la limpia api.js
  if (OPTION_TYPES.includes(t)) {
    const raw = Array.isArray(q?.options) ? q.options : [];
    const options = raw.slice(0, MAX_OPTS).map(o => String(o ?? '').slice(0, 120));
    while (options.length < MIN_OPTS) options.push('');
    return { type: t, text, options };
  }
  return { type: t, text };
}

// Limpieza para jugar: solo actividades completas, opciones sin vacíos.
function sanitizeActivity(q) {
  const t = typeOf(q);
  const text = cleanText(q?.text, 300);
  if (!text) return null;
  if (OPTION_TYPES.includes(t)) {
    const options = (q.options || []).map(o => cleanText(o, 120)).filter(Boolean).slice(0, MAX_OPTS);
    if (options.length < MIN_OPTS) return null;
    return { type: t, text, options };
  }
  return { type: t, text };
}

function newState(q) {
  return {
    type: q.type,
    entries: new Map(),   // wordcloud: clave normalizada → { label, count, hidden }
    byPlayer: new Map(),  // participante → lo que ha enviado
    items: [],            // open / qa: [{ id, pid, text, hidden, status, at }]
    open: true,
  };
}

const ok = (extra = {}) => ({ ok: true, ...extra });
const fail = error => ({ error });

// Registra lo que manda un participante. Devuelve { ok } o { error }.
function submit(q, st, pid, payload = {}) {
  if (!st.open) return fail('La actividad ya cerró.');
  const t = q.type;

  if (t === 'wordcloud') {
    const lim = LIMITS.wordcloud;
    const label = cleanText(payload.text, lim.maxLen);
    const key = normalizeWord(label);
    if (!key) return fail('Escribe una palabra o frase corta.');
    const mine = st.byPlayer.get(pid) || [];
    if (mine.length >= lim.perPlayer) return fail(`Ya enviaste ${lim.perPlayer} respuestas.`);
    if (mine.includes(key)) return fail('Ya enviaste esa respuesta.');
    mine.push(key); st.byPlayer.set(pid, mine);
    const e = st.entries.get(key);
    if (e) e.count += 1; else st.entries.set(key, { label, count: 1, hidden: false });
    return ok({ remaining: lim.perPlayer - mine.length, sent: mine.map(k => st.entries.get(k).label) });
  }

  if (t === 'poll') {
    if (st.byPlayer.has(pid)) return fail('Ya votaste.');
    const choice = Number(payload.choice);
    if (!Number.isInteger(choice) || choice < 0 || choice >= q.options.length) return fail('Opción inválida.');
    st.byPlayer.set(pid, choice);
    return ok();
  }

  if (t === 'ranking') {
    if (st.byPlayer.has(pid)) return fail('Ya enviaste tu orden.');
    const order = payload.order;
    const n = q.options.length;
    const valid = Array.isArray(order) && order.length === n
      && order.every(i => Number.isInteger(i) && i >= 0 && i < n)
      && new Set(order).size === n;
    if (!valid) return fail('Ordena todas las opciones.');
    st.byPlayer.set(pid, order.slice());
    return ok();
  }

  if (t === 'points') {
    if (st.byPlayer.has(pid)) return fail('Ya repartiste tus puntos.');
    const alloc = payload.points;
    const n = q.options.length;
    if (!Array.isArray(alloc) || alloc.length !== n || !alloc.every(v => Number.isInteger(v) && v >= 0)) return fail('Usa solo números enteros, sin negativos.');
    const sum = alloc.reduce((a, b) => a + b, 0);
    if (sum !== TOTAL_POINTS) return fail(`Debes repartir exactamente ${TOTAL_POINTS} puntos (llevas ${sum}).`);
    st.byPlayer.set(pid, alloc.slice());
    return ok();
  }

  if (t === 'open' || t === 'qa') {
    const lim = LIMITS[t];
    const text = cleanText(payload.text, lim.maxLen);
    if (!text) return fail(t === 'qa' ? 'Escribe tu pregunta.' : 'Escribe tu respuesta.');
    const count = st.byPlayer.get(pid) || 0;
    if (count >= lim.perPlayer) return fail(`Puedes enviar hasta ${lim.perPlayer}.`);
    st.byPlayer.set(pid, count + 1);
    st.items.push({ id: crypto.randomUUID(), pid, text, hidden: false, status: t === 'qa' ? 'pending' : 'visible', at: Date.now() });
    return ok({ remaining: lim.perPlayer - count - 1 });
  }

  return fail('Actividad desconocida.');
}

// Acciones del facilitador. Devuelve true si cambió algo.
function moderate(q, st, action = {}) {
  const t = q.type;
  if (t === 'wordcloud' && (action.op === 'hide' || action.op === 'show')) {
    const e = st.entries.get(String(action.key));
    if (!e) return false;
    e.hidden = action.op === 'hide';
    return true;
  }
  const item = st.items.find(i => i.id === action.id);
  if (!item) return false;
  if (t === 'open' && (action.op === 'hide' || action.op === 'show')) { item.hidden = action.op === 'hide'; return true; }
  if (t === 'qa') {
    const next = { approve: 'approved', answered: 'answered', reject: 'rejected', reopen: 'approved', pending: 'pending' }[action.op];
    if (!next) return false;
    if (action.op === 'answered' && item.status !== 'approved') return false;
    item.status = next;
    return true;
  }
  return false;
}

// Resultados agregados (sin nombres).
function aggregate(q, st) {
  const t = q.type;
  if (t === 'wordcloud') {
    const words = [...st.entries.entries()].map(([key, e]) => ({ key, label: e.label, count: e.count, hidden: e.hidden }))
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'es'));
    return { words };
  }
  if (t === 'poll') {
    const counts = q.options.map(() => 0);
    for (const c of st.byPlayer.values()) counts[c] += 1;
    return { counts, votes: st.byPlayer.size };
  }
  if (t === 'ranking') {
    // Cada lugar suma posiciones; el ranking final ordena por posición promedio (1 = más importante).
    const n = q.options.length;
    const sumPos = q.options.map(() => 0);
    const borda = q.options.map(() => 0);
    for (const order of st.byPlayer.values()) order.forEach((opt, pos) => { sumPos[opt] += pos + 1; borda[opt] += n - pos; });
    const voters = st.byPlayer.size;
    const rows = q.options.map((label, i) => ({ index: i, label, avgPos: voters ? sumPos[i] / voters : null, score: borda[i] }))
      .sort((a, b) => (a.avgPos ?? 99) - (b.avgPos ?? 99) || b.score - a.score || a.index - b.index);
    return { rows, voters, maxScore: voters * n };
  }
  if (t === 'points') {
    const totals = q.options.map(() => 0);
    for (const alloc of st.byPlayer.values()) alloc.forEach((v, i) => { totals[i] += v; });
    return { totals, voters: st.byPlayer.size };
  }
  if (t === 'open') {
    return { answers: st.items.map(i => ({ id: i.id, text: i.text, hidden: i.hidden, at: i.at })) };
  }
  if (t === 'qa') {
    return { questions: st.items.map(i => ({ id: i.id, text: i.text, status: i.status, at: i.at })) };
  }
  return {};
}

// Lo que ve la proyección: sin entradas ocultas ni preguntas pendientes, nunca nombres.
function publicView(q, st, participants) {
  const a = aggregate(q, st);
  const base = { type: q.type, text: q.text, options: q.options || null, participants, responders: st.byPlayer.size, open: st.open };
  if (q.type === 'wordcloud') return { ...base, words: a.words.filter(w => !w.hidden).map(({ label, count }) => ({ label, count })) };
  if (q.type === 'open') return { ...base, answers: a.answers.filter(x => !x.hidden).map(({ id, text }) => ({ id, text })) };
  if (q.type === 'qa') {
    const visible = a.questions.filter(x => x.status === 'approved' || x.status === 'answered');
    return { ...base, questions: visible.map(({ id, text, status }) => ({ id, text, status })), pendingCount: a.questions.filter(x => x.status === 'pending').length };
  }
  return { ...base, ...a };
}

// Lo que ve el facilitador en la ventana de moderación (todo, pero anónimo).
function moderatorView(q, st, participants) {
  return { type: q.type, text: q.text, options: q.options || null, participants, responders: st.byPlayer.size, open: st.open, ...aggregate(q, st) };
}

// Lo que ve un participante al volver a conectarse.
function playerView(q, st, pid) {
  const v = { type: q.type, text: q.text, options: q.options || null, open: st.open };
  const mine = st.byPlayer.get(pid);
  if (q.type === 'wordcloud') {
    const sent = (mine || []).map(k => st.entries.get(k)?.label).filter(Boolean);
    return { ...v, sent, remaining: LIMITS.wordcloud.perPlayer - sent.length, maxLen: LIMITS.wordcloud.maxLen };
  }
  if (q.type === 'open' || q.type === 'qa') {
    const used = mine || 0;
    return { ...v, remaining: LIMITS[q.type].perPlayer - used, maxLen: LIMITS[q.type].maxLen };
  }
  if (q.type === 'points') return { ...v, done: mine !== undefined, pointsTotal: TOTAL_POINTS };
  return { ...v, done: mine !== undefined };
}

// Resumen que se guarda en el historial.
function summary(q, st, players) {
  const a = aggregate(q, st);
  const s = { type: q.type, text: q.text, options: q.options || null, players, responders: st.byPlayer.size };
  if (q.type === 'wordcloud') return { ...s, words: a.words.filter(w => !w.hidden).slice(0, 50).map(({ label, count }) => ({ label, count })) };
  if (q.type === 'open') return { ...s, answers: a.answers.filter(x => !x.hidden).map(x => x.text).slice(0, 200) };
  if (q.type === 'qa') return { ...s, questions: a.questions.filter(x => x.status !== 'rejected').map(x => ({ text: x.text, status: x.status })).slice(0, 200) };
  return { ...s, ...a };
}

module.exports = {
  TYPES, ACTIVITY_TYPES, OPTION_TYPES, LIMITS, TOTAL_POINTS, MIN_OPTS, MAX_OPTS,
  typeOf, isActivity, isComplete, normalizeWord, cleanForStorage, sanitizeActivity,
  newState, submit, moderate, aggregate, publicView, moderatorView, playerView, summary,
};
