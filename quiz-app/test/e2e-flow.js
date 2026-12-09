// Prueba de punta a punta del flujo de actividades con una base de datos simulada.
// Uso: npm install --no-save socket.io-client@4 && node test/e2e-flow.js
const path = require('path');
const Module = require('module');
const assert = require('node:assert/strict');

const QUIZ = {
  id: 'q1', user_id: 1, title: 'Retro Agile', time_limit: 20, plays: 0,
  questions: JSON.stringify([
    { type: 'wordcloud', text: 'Describe Agile en una palabra' },
    { type: 'poll', text: '¿Qué atacamos primero?', options: ['Deuda técnica', 'Pruebas', 'Docs'] },
    { type: 'ranking', text: 'Prioriza el backlog', options: ['A', 'B', 'C'] },
    { type: 'points', text: 'Reparte 100 puntos', options: ['X', 'Y'] },
    { type: 'qa', text: 'Dudas de certificación' },
    { text: '¿Cuánto dura un sprint como máximo?', options: ['1 mes', '2 meses', '3 meses', '6 meses'], correct: 0 },
  ]),
};
const saved = [];
const fakeDb = {
  q: async (sql, p) => { if (/INSERT INTO games/.test(sql)) saved.push(JSON.parse(p[7])); return []; },
  one: async sql => (/FROM quizzes/.test(sql) ? QUIZ : /settings/.test(sql) ? { v: '1' } : null),
  migrate: async () => {}, setSetting: async () => {}, log: async () => {}, getSettings: async () => ({}),
};
const fakeAuth = new Proxy({ userFromCookieHeader: async () => ({ id: 1, role: 'admin', name: 'Incognito' }) }, { get: (t, k) => t[k] || ((req, res, n) => n && n()) });
const fakeDlocal = { loadCreds: async () => {}, reconcile: async () => {} };
const origLoad = Module._load;
Module._load = function (req, parent, ...rest) {
  const from = parent?.filename || '';
  const abs = req.startsWith('.') ? path.resolve(path.dirname(from), req) : req;
  if (abs.endsWith(path.join('lib', 'db'))) return fakeDb;
  if (abs.endsWith(path.join('lib', 'auth'))) return fakeAuth;
  if (abs.endsWith(path.join('lib', 'dlocal'))) return fakeDlocal;
  return origLoad.call(this, req, parent, ...rest);
};

process.env.PORT = '4567';
require('../server.js');
const { io } = require('socket.io-client');
const URL = 'http://localhost:4567';
const wait = ms => new Promise(r => setTimeout(r, ms));
const emit = (s, ev, data) => new Promise(r => s.emit(ev, data, r));
const next = (s, ev) => new Promise(r => s.once(ev, r));

