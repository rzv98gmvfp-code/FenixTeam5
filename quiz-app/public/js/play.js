// Pantalla del jugador (celular).
const socket = io();
const KEY = 'trivia-player';
const AVATARS = ['🦊', '🐼', '🐯', '🦁', '🐸', '🐵', '🦄', '🐙', '🐳', '🦉', '🐧', '🐨', '🐶', '🐱', '🐰', '🐻', '🦖', '🐝', '🦋', '🐢', '🚀', '⚡', '🔥', '🌟'];

let me = null;          // { pin, playerId, name, avatar }
let timer = null;
let chosen = null;
let avatar = AVATARS[(Math.random() * AVATARS.length) | 0];

function show(id) {
  for (const s of document.querySelectorAll('section.screen')) s.classList.toggle('hidden', s.id !== id);
  document.body.classList.remove('fb-ok', 'fb-bad');
  scrollTo(0, 0);
}
function setScore(n) { $('meScore').textContent = `${fmt(n)} pts`; }
function setImg(el, src) { el.classList.toggle('hidden', !src); if (src) el.src = src; else el.removeAttribute('src'); }
const cleanPin = v => String(v || '').replace(/\D/g, '').slice(0, 6);

// ---------- Unirse ----------
const urlPin = (location.pathname.match(/\/play\/(\d+)/) || [])[1] || new URLSearchParams(location.search).get('pin') || '';
if (urlPin) { $('pin').value = urlPin; $('pinWrap').classList.add('hidden'); checkPin(urlPin); }

function renderAvatars() {
  $('avatars').innerHTML = AVATARS.map(a => `<button type="button" class="${a === avatar ? 'sel' : ''}" data-a="${a}" aria-label="Avatar ${a}">${a}</button>`).join('');
}
$('avatars').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { avatar = b.dataset.a; renderAvatars(); } });
renderAvatars();

try {
  const saved = JSON.parse(localStorage.getItem(KEY));
  if (saved && (!urlPin || saved.pin === urlPin)) me = saved;
  if (saved?.name) $('name').value = saved.name;
  if (saved?.avatar) { avatar = saved.avatar; renderAvatars(); }
} catch {}

function checkPin(pin) {
  socket.emit('player:check', { pin: cleanPin(pin) }, res => {
    if (res.error) { $('joinErr').textContent = res.error; $('pinWrap').classList.remove('hidden'); return; }
    $('gameTitle').textContent = res.title;
    setBranding(res.branding);
    if (res.state !== 'lobby' && !me?.playerId) $('joinErr').textContent = 'Esta partida ya comenzó.';
  });
}
$('pin').addEventListener('input', () => { const p = cleanPin($('pin').value); if (p.length === 6) checkPin(p); });

function setBranding(on) { $('brandFoot').classList.toggle('hidden', !on); }
function onJoined(res) {
  setBranding(res.branding);
  me = { pin: me?.pin || cleanPin($('pin').value), playerId: res.playerId, name: res.name, avatar: res.avatar };
  localStorage.setItem(KEY, JSON.stringify(me));
  $('meName').textContent = res.name; $('meAv').textContent = res.avatar;
  setScore(res.score || 0);
  $('topbar').classList.remove('hidden');
  if (res.state === 'lobby') {
    $('waitAv').textContent = res.avatar;
    $('waitTitle').textContent = `¡Ya estás dentro, ${res.name}!`;
    $('waitMsg').textContent = '¿Ves tu nombre en la pantalla principal? El juego empezará en cuanto el anfitrión lo indique.';
    show('wait');
  }
}

$('joinForm').addEventListener('submit', e => {
  e.preventDefault();
  Sound.init();
  $('joinErr').textContent = '';
  const pin = cleanPin($('pin').value), name = $('name').value.trim();
  if (pin.length !== 6) { $('joinErr').textContent = 'Escribe el código de 6 dígitos.'; $('pinWrap').classList.remove('hidden'); return; }
  if (!name) { $('joinErr').textContent = 'Escribe tu nombre.'; $('name').focus(); return; }
  me = { pin };
  $('joinBtn').disabled = true;
  socket.emit('player:join', { pin, name, avatar }, res => {
    $('joinBtn').disabled = false;
    if (res.error) { $('joinErr').textContent = res.error; return; }
    Sound.sfx.join(); vibrate(40);
    onJoined(res);
  });
});

// Reconexión automática (si recarga la página o se cae la red)
socket.on('connect', () => {
  if (!me?.playerId) return;
  socket.emit('player:join', { pin: me.pin, playerId: me.playerId }, res => {
    if (res.error) { localStorage.removeItem(KEY); me = null; $('topbar').classList.add('hidden'); show('join'); return; }
    onJoined(res);
  });
});

// ---------- Lectura ----------
socket.on('intro', q => {
  clearInterval(timer);
  $('inNum').textContent = `Pregunta ${q.index + 1} de ${q.total}`;
  $('inText').textContent = q.text;
  setImg($('inImg'), q.image);
  const total = q.readRemainingMs || 4000, end = Date.now() + total;
  const tick = () => { const left = Math.max(0, end - Date.now()); $('inBar').style.width = (left / total) * 100 + '%'; if (!left) clearInterval(timer); };
  tick(); timer = setInterval(tick, 50);
  show('intro'); vibrate(30);
});

