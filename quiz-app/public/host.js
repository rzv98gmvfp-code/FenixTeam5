const socket = io();
const $ = id => document.getElementById(id);
const SHAPES = ['▲', '◆', '●', '■'];
const STORE = 'trivia-questions-v1';
const SESSION = 'trivia-host-session';

let questions = load();
let session = null; // { pin, hostKey }
let lastResults = null;
let countdown = null;
const seenPlayers = new Set();

function load() {
  try { const q = JSON.parse(localStorage.getItem(STORE)); if (Array.isArray(q) && q.length) return q; } catch {}
  return JSON.parse(JSON.stringify(window.DEFAULT_QUESTIONS));
}
function save() { localStorage.setItem(STORE, JSON.stringify(questions)); }
function esc(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

function show(id) {
  for (const s of document.querySelectorAll('body > section')) s.classList.toggle('hidden', s.id !== id);
  window.scrollTo(0, 0);
}

// ---------------- Editor ----------------
function renderEditor() {
  const colors = ['var(--a)', 'var(--b)', 'var(--c)', 'var(--d)'];
  $('editor').innerHTML = questions.map((q, i) => `
    <div class="qedit" data-i="${i}">
      <div class="row">
        <strong style="font-size:18px">${i + 1}.</strong>
        <input class="qt" value="${esc(q.text)}" placeholder="Escribe la pregunta" style="flex:1">
        <button class="secondary up" title="Subir">↑</button>
        <button class="secondary down" title="Bajar">↓</button>
        <button class="danger del" title="Eliminar">✕</button>
      </div>
      <div class="opts">
        ${[0, 1, 2, 3].map(j => `
          <div class="opt-row">
            <span class="sw" style="background:${colors[j]}"></span>
            <input type="radio" name="c${i}" value="${j}" ${q.correct === j ? 'checked' : ''} title="Respuesta correcta">
            <input class="ot" data-j="${j}" value="${esc(q.options[j] || '')}" placeholder="Opción ${j + 1}">
          </div>`).join('')}
      </div>
    </div>`).join('');
}

$('editor').addEventListener('input', e => {
  const box = e.target.closest('.qedit'); if (!box) return;
  const q = questions[+box.dataset.i];
  if (e.target.classList.contains('qt')) q.text = e.target.value;
  if (e.target.classList.contains('ot')) q.options[+e.target.dataset.j] = e.target.value;
  if (e.target.type === 'radio') q.correct = +e.target.value;
  save();
});
$('editor').addEventListener('click', e => {
  const box = e.target.closest('.qedit'); if (!box) return;
  const i = +box.dataset.i;
  if (e.target.classList.contains('del')) { if (questions.length > 1) questions.splice(i, 1); }
  else if (e.target.classList.contains('up') && i > 0) [questions[i - 1], questions[i]] = [questions[i], questions[i - 1]];
  else if (e.target.classList.contains('down') && i < questions.length - 1) [questions[i + 1], questions[i]] = [questions[i], questions[i + 1]];
  else return;
  save(); renderEditor();
});
$('add').onclick = () => {
  questions.push({ text: '', options: ['', '', '', ''], correct: 0 });
  save(); renderEditor();
  $('editor').lastElementChild.querySelector('.qt').focus();
};
$('reset').onclick = () => {
  if (!confirm('¿Reemplazar tus preguntas por las de ejemplo?')) return;
  questions = JSON.parse(JSON.stringify(window.DEFAULT_QUESTIONS)); save(); renderEditor();
};

$('create').onclick = () => {
  $('setupErr').textContent = '';
  const n = $('count').value;
  const valid = questions.filter(q => q.text.trim() && q.options.length === 4 && q.options.every(o => o && o.trim()));
  const invalid = questions.length - valid.length;
  let chosen = n === 'all' ? valid : valid.slice(0, +n);
  if (n !== 'all' && valid.length < +n) {
    $('setupErr').textContent = `Necesitas ${n} preguntas completas y tienes ${valid.length}.` + (invalid ? ` (${invalid} incompletas)` : '');
    return;
  }
  if (!chosen.length) { $('setupErr').textContent = 'Agrega al menos una pregunta completa.'; return; }
  $('create').disabled = true;
  socket.emit('host:create', { questions: chosen, timeLimit: +$('time').value }, res => {
    $('create').disabled = false;
    if (res.error) { $('setupErr').textContent = res.error; return; }
    session = { pin: res.pin, hostKey: res.hostKey };
    sessionStorage.setItem(SESSION, JSON.stringify(session));
    showLobby(res);
  });
};

// ---------------- Sala de espera ----------------
function showLobby(res) {
  $('qr').src = res.qr;
  $('joinUrl').textContent = res.joinUrl;
  $('pinBig').textContent = res.pin;
  $('qCount').textContent = `${res.totalQuestions} preguntas`;
  show('lobby');
}
$('copy').onclick = async () => {
  try { await navigator.clipboard.writeText($('joinUrl').textContent); $('copy').textContent = '¡Copiada!'; }
  catch { $('copy').textContent = 'Copia la liga manualmente'; }
  setTimeout(() => ($('copy').textContent = 'Copiar liga'), 1500);
};

socket.on('lobby', ({ players }) => {
  requestAnimationFrame(() => players.forEach(p => seenPlayers.add(p.id)));
  $('playerCount').textContent = `${players.length} jugador${players.length === 1 ? '' : 'es'}`;
  $('start').disabled = players.length === 0;
  $('waiting').classList.toggle('hidden', players.length > 0);
  $('players').innerHTML = players.map(p =>
    `<span class="chip ${p.connected ? '' : 'off'} ${seenPlayers.has(p.id) ? '' : 'new'}">${esc(p.name)}<button data-id="${p.id}" title="Sacar">✕</button></span>`).join('');
});
$('players').addEventListener('click', e => {
  const id = e.target.dataset.id;
  if (id && confirm('¿Sacar a este jugador?')) socket.emit('host:kick', { hostKey: session.hostKey, playerId: id });
});
$('start').onclick = () => socket.emit('host:next', { hostKey: session.hostKey });

// ---------------- Pregunta ----------------
socket.on('question', q => {
  $('qNum').textContent = `Pregunta ${q.index + 1} de ${q.total}`;
  $('qText').textContent = q.text;
  $('answered').textContent = `${q.answeredCount || 0} / ${q.playerCount || 0} respuestas`;
  $('qOpts').innerHTML = q.options.map((o, i) =>
    `<div class="opt opt-${i}"><span class="shape">${SHAPES[i]}</span>${esc(o)}</div>`).join('');
  startCountdown(q.remainingMs);
  show('question');
});
socket.on('answerCount', ({ answeredCount, playerCount }) => {
  $('answered').textContent = `${answeredCount} / ${playerCount} respuestas`;
});
$('skip').onclick = () => socket.emit('host:next', { hostKey: session.hostKey });

function startCountdown(ms) {
  clearInterval(countdown);
  const end = Date.now() + ms;
  const tick = () => {
    const s = Math.max(0, Math.ceil((end - Date.now()) / 1000));
    $('timer').textContent = s;
    if (s <= 0) clearInterval(countdown);
  };
  tick();
  countdown = setInterval(tick, 200);
}

// ---------------- Resultados ----------------
socket.on('results', r => {
  clearInterval(countdown);
  lastResults = r;
  $('rNum').textContent = `Pregunta ${r.index + 1} de ${r.total}`;
  $('rText').textContent = r.text;
  const max = Math.max(1, ...r.counts);
  $('bars').innerHTML = r.counts.map((c, i) => `
    <div class="bar ${i === r.correct ? '' : 'dim'}">
      <div class="n">${c}${i === r.correct ? ' ✔' : ''}</div>
      <div class="fill opt-${i}" style="height:0%" data-h="${(c / max) * 85}"></div>
    </div>`).join('');
  requestAnimationFrame(() => requestAnimationFrame(() =>
    document.querySelectorAll('#bars .fill').forEach(f => (f.style.height = f.dataset.h + '%'))));
  $('rOpts').innerHTML = r.options.map((o, i) =>
    `<div class="opt opt-${i} ${i === r.correct ? 'is-correct' : 'dim'}"><span class="shape">${SHAPES[i]}</span>${esc(o)}</div>`).join('');
  show('results');
});

$('toBoard').onclick = () => {
  const r = lastResults;
  $('bNum').textContent = `Después de ${r.index + 1} de ${r.total}`;
  $('next').textContent = r.isLast ? 'Ver ganador 🏆' : 'Siguiente pregunta ▶';
  $('boardList').innerHTML = r.leaderboard.slice(0, 10).map((p, i) => `
    <li style="animation-delay:${i * 60}ms"><span class="rank">${p.rank}</span>
      <span>${esc(p.name)}${p.streak >= 2 ? ` <small title="Racha">🔥${p.streak}</small>` : ''}</span>
      <span>${p.score.toLocaleString('es-MX')}</span></li>`).join('') ||
    '<li><span></span><span>Sin jugadores</span><span></span></li>';
  show('board');
};
$('next').onclick = () => socket.emit('host:next', { hostKey: session.hostKey });

// ---------------- Final ----------------
socket.on('finished', ({ leaderboard }) => {
  clearInterval(countdown);
  const [p1, p2, p3] = leaderboard;
  const step = (p, cls, n) => p ? `
    <div class="step ${cls}"><div class="name">${esc(p.name)}</div>
      <div class="light-muted" style="margin-bottom:6px">${p.score.toLocaleString('es-MX')} pts</div>
      <div class="block">${n}</div></div>` : '';
  $('podium').innerHTML = step(p2, 'p2', 2) + step(p1, 'p1', 1) + step(p3, 'p3', 3);
  $('finalList').innerHTML = leaderboard.slice(3).map((p, i) => `
    <li style="animation-delay:${i * 50}ms"><span class="rank">${p.rank}</span><span>${esc(p.name)}</span>
      <span>${p.score.toLocaleString('es-MX')}</span></li>`).join('');
  sessionStorage.removeItem(SESSION);
  show('final');
});
$('again').onclick = () => { session = null; show('setup'); };

// ---------------- Inicio / reconexión ----------------
renderEditor();
function tryResume() {
  let saved = null;
  try { saved = JSON.parse(sessionStorage.getItem(SESSION)); } catch {}
  if (!saved) return;
  socket.emit('host:resume', saved, res => {
    if (res.error) { sessionStorage.removeItem(SESSION); return; }
    session = saved;
    if (res.state === 'lobby') showLobby(res);
  });
}
socket.on('connect', () => {
  if (session) socket.emit('host:resume', session, () => {});
  else tryResume();
});
