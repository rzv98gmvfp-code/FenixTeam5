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
    if (!res.canJoin && !me?.playerId) $('joinErr').textContent = 'Esta partida ya comenzó.';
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

// ---------- Actividades (sin puntaje) ----------
const KIND = { wordcloud: '☁️ Nube de palabras', poll: '🗳️ Votación', ranking: '🏅 Ranking', points: '💯 100 puntos', open: '💬 Respuesta abierta', qa: '🙋 Pregunta anónima' };
let act = null;      // estado de la actividad actual en este celular
function emitAct(payload) {
  return new Promise(res => socket.emit('player:activity', payload, r => res(r || { error: 'Sin respuesta' })));
}
function actDone(title, msg, emoji = '✅') {
  $('waitAv').textContent = emoji; $('waitTitle').textContent = title; $('waitMsg').textContent = msg;
  show('wait');
}
function actErr(msg) { const e = $('acErr'); if (e) e.textContent = msg || ''; }

function renderTextActivity(a) {
  const isQa = a.type === 'qa', isCloud = a.type === 'wordcloud';
  if (a.remaining <= 0) return actDone('¡Gracias!', isQa ? 'Enviaste tus preguntas. El facilitador decide cuáles se proyectan.' : 'Ya enviaste todas tus respuestas. Mira la pantalla principal.');
  const field = isCloud
    ? `<input type="text" id="acIn" maxlength="${a.maxLen}" placeholder="Una palabra o frase corta" autocomplete="off" enterkeyhint="send">`
    : `<textarea id="acIn" maxlength="${a.maxLen}" placeholder="${isQa ? 'Escribe tu pregunta' : 'Escribe tu respuesta'}"></textarea>`;
  const note = isQa ? 'Tu pregunta es anónima. El facilitador decide cuáles se muestran en pantalla.'
    : isCloud ? 'Puedes enviar hasta 3. Mayúsculas y espacios no cuentan: «Agile» y «agile» son la misma.' : 'Tu respuesta se muestra sin tu nombre.';
  $('acBox').innerHTML = `<form class="card" id="acForm" style="display:flex;flex-direction:column;gap:10px">${field}
      <button class="big" type="submit">Enviar</button>
      <div class="note">${note} Te quedan ${a.remaining}.</div>
      <div class="err" id="acErr"></div></form>
    ${a.sent?.length ? `<div><div class="light-muted small" style="margin-bottom:6px">Enviaste:</div><div class="sentlist">${a.sent.map(w => `<span>${esc(w)}</span>`).join('')}</div></div>` : ''}`;
  show('activity');
  $('acForm').onsubmit = async e => {
    e.preventDefault();
    const text = $('acIn').value.trim();
    if (!text) return actErr('Escribe algo antes de enviar.');
    const btn = e.target.querySelector('button'); btn.disabled = true;
    const r = await emitAct({ text });
    btn.disabled = false;
    if (r.error) return actErr(r.error);
    Sound.sfx.answer(); vibrate(25);
    a.remaining = r.remaining;
    if (isCloud) a.sent = r.sent;
    toast(isQa ? 'Pregunta enviada' : 'Enviado ✓');
    renderTextActivity(a);
    $('acIn')?.focus();
  };
}

function renderPoll(a) {
  $('acBox').innerHTML = a.options.map((o, i) => `<button class="popt" data-i="${i}">${esc(o)}</button>`).join('') + '<div class="err" id="acErr"></div>';
  show('activity');
  $('acBox').onclick = async e => {
    const b = e.target.closest('.popt'); if (!b) return;
    $('acBox').querySelectorAll('.popt').forEach(x => (x.disabled = true));
    const r = await emitAct({ choice: +b.dataset.i });
    if (r.error) { $('acBox').querySelectorAll('.popt').forEach(x => (x.disabled = false)); return actErr(r.error); }
    Sound.sfx.answer(); vibrate(25);
    actDone('¡Voto registrado!', `Votaste por «${a.options[+b.dataset.i]}». Mira los resultados en la pantalla principal.`);
  };
}

function renderRanking(a) {
  if (!a.order) a.order = a.options.map((_, i) => i);
  $('acBox').innerHTML = `<div class="note light-muted">Ordena de más importante (1) a menos importante.</div>
    ${a.order.map((opt, pos) => `<div class="rk-row"><span class="n">${pos + 1}</span><span class="l">${esc(a.options[opt])}</span>
      <button data-mv="-1" data-p="${pos}" ${pos === 0 ? 'disabled' : ''} aria-label="Subir">↑</button>
      <button data-mv="1" data-p="${pos}" ${pos === a.order.length - 1 ? 'disabled' : ''} aria-label="Bajar">↓</button></div>`).join('')}
    <button class="big" id="acSend">Enviar mi orden</button><div class="err" id="acErr"></div>`;
  show('activity');
  $('acBox').onclick = async e => {
    const mv = e.target.closest('[data-mv]');
    if (mv) {
      const p = +mv.dataset.p, q = p + +mv.dataset.mv;
      [a.order[p], a.order[q]] = [a.order[q], a.order[p]];
      return renderRanking(a);
    }
    if (e.target.id !== 'acSend') return;
    e.target.disabled = true;
    const r = await emitAct({ order: a.order });
    if (r.error) { e.target.disabled = false; return actErr(r.error); }
    Sound.sfx.answer(); vibrate(25);
    actDone('¡Orden enviado!', 'Mira el ranking del grupo en la pantalla principal.');
  };
}