// ---------- Pregunta ----------
socket.on('question', q => {
  clearInterval(timer);
  chosen = null;
  $('aNum').textContent = `${q.index + 1} / ${q.total}`;
  $('aText').textContent = q.text;
  setImg($('aImg'), q.image);
  $('aOpts').innerHTML = q.options.map((o, i) =>
    `<button class="opt opt-${i}" data-i="${i}"><span class="shape">${SHAPES[i]}</span>${esc(o)}</button>`).join('');
  show('answer');
  const total = q.timeLimit * 1000, end = Date.now() + q.remainingMs;
  const tick = () => {
    const left = Math.max(0, end - Date.now());
    $('aBar').style.width = (left / total) * 100 + '%';
    $('aSec').textContent = `⏱ ${Math.ceil(left / 1000)} s`;
    if (!left) clearInterval(timer);
  };
  tick(); timer = setInterval(tick, 100);
  if (q.alreadyAnswered) showSent(null);
  vibrate(60);
});

$('aOpts').addEventListener('click', e => {
  const btn = e.target.closest('button[data-i]');
  if (!btn || chosen !== null) return;
  chosen = +btn.dataset.i;
  for (const b of $('aOpts').children) { b.disabled = true; if (b !== btn) b.classList.add('dim'); }
  Sound.sfx.answer(); vibrate(25);
  socket.emit('player:answer', { choice: chosen }, res => {
    if (res.error) {
      $('waitAv').textContent = '⌛'; $('waitTitle').textContent = res.error; $('waitMsg').textContent = 'Espera la siguiente pregunta.';
      show('wait'); return;
    }
    showSent(chosen);
  });
});

function showSent(i) {
  clearInterval(timer);
  $('sentShape').className = 'sent-shape ' + (i === null ? '' : `opt-${i}`);
  $('sentShape').innerHTML = i === null ? '✓' : SHAPES[i];
  const msgs = ['¿Habrás sido el más rápido?', 'Esperando a los demás jugadores…', 'Cruza los dedos 🤞', '¡Buena elección! …¿o no?'];
  $('sentMsg').textContent = msgs[(Math.random() * msgs.length) | 0];
  show('sent');
}

// ---------- Resultado ----------
socket.on('answerResult', r => {
  clearInterval(timer);
  setScore(r.score);
  show('feedback');
  if (r.correct) {
    document.body.classList.add('fb-ok');
    $('fEmoji').textContent = r.streak >= 3 ? '🔥' : '🎉';
    $('fTitle').textContent = '¡Correcto!';
    $('fPoints').textContent = `+${fmt(r.points)}`;
    $('fStreak').textContent = r.streak >= 2 ? `Racha de ${r.streak} aciertos · bono incluido` : '';
    $('fCorrect').classList.add('hidden');
    Sound.sfx.correct(); vibrate([60, 50, 60]);
  } else {
    document.body.classList.add('fb-bad');
    $('fEmoji').textContent = r.answered ? '😬' : '⌛';
    $('fTitle').textContent = r.answered ? 'Incorrecto' : 'Se acabó el tiempo';
    $('fPoints').textContent = '+0';
    $('fStreak').textContent = '';
    $('fCorrect').classList.remove('hidden');
    $('fCorrect').innerHTML = `La respuesta correcta era:<br><b>${esc(LETTERS[r.correctIndex])}. ${esc(r.correctText)}</b>`;
    Sound.sfx.wrong(); vibrate(300);
  }
  let move = '';
  if (r.prevRank && r.prevRank !== r.rank) move = r.prevRank > r.rank ? ` ▲ subiste ${r.prevRank - r.rank}` : ` ▼ bajaste ${r.rank - r.prevRank}`;
  const gap = r.rank > 1 && r.aheadName ? `<br><span style="opacity:.85;font-weight:600">A ${fmt(r.gap)} pts de ${esc(r.aheadName)}</span>` : (r.rank === 1 ? '<br><span style="opacity:.85;font-weight:600">¡Vas a la cabeza! 👑</span>' : '');
  $('fRank').innerHTML = `Lugar <b>${r.rank}</b> de ${r.totalPlayers}${move} · ${fmt(r.score)} pts${gap}`;
  $('fNext').textContent = r.isLast ? 'Esperando los resultados finales…' : 'Mira la pantalla principal. Prepárate para la siguiente…';
});

// ---------- Final ----------
socket.on('finished', r => {
  clearInterval(timer);
  setScore(r.score);
  show('final');
  const medal = ['🏆', '🥈', '🥉'][r.rank - 1] || '🎉';
  $('endEmoji').textContent = medal;
  $('endTitle').textContent = r.rank === 1 ? '¡Ganaste!' : `Lugar ${r.rank} de ${r.totalPlayers}`;
  $('endScore').textContent = `${fmt(r.score)} puntos · ${r.correctCount} de ${r.totalQuestions} correctas`;
  $('endPodium').innerHTML = r.podium.map(p =>
    `<li class="${p.id === me?.playerId ? 'me' : ''}"><span class="rank">${p.rank}</span><span class="av">${esc(p.avatar)}</span><span>${esc(p.name)}</span><span>${fmt(p.score)}</span></li>`).join('');
  if (r.rank <= 3) { confetti(3500); Sound.sfx.fanfare(); } else Sound.sfx.reveal();
  localStorage.removeItem(KEY);
});

socket.on('kicked', () => {
  localStorage.removeItem(KEY); me = null;
  $('topbar').classList.add('hidden');
  $('joinErr').textContent = 'El anfitrión te sacó de la partida.';
  show('join');
});

function syncMute() { $('muteBtn').textContent = Sound.isMuted() ? '🔇' : '🔊'; }
$('muteBtn').onclick = () => { Sound.setMuted(!Sound.isMuted()); syncMute(); };
syncMute();
