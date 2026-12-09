// Pruebas de los criterios de aceptación de las actividades: node --test test/
const test = require('node:test');
const assert = require('node:assert/strict');
const A = require('../lib/activities');

const mk = q => { const s = A.sanitizeActivity(q); return { q: s, st: A.newState(s) }; };

test('Nube: «Agile», «agile» y « agile » se agrupan con frecuencia 3', () => {
  const { q, st } = mk({ type: 'wordcloud', text: 'Una palabra sobre Agile' });
  assert.ok(A.submit(q, st, 'p1', { text: 'Agile' }).ok);
  assert.ok(A.submit(q, st, 'p2', { text: 'agile' }).ok);
  assert.ok(A.submit(q, st, 'p3', { text: ' agile ' }).ok);
  const v = A.publicView(q, st, 3);
  assert.equal(v.words.length, 1);
  assert.equal(v.words[0].count, 3);
});

test('Nube: espacios internos repetidos también se ignoran', () => {
  const { q, st } = mk({ type: 'wordcloud', text: 'x' });
  A.submit(q, st, 'p1', { text: 'Mejora   continua' });
  A.submit(q, st, 'p2', { text: 'mejora continua' });
  assert.equal(A.publicView(q, st, 2).words[0].count, 2);
});

test('Nube: una entrada ocultada deja de verse en la proyección', () => {
  const { q, st } = mk({ type: 'wordcloud', text: 'x' });
  A.submit(q, st, 'p1', { text: 'Agile' });
  A.submit(q, st, 'p2', { text: 'Scrum' });
  assert.ok(A.moderate(q, st, { op: 'hide', key: 'agile' }));
  const pub = A.publicView(q, st, 2).words.map(w => w.label);
  assert.deepEqual(pub, ['Scrum']);
  assert.equal(A.moderatorView(q, st, 2).words.find(w => w.key === 'agile').hidden, true);
  A.moderate(q, st, { op: 'show', key: 'agile' });
  assert.equal(A.publicView(q, st, 2).words.length, 2);
});

test('Nube: máximo 3 respuestas por participante y sin repetir', () => {
  const { q, st } = mk({ type: 'wordcloud', text: 'x' });
  assert.ok(A.submit(q, st, 'p1', { text: 'a' }).ok);
  assert.ok(A.submit(q, st, 'p1', { text: 'A ' }).error);
  assert.ok(A.submit(q, st, 'p1', { text: 'b' }).ok);
  assert.ok(A.submit(q, st, 'p1', { text: 'c' }).ok);
  assert.ok(A.submit(q, st, 'p1', { text: 'd' }).error);
});

test('Votación: un voto por participante', () => {
  const { q, st } = mk({ type: 'poll', text: 'x', options: ['A', 'B', 'C'] });
  assert.ok(A.submit(q, st, 'p1', { choice: 1 }).ok);
  assert.ok(A.submit(q, st, 'p1', { choice: 2 }).error);
  assert.ok(A.submit(q, st, 'p2', { choice: 1 }).ok);
  assert.ok(A.submit(q, st, 'p3', { choice: 9 }).error);
  assert.deepEqual(A.publicView(q, st, 3).counts, [0, 2, 0]);
});

test('Ranking: exige ordenar todas las opciones y agrega posiciones', () => {
  const { q, st } = mk({ type: 'ranking', text: 'x', options: ['A', 'B', 'C'] });
  assert.ok(A.submit(q, st, 'p1', { order: [0, 1] }).error, 'faltan opciones');
  assert.ok(A.submit(q, st, 'p1', { order: [0, 0, 1] }).error, 'repetidas');
  assert.ok(A.submit(q, st, 'p1', { order: [2, 0, 1] }).ok);
  assert.ok(A.submit(q, st, 'p2', { order: [2, 1, 0] }).ok);
  const r = A.publicView(q, st, 2).rows;
  assert.equal(r[0].label, 'C');
  assert.equal(r[0].avgPos, 1);
  assert.equal(r.find(x => x.label === 'A').avgPos, 2.5);
});

test('100 puntos: acepta 100 enteros no negativos y rechaza 99 o 101', () => {
  const { q, st } = mk({ type: 'points', text: 'x', options: ['A', 'B', 'C'] });
  assert.ok(A.submit(q, st, 'p1', { points: [50, 49, 0] }).error, '99');
  assert.ok(A.submit(q, st, 'p1', { points: [50, 51, 0] }).error, '101');
  assert.ok(A.submit(q, st, 'p1', { points: [120, -20, 0] }).error, 'negativo');
  assert.ok(A.submit(q, st, 'p1', { points: [50.5, 49.5, 0] }).error, 'decimales');
  assert.ok(A.submit(q, st, 'p1', { points: [60, 40, 0] }).ok);
  assert.ok(A.submit(q, st, 'p2', { points: [0, 50, 50] }).ok);
  assert.ok(A.submit(q, st, 'p2', { points: [100, 0, 0] }).error, 'solo una vez');
  assert.deepEqual(A.publicView(q, st, 2).totals, [60, 90, 50]);
});

test('Q&A: pendiente solo la ve el facilitador; aprobada se proyecta sin nombre; se marca respondida', () => {
  const { q, st } = mk({ type: 'qa', text: 'Dudas' });
  assert.ok(A.submit(q, st, 'p1', { text: '¿Cuánto dura el sprint?' }).ok);
  let pub = A.publicView(q, st, 1);
  assert.equal(pub.questions.length, 0);
  assert.equal(pub.pendingCount, 1);
  const mod = A.moderatorView(q, st, 1);
  assert.equal(mod.questions.length, 1);
  assert.equal(mod.questions[0].status, 'pending');
  const id = mod.questions[0].id;
  assert.ok(A.moderate(q, st, { op: 'approve', id }));
  pub = A.publicView(q, st, 1);
  assert.equal(pub.questions.length, 1);
  assert.deepEqual(Object.keys(pub.questions[0]).sort(), ['id', 'status', 'text']);
  assert.ok(!JSON.stringify(pub).includes('p1'), 'sin identificador del participante');
  assert.ok(A.moderate(q, st, { op: 'answered', id }));
  assert.equal(A.publicView(q, st, 1).questions[0].status, 'answered');
});

test('Respuestas abiertas: el facilitador puede ocultar', () => {
  const { q, st } = mk({ type: 'open', text: '¿Qué mejorarías?' });
  A.submit(q, st, 'p1', { text: 'Más demos' });
  const id = A.moderatorView(q, st, 1).answers[0].id;
  A.moderate(q, st, { op: 'hide', id });
  assert.equal(A.publicView(q, st, 1).answers.length, 0);
});

test('Validación de completitud por tipo', () => {
  assert.equal(A.isComplete({ type: 'poll', text: 'x', options: ['A', ''] }), false);
  assert.equal(A.isComplete({ type: 'poll', text: 'x', options: ['A', 'B'] }), true);
  assert.equal(A.isComplete({ type: 'wordcloud', text: 'x' }), true);
  assert.equal(A.isComplete({ text: 'x', options: ['a', 'b', 'c', 'd'] }), true);
});