function renderPoints(a) {
  if (!a.alloc) a.alloc = a.options.map(() => 0);
  const total = a.pointsTotal || 100;
  const paint = () => {
    const vals = a.alloc;
    const valid = vals.every(v => Number.isInteger(v) && v >= 0);
    const sum = vals.reduce((x, y) => x + (Number.isFinite(y) ? y : 0), 0);
    const el = $('acSum');
    el.textContent = !valid ? 'Usa solo números enteros, sin negativos' : sum === total ? `¡Listo! Repartiste ${total} puntos` : sum < total ? `Llevas ${sum} de ${total} · te faltan ${total - sum}` : `Llevas ${sum} de ${total} · te sobran ${sum - total}`;
    el.className = 'sum ' + (valid && sum === total ? 'ok' : sum > total || !valid ? 'bad' : '');
    $('acSend').disabled = !(valid && sum === total);
  };
  $('acBox').innerHTML = `<div class="note light-muted">Reparte exactamente ${total} puntos entre las opciones (enteros, sin negativos).</div>
    ${a.options.map((o, i) => `<div class="pt-row"><span class="l">${esc(o)}</span>
      <button data-d="-10" data-i="${i}" aria-label="Quitar 10">−</button>
      <input type="number" inputmode="numeric" min="0" max="${total}" step="1" data-i="${i}" value="${a.alloc[i]}">
      <button data-d="10" data-i="${i}" aria-label="Sumar 10">＋</button></div>`).join('')}
    <div class="sum" id="acSum"></div>
    <button class="big" id="acSend" disabled>Enviar mis puntos</button><div class="err" id="acErr"></div>`;
  show('activity');
  paint();
  $('acBox').oninput = e => {
    if (!e.target.matches('input[data-i]')) return;
    const raw = e.target.value.trim();
    a.alloc[+e.target.dataset.i] = raw === '' ? 0 : Number(raw);
    paint();
  };
  $('acBox').onclick = async e => {
    const d = e.target.closest('[data-d]');
    if (d) {
      const i = +d.dataset.i;
      a.alloc[i] = Math.max(0, Math.min(total, (Number.isInteger(a.alloc[i]) ? a.alloc[i] : 0) + +d.dataset.d));
      $('acBox').querySelector(`input[data-i="${i}"]`).value = a.alloc[i];
      return paint();
    }
    if (e.target.id !== 'acSend') return;
    e.target.disabled = true;
    const r = await emitAct({ points: a.alloc });
    if (r.error) { paint(); return actErr(r.error); }
    Sound.sfx.answer(); vibrate(25);
    actDone('¡Puntos enviados!', 'Mira cómo quedó el reparto del grupo en la pantalla principal.');
  };
}

socket.on('activity', a => {
  clearInterval(timer);
  act = a;
  $('acNum').textContent = `${a.index + 1} / ${a.total}`;
  $('acKind').textContent = KIND[a.type] || '';
  $('acText').textContent = a.text;
  $('acBox').onclick = null; $('acBox').oninput = null;
  vibrate(40);
  if (!a.open) return actDone('Actividad cerrada', 'Espera la siguiente…', '⌛');
  if (['wordcloud', 'open', 'qa'].includes(a.type)) return renderTextActivity(a);
  if (a.done) return actDone('¡Listo!', 'Ya participaste en esta actividad. Mira la pantalla principal.');
  if (a.type === 'poll') return renderPoll(a);
  if (a.type === 'ranking') return renderRanking(a);
  if (a.type === 'points') return renderPoints(a);
});
socket.on('activityClosed', ({ isLast }) => {
  if (!act) return;
  act = null;
  actDone('Actividad cerrada', isLast ? 'Esperando el cierre de la sesión…' : 'Mira la pantalla principal. Prepárate para lo que sigue…', '👀');
});

// ---------- Final ----------
socket.on('finished', r => {
  clearInterval(timer);
  setScore(r.score);
  show('final');
  const medal = ['🏆', '🥈', '🥉'][r.rank - 1] || '🎉';
  $('endEmoji').textContent = medal;
  if (r.hasQuiz === false) {
    $('endEmoji').textContent = '🙌'; $('endTitle').textContent = '¡Gracias por participar!';
    $('endScore').textContent = ''; $('endPodium').innerHTML = '';
    localStorage.removeItem(KEY);
    return;
  }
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