(async () => {
  await wait(400);
  const host = io(URL);
  await next(host, 'connect');
  const game = await emit(host, 'host:create', { quizId: 'q1' });
  assert.ok(game.pin, game.error);
  assert.equal(game.activities, 5);

  const players = [];
  for (const name of ['Ana', 'Beto', 'Caro']) {
    const s = io(URL); await next(s, 'connect');
    const r = await emit(s, 'player:join', { pin: game.pin, name });
    assert.ok(r.ok, r.error);
    players.push(s);
  }

  // 1. Nube de palabras
  let projected = next(host, 'activity');
  const mod = io(URL); await next(mod, 'connect');
  host.emit('host:next', { hostKey: game.hostKey });
  let a = await projected;
  assert.equal(a.type, 'wordcloud');
  assert.ok((await emit(mod, 'mod:join', { pin: game.pin, hostKey: game.hostKey })).ok);
  assert.ok((await emit(mod, 'mod:join', { pin: game.pin, hostKey: 'mala' })).error, 'la llave del anfitrión protege la moderación');
  for (const [s, t] of [[players[0], 'Agile'], [players[1], 'agile'], [players[2], ' agile ']]) assert.ok((await emit(s, 'player:activity', { text: t })).ok);
  await emit(players[0], 'player:activity', { text: 'Burocracia' });
  a = await next(host, 'activityUpdate');
  assert.deepEqual(a.words.find(w => w.label === 'Agile'), { label: 'Agile', count: 3 });
  const st = await new Promise(r => { mod.once('modState', r); });
  assert.ok(st.words.some(w => w.key === 'burocracia'));
  assert.ok((await emit(mod, 'mod:action', { hostKey: game.hostKey, op: 'hide', key: 'burocracia' })).ok);
  a = await next(host, 'activityUpdate');
  assert.ok(!a.words.some(w => w.label === 'Burocracia'), 'la entrada ocultada ya no se proyecta');
  console.log('✓ Nube: agrupa con frecuencia 3 y oculta entradas en la proyección');

  // 2. Votación
  projected = next(host, 'activity');
  host.emit('host:next', { hostKey: game.hostKey });
  a = await projected; assert.equal(a.type, 'poll');
  assert.ok((await emit(players[0], 'player:activity', { choice: 0 })).ok);
  assert.ok((await emit(players[0], 'player:activity', { choice: 1 })).error);
  console.log('✓ Votación: un voto por participante');

  // 3. Ranking
  projected = next(host, 'activity');
  host.emit('host:next', { hostKey: game.hostKey });
  a = await projected; assert.equal(a.type, 'ranking');
  assert.ok((await emit(players[0], 'player:activity', { order: [1, 0] })).error);
  assert.ok((await emit(players[0], 'player:activity', { order: [1, 0, 2] })).ok);
  console.log('✓ Ranking: exige ordenar todas las opciones');

  // 4. 100 puntos
  projected = next(host, 'activity');
  host.emit('host:next', { hostKey: game.hostKey });
  a = await projected; assert.equal(a.type, 'points');
  assert.ok((await emit(players[0], 'player:activity', { points: [50, 49] })).error);
  assert.ok((await emit(players[0], 'player:activity', { points: [50, 51] })).error);
  assert.ok((await emit(players[0], 'player:activity', { points: [70, 30] })).ok);
  console.log('✓ 100 puntos: rechaza 99 y 101, acepta 100');

  // 5. Q&A
  projected = next(host, 'activity');
  host.emit('host:next', { hostKey: game.hostKey });
  a = await projected; assert.equal(a.type, 'qa');
  assert.ok((await emit(players[1], 'player:activity', { text: '¿El examen es en español?' })).ok);
  a = await next(host, 'activityUpdate');
  assert.equal(a.questions.length, 0); assert.equal(a.pendingCount, 1);
  let ms = await next(mod, 'modState');
  while (!ms.questions?.length) ms = await next(mod, 'modState');
  const qid = ms.questions[0].id;
  await emit(mod, 'mod:action', { hostKey: game.hostKey, op: 'approve', id: qid });
  a = await next(host, 'activityUpdate');
  assert.equal(a.questions[0].text, '¿El examen es en español?');
  assert.ok(!JSON.stringify(a).includes('Beto'), 'se proyecta sin nombre');
  await emit(mod, 'mod:action', { hostKey: game.hostKey, op: 'answered', id: qid });
  a = await next(host, 'activityUpdate');
  assert.equal(a.questions[0].status, 'answered');
  console.log('✓ Q&A: pendiente solo para el facilitador, se proyecta sin nombre y se marca respondida');

  // 6. Trivia clásica sigue funcionando
  const intro = next(host, 'intro');
  host.emit('host:next', { hostKey: game.hostKey });
  await intro;
  const fin = next(host, 'finished');
  host.emit('host:end', { hostKey: game.hostKey });
  const f = await fin;
  assert.equal(f.hasQuiz, true);
  await wait(200);
  assert.equal(saved.length, 1);
  assert.equal(saved[0].questions.filter(q => q?.type).length, 5, 'las 5 actividades quedan en el historial');
  console.log('✓ La trivia con puntaje sigue funcionando y el historial guarda las actividades');
  console.log('\nTodo bien.');
  process.exit(0);
})().catch(e => { console.error('✗', e); process.exit(1); });
