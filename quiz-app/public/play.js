const socket = io();
const $ = id => document.getElementById(id);
const SHAPES = ['▲', '◆', '●', '■'];
const KEY = 'trivia-player';

let me = null; // { pin, playerId, name }
let timerInt = null;

function esc(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function show(id) { for (const s of document.querySelectorAll('body > section')) s.classList.toggle('hidden', s.id !== id); }
function setScore(score) { $('meScore').textContent = `${Number(score).toLocaleString('es-MX')} pts`; }
function vibrate(p) { try { navigator.vibrate && navigator.vibrate(p); } catch {} }

// PIN desde la liga: /play/123456 o /play?pin=123456
const urlPin = (location.pathname.match(/\/play\/(\d+)/) || [])[1] || new URLSearchParams(location.search).get('pin') || '';
if (urlPin) { $('pin').value = urlPin; $('pin').closest('input').style.display = 'none'; }

try {
  const saved = JSON.parse(localStorage.getItem(KEY));
  if (saved && (!urlPin || saved.pin === urlPin)) me = saved;
  if (saved?.name) $('name').value = saved.name;
} catch {}

function onJoined(res) {
  me = { pin: me?.pin || $('pin').value.trim(), playerId: res.playerId, name: res.name };
  localStorage.setItem(KEY, JSON.stringify(me));
  $('meName').textContent = res.name;
  setScore(res.score || 0);
  $('topbar').classList.remove('hidden');
  if (res.state === 'lobby') {
    $('waitTitle').textContent = `¡Ya estás dentro, ${res.name}!`;
    $('waitMsg').textContent = 'Mira la pantalla principal. El juego empezará pronto.';
    show('wait');
  }
}

$('joinForm').addEventListener('submit', e => {
  e.preventDefault();
  $('joinErr').textContent = '';
  const pin = $('pin').value.replace(/\D/g, '');
  const name = $('name').value.trim();
  me = { pin };
  socket.emit('player:join', { pin, name }, res => {
    if (res.error) { $('joinErr').textContent = res.error; if (!urlPin) $('pin').style.display = ''; return; }
    onJoined(res);
  });
});

// Reconexión automática (si recarga la página o se cae la red)
socket.on('connect', () => {
  if (!me?.playerId) return;
  socket.emit('player:join', { pin: me.pin, playerId: me.playerId }, res => {
    if (res.error) { localStorage.removeItem(KEY); me = null; show('join'); $('topbar').classList.add('hidden'); return; }
    onJoined(res);
  });
});

// ---------------- Pregunta ----------------
socket.on('question', q => {
  $('aNum').textContent = `Pregunta ${q.index + 1} de ${q.total}`;
  $('aText').textContent = q.text;
  $('aOpts').innerHTML = q.options.map((o, i) =>
    `<button class="opt opt-${i}" data-i="${i}"><span class="shape">${SHAPES[i]}</span>${esc(o)}</button>`).join('');
  show('answer');
  clearInterval(timerInt);
  const total = q.timeLimit * 1000;
  const end = Date.now() + q.remainingMs;
  const bar = $('aBar');
  const tick = () => {
    const left = Math.max(0, end - Date.now());
    bar.style.width = (left / total) * 100 + '%';
    if (left <= 0) clearInterval(timerInt);
  };
  tick(); timerInt = setInterval(tick, 100);
  if (q.alreadyAnswered) waitingAfterAnswer();
  vibrate(60);
});

$('aOpts').addEventListener('click', e => {
  const btn = e.target.closest('button[data-i]');
  if (!btn) return;
  const choice = +btn.dataset.i;
  for (const b of $('aOpts').children) { b.disabled = true; if (b !== btn) b.classList.add('dim'); }
  socket.emit('player:answer', { choice }, res => {
    if (res.error) { $('waitTitle').textContent = res.error; $('waitMsg').textContent = 'Espera la siguiente pregunta.'; show('wait'); return; }
    waitingAfterAnswer();
  });
});

function waitingAfterAnswer() {
  $('waitTitle').textContent = '¡Respuesta enviada!';
  $('waitMsg').textContent = 'Esperando a los demás jugadores…';
  show('wait');
}

// ---------------- Resultado ----------------
socket.on('answerResult', r => {
  clearInterval(timerInt);
  setScore(r.score);
  if (r.correct) {
    $('fEmoji').textContent = '✅'; $('fTitle').textContent = '¡Correcto!';
    $('fPoints').textContent = `+${r.points} pts` + (r.streak >= 2 ? `  🔥 racha ${r.streak}` : '');
    document.body.style.background = 'var(--ok)'; vibrate([80, 60, 80]);
  } else {
    $('fEmoji').textContent = r.answered ? '❌' : '⌛';
    $('fTitle').textContent = r.answered ? 'Incorrecto' : 'Se acabó el tiempo';
    $('fPoints').textContent = '+0 pts';
    document.body.style.background = 'var(--bad)'; vibrate(300);
  }
  $('fCorrect').textContent = r.correct ? '' : `La respuesta correcta era: ${r.correctText}`;
  $('fRank').textContent = `Vas en el lugar ${r.rank} de ${r.totalPlayers} · ${r.score.toLocaleString('es-MX')} pts`;
  $('fNext').textContent = r.isLast ? 'Esperando los resultados finales…' : 'Prepárate para la siguiente pregunta…';
  show('feedback');
});

socket.on('question', () => { document.body.style.background = ''; });

// ---------------- Final ----------------
socket.on('finished', r => {
  document.body.style.background = '';
  setScore(r.score);
  $('endEmoji').textContent = r.rank === 1 ? '🏆' : r.rank === 2 ? '🥈' : r.rank === 3 ? '🥉' : '🎉';
  $('endTitle').textContent = r.rank === 1 ? '¡Ganaste!' : `Quedaste en el lugar ${r.rank} de ${r.totalPlayers}`;
  $('endScore').textContent = `${r.score.toLocaleString('es-MX')} puntos`;
  $('endPodium').innerHTML = r.podium.map(p =>
    `<li class="${p.id === me?.playerId ? 'me' : ''}"><span class="rank">${p.rank}</span><span>${esc(p.name)}</span><span>${p.score.toLocaleString('es-MX')}</span></li>`).join('');
  localStorage.removeItem(KEY);
  show('final');
});

socket.on('kicked', () => {
  localStorage.removeItem(KEY); me = null;
  $('topbar').classList.add('hidden');
  $('joinErr').textContent = 'El anfitrión te sacó de la partida.';
  show('join');
});
