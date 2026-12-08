// Pantalla del anfitrión: panel de trivias, editor y conducción del juego.
const socket = io();
const SESSION = 'trivia-host-session';
const GAME_SCREENS = ['lobby', 'intro', 'question', 'results', 'board', 'final'];

let quizzes = [];
let editing = null;       // trivia abierta en el editor
let playing = null;       // trivia de la partida actual
let session = null;       // { pin, hostKey, quizId }
let screen = 'dash';
let lastResults = null;
let finalBoard = null;
let ringTimer = null, introTimer = null;
let knownPlayers = new Set();
let pendingImport = null; // 'new' | 'editor'
let imageTarget = null;

// ====================== Navegación ======================
function show(id) {
  screen = id;
  for (const s of document.querySelectorAll('body > section')) s.classList.toggle('hidden', s.id !== id);
  const inGame = GAME_SCREENS.includes(id);
  document.body.classList.toggle('light', !inGame);
  $('logo').src = inGame ? '/img/logo_dojo_blanco.png' : '/img/logo_dojo.png';
  $('gameTools').classList.toggle('hidden', !inGame);
  $('gameControls').classList.toggle('hidden', !inGame || id === 'final');
  $('kbdHint').classList.toggle('hidden', !inGame);
  scrollTo(0, 0);
}

// ====================== Panel: Mis trivias ======================
async function loadQuizzes() {
  quizzes = await Store.all();
  if (!quizzes.length && !localStorage.getItem('trivia-seeded')) {
    // Migra preguntas de la versión anterior y crea ejemplos
    try {
      const old = JSON.parse(localStorage.getItem('trivia-questions-v1'));
      if (Array.isArray(old) && old.length) await Store.put(Store.newQuiz({ title: 'Mi primera trivia', questions: old.map(q => ({ ...Store.blankQuestion(), ...q })) }));
    } catch {}
    for (const s of SAMPLE_QUIZZES) await Store.put(Store.newQuiz({ ...s, questions: s.questions.map(q => ({ ...Store.blankQuestion(), ...q })) }));
    localStorage.setItem('trivia-seeded', '1');
    quizzes = await Store.all();
  }
  renderDash();
}

function renderDash() {
  const cards = quizzes.map(q => {
    const complete = q.questions.filter(Store.isComplete).length;
    const missing = q.questions.length - complete;
    const imgs = q.questions.filter(x => x.image).length;
    return `
      <div class="qcard-dash" data-id="${q.id}">
        <button class="kebab" data-act="menu" aria-label="Más opciones">⋯</button>
        <h3>${esc(q.title || 'Sin nombre')}</h3>
        <div class="desc">${esc(q.description || '')}</div>
        <div class="meta">
          <span>${complete} pregunta${complete === 1 ? '' : 's'}</span>
          <span>${q.timeLimit} s</span>
          ${imgs ? `<span>🖼 ${imgs}</span>` : ''}
          ${q.plays ? `<span>Jugada ${q.plays} ${q.plays === 1 ? 'vez' : 'veces'}</span>` : ''}
          ${missing ? `<span class="warn">${missing} incompleta${missing === 1 ? '' : 's'}</span>` : ''}
        </div>
        <div class="actions">
          <button data-act="play" ${complete ? '' : 'disabled'}>▶ Jugar</button>
          <button class="secondary" data-act="edit">Editar</button>
        </div>
      </div>`;
  }).join('');
  $('quizGrid').innerHTML = cards + `<button class="qcard-new" id="newCard">＋ Crear nueva trivia</button>`;
}

$('quizGrid').addEventListener('click', async e => {
  if (e.target.closest('#newCard')) return createQuiz();
  const card = e.target.closest('.qcard-dash'); if (!card) return;
  const quiz = quizzes.find(q => q.id === card.dataset.id);
  const act = e.target.closest('[data-act]')?.dataset.act;
  document.querySelectorAll('.menu').forEach(m => m.remove());
  if (act === 'play') openPlayModal(quiz);
  else if (act === 'edit') openEditor(quiz);
  else if (act === 'menu') {
    const m = document.createElement('div');
    m.className = 'menu';
    m.innerHTML = `<button data-act="dup">Duplicar</button><button data-act="export">Exportar a Excel (CSV)</button><button data-act="del" class="del">Eliminar</button>`;
    card.appendChild(m);
    e.stopPropagation();
  } else if (act === 'dup') {
    await Store.put({ ...structuredClone(quiz), id: Store.uid(), title: quiz.title + ' (copia)', plays: 0, createdAt: Date.now() });
    toast('Trivia duplicada'); loadQuizzes();
  } else if (act === 'export') {
    const rows = [['Pregunta', 'Opción A', 'Opción B', 'Opción C', 'Opción D', 'Correcta', 'Segundos', 'Imagen (URL opcional)'],
      ...quiz.questions.map(q => [q.text, ...q.options, LETTERS[q.correct], q.time || '', q.image && !q.image.startsWith('data:') ? q.image : ''])];
    downloadFile(`${quiz.title || 'trivia'}.csv`, '﻿' + rows.map(r => r.map(csvCell).join(',')).join('\r\n'), 'text/csv');
  } else if (act === 'del') {
    if (!confirm(`¿Eliminar "${quiz.title}"? Esta acción no se puede deshacer.`)) return;
    await Store.del(quiz.id); toast('Trivia eliminada'); loadQuizzes();
  }
});
document.addEventListener('click', e => { if (!e.target.closest('.menu, .kebab')) document.querySelectorAll('.menu').forEach(m => m.remove()); });

async function createQuiz(data) {
  const q = Store.newQuiz(data);
  await Store.put(q);
  await loadQuizzes();
  openEditor(quizzes.find(x => x.id === q.id));
}
$('newBtn').onclick = () => createQuiz();
$('tplBtn').onclick = () => downloadFile('plantilla-trivia.csv', Importer.templateCSV(), 'text/csv');
$('importBtn').onclick = () => { pendingImport = 'new'; $('fileIn').value = ''; $('fileIn').click(); };
$('restoreBtn').onclick = () => { pendingImport = 'new'; $('fileIn').accept = '.json'; $('fileIn').value = ''; $('fileIn').click(); $('fileIn').accept = '.xlsx,.csv,.txt,.json'; };
$('backupBtn').onclick = async () => {
  const all = await Store.all();
  downloadFile(`respaldo-trivias-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify({ app: 'trivia-en-vivo', version: 1, quizzes: all }), 'application/json');
};

$('fileIn').addEventListener('change', async () => {
  const file = $('fileIn').files[0]; if (!file) return;
  try {
    const res = await Importer.fromFile(file);
    if (res.kind === 'quizzes') {
      for (const q of res.quizzes) await Store.put({ ...Store.newQuiz(), ...q, id: Store.uid() });
      toast(`${res.quizzes.length} trivia(s) restaurada(s)`);
      await loadQuizzes();
      return;
    }
    if (!res.questions.length) throw new Error('No encontré preguntas. Revisa que el archivo tenga el formato de la plantilla.');
    const incomplete = res.questions.filter(q => !Store.isComplete(q)).length;
    if (pendingImport === 'editor' && editing) {
      // Si la única pregunta está vacía, se reemplaza
      if (editing.questions.length === 1 && !editing.questions[0].text.trim()) editing.questions = [];
      editing.questions.push(...res.questions);
      renderEditor(); save();
    } else {
      await createQuiz({ title: res.title, questions: res.questions });
    }
    toast(`${res.questions.length} preguntas importadas` + (incomplete ? ` · ${incomplete} por completar` : ''), 3500);
  } catch (err) {
    alert(err.message || 'No se pudo leer el archivo.');
  }
});

// ====================== Editor ======================
function openEditor(quiz) {
  editing = structuredClone(quiz);
  $('edTitle').value = editing.title;
  $('edDesc').value = editing.description || '';
  $('edTime').value = String(editing.timeLimit);
  $('saveState').textContent = '';
  renderEditor();
  show('editor');
}

const TIME_OPTS = [0, 10, 15, 20, 30, 45, 60, 90, 120];
function renderEditor() {
  $('qList').innerHTML = editing.questions.map((q, i) => `
    <div class="qe ${Store.isComplete(q) ? '' : 'incomplete'}" data-i="${i}">
      <div class="qe-head">
        <div class="qe-num">${i + 1}</div>
        <textarea class="qt" rows="2" maxlength="300" placeholder="Escribe la pregunta">${esc(q.text)}</textarea>
        <div class="qe-tools">
          <button data-act="up" title="Subir" ${i === 0 ? 'disabled' : ''}>↑</button>
          <button data-act="down" title="Bajar" ${i === editing.questions.length - 1 ? 'disabled' : ''}>↓</button>
          <button data-act="dup" title="Duplicar">⧉</button>
          <button data-act="del" class="del" title="Eliminar">✕</button>
        </div>
      </div>
      <div class="qe-mid">
        ${q.image
          ? `<div class="qe-img"><img src="${esc(q.image)}" alt=""><button data-act="rmimg" title="Quitar imagen">✕</button></div>`
          : `<button class="secondary" data-act="img" style="padding:8px 14px;font-size:14px">🖼 Agregar imagen</button>`}
        <label class="small" style="margin:0;font-weight:600;color:var(--muted)">Tiempo:</label>
        <select class="qtime">${TIME_OPTS.map(t => `<option value="${t}" ${Number(q.time || 0) === t ? 'selected' : ''}>${t ? t + ' s' : 'Predeterminado'}</option>`).join('')}</select>
      </div>
      <div class="qe-opts">
        ${[0, 1, 2, 3].map(j => `
          <div class="qo ${q.correct === j ? 'correct' : ''}">
            <span class="sw opt-${j}">${SHAPES[j]}</span>
            <input class="ot" data-j="${j}" maxlength="120" value="${esc(q.options[j] || '')}" placeholder="Opción ${LETTERS[j]}">
            <button class="mark" data-act="correct" data-j="${j}" title="Marcar como correcta">${q.correct === j ? '✓ Correcta' : 'Correcta'}</button>
          </div>`).join('')}
      </div>
    </div>`).join('');
  updateStats();
}

function updateStats() {
  const total = editing.questions.length;
  const ok = editing.questions.filter(Store.isComplete).length;
  $('edStats').textContent = `${total} pregunta${total === 1 ? '' : 's'}` + (ok < total ? ` · ${total - ok} incompleta${total - ok === 1 ? '' : 's'}` : ' · todas completas ✓');
  $('edPlay').disabled = ok === 0;
}

let saveT = null;
function save() {
  $('saveState').textContent = 'Guardando…';
  clearTimeout(saveT);
  saveT = setTimeout(async () => {
    await Store.put(editing);
    $('saveState').textContent = 'Guardado ✓';
    quizzes = await Store.all();
  }, 400);
}

$('edTitle').addEventListener('input', () => { editing.title = $('edTitle').value; save(); });
$('edDesc').addEventListener('input', () => { editing.description = $('edDesc').value; save(); });
$('edTime').addEventListener('change', () => { editing.timeLimit = Number($('edTime').value); save(); });

$('qList').addEventListener('input', e => {
  const box = e.target.closest('.qe'); if (!box) return;
  const q = editing.questions[+box.dataset.i];
  if (e.target.classList.contains('qt')) q.text = e.target.value;
  if (e.target.classList.contains('ot')) q.options[+e.target.dataset.j] = e.target.value;
  box.classList.toggle('incomplete', !Store.isComplete(q));
  updateStats(); save();
});
$('qList').addEventListener('change', e => {
  if (!e.target.classList.contains('qtime')) return;
  editing.questions[+e.target.closest('.qe').dataset.i].time = Number(e.target.value);
  save();
});
$('qList').addEventListener('click', e => {
  const btn = e.target.closest('[data-act]'); if (!btn) return;
  const box = btn.closest('.qe'); const i = +box.dataset.i; const qs = editing.questions;
  switch (btn.dataset.act) {
    case 'up': [qs[i - 1], qs[i]] = [qs[i], qs[i - 1]]; break;
    case 'down': [qs[i + 1], qs[i]] = [qs[i], qs[i + 1]]; break;
    case 'dup': qs.splice(i + 1, 0, structuredClone(qs[i])); break;
    case 'del':
      if ((qs[i].text || qs[i].options.some(Boolean)) && !confirm('¿Eliminar esta pregunta?')) return;
      qs.splice(i, 1); if (!qs.length) qs.push(Store.blankQuestion()); break;
    case 'correct': qs[i].correct = +btn.dataset.j; break;
    case 'img': imageTarget = i; $('imgIn').value = ''; $('imgIn').click(); return;
    case 'rmimg': qs[i].image = null; break;
    default: return;
  }
  renderEditor(); save();
});
$('addQ').onclick = () => {
  editing.questions.push(Store.blankQuestion());
  renderEditor(); save();
  const boxes = document.querySelectorAll('.qe');
  boxes[boxes.length - 1].scrollIntoView({ behavior: 'smooth', block: 'center' });
  boxes[boxes.length - 1].querySelector('.qt').focus();
};
$('edImport').onclick = () => { pendingImport = 'editor'; $('fileIn').value = ''; $('fileIn').click(); };
$('edBack').onclick = async () => { clearTimeout(saveT); await Store.put(editing); await loadQuizzes(); show('dash'); };
$('edPlay').onclick = async () => { clearTimeout(saveT); await Store.put(editing); quizzes = await Store.all(); openPlayModal(quizzes.find(q => q.id === editing.id)); };

// Imagen: se reduce a máx. 1024 px para que viaje rápido a los celulares
$('imgIn').addEventListener('change', async () => {
  const file = $('imgIn').files[0]; if (!file || imageTarget === null) return;
  try {
    editing.questions[imageTarget].image = await resizeImage(file, 1024);
    renderEditor(); save();
  } catch { alert('No se pudo cargar la imagen.'); }
});
function resizeImage(file, max) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      res(c.toDataURL('image/jpeg', 0.82));
    };
    img.onerror = rej;
    img.src = URL.createObjectURL(file);
  });
}

// ====================== Iniciar partida ======================
let modalQuiz = null;
function openPlayModal(quiz) {
  modalQuiz = quiz;
  const n = quiz.questions.filter(Store.isComplete).length;
  $('pmTitle').textContent = quiz.title;
  const opts = [`<option value="all">Todas (${n})</option>`];
  for (const k of [5, 10, 15, 20]) if (k < n) opts.push(`<option value="${k}">${k} preguntas</option>`);
  $('pmCount').innerHTML = opts.join('');
  $('pmMusic').checked = !Sound.isMuted();
  const missing = quiz.questions.length - n;
  $('pmErr').textContent = missing ? `Nota: ${missing} pregunta(s) incompleta(s) no se usarán.` : '';
  $('pmErr').style.color = missing ? 'var(--orange-logo)' : '';
  $('playModal').classList.remove('hidden');
  $('pmGo').focus();
}
$('pmCancel').onclick = () => $('playModal').classList.add('hidden');
$('playModal').addEventListener('click', e => { if (e.target.id === 'playModal') $('playModal').classList.add('hidden'); });
$('pmGo').onclick = () => {
  Sound.init();
  Sound.setMuted(!$('pmMusic').checked);
  syncMute();
  let qs = modalQuiz.questions.filter(Store.isComplete).map(q => ({ ...q }));
  if ($('pmShuffle').checked) qs = qs.map(q => [Math.random(), q]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
  const c = $('pmCount').value;
  if (c !== 'all') qs = qs.slice(0, Number(c));
  $('pmGo').disabled = true; $('pmGo').textContent = 'Creando…';
  socket.emit('host:create', { title: modalQuiz.title, questions: qs, timeLimit: modalQuiz.timeLimit }, async res => {
    $('pmGo').disabled = false; $('pmGo').textContent = 'Crear partida ▶';
    if (res.error) { $('pmErr').textContent = res.error; $('pmErr').style.color = 'var(--bad)'; return; }
    $('playModal').classList.add('hidden');
    playing = modalQuiz;
    session = { pin: res.pin, hostKey: res.hostKey, quizId: modalQuiz.id };
    sessionStorage.setItem(SESSION, JSON.stringify(session));
    modalQuiz.plays = (modalQuiz.plays || 0) + 1;
    Store.put(modalQuiz);
    knownPlayers = new Set();
    showLobby(res);
  });
};

// ====================== Sala de espera ======================
function showLobby(res) {
  $('qr').src = res.qr;
  $('joinUrl').textContent = res.joinUrl;
  $('joinHost').textContent = new URL(res.joinUrl).host;
  $('pinBig').textContent = res.pin.replace(/(\d{3})(\d{3})/, '$1 $2');
  $('lbTitle').textContent = res.title;
  $('qCount').textContent = `${res.totalQuestions} preguntas`;
  show('lobby');
  Sound.playMusic('lobby');
}
$('copy').onclick = async () => {
  try { await navigator.clipboard.writeText($('joinUrl').textContent); toast('Liga copiada'); }
  catch { toast('No se pudo copiar; selecciona la liga manualmente'); }
};

socket.on('lobby', ({ players }) => {
  let newOnes = 0;
  $('playerCount').textContent = `${players.length} jugador${players.length === 1 ? '' : 'es'}`;
  $('start').disabled = players.length === 0;
  $('waiting').classList.toggle('hidden', players.length > 0);
  $('players').innerHTML = players.map(p => {
    const isNew = !knownPlayers.has(p.id);
    if (isNew) newOnes++;
    return `<span class="chip ${p.connected ? '' : 'off'} ${isNew ? 'new' : ''}"><span class="av">${esc(p.avatar)}</span>${esc(p.name)}<button data-id="${p.id}" title="Sacar a ${esc(p.name)}">✕</button></span>`;
  }).join('');
  players.forEach(p => knownPlayers.add(p.id));
  if (newOnes && screen === 'lobby') Sound.sfx.join();
});
$('players').addEventListener('click', e => {
  const id = e.target.dataset.id;
  if (id && confirm('¿Sacar a este jugador de la partida?')) socket.emit('host:kick', { hostKey: session.hostKey, playerId: id });
});
const next = () => socket.emit('host:next', { hostKey: session.hostKey });
$('start').onclick = next;

// ====================== Lectura ======================
socket.on('intro', q => {
  Sound.stopMusic(); Sound.sfx.whoosh();
  clearInterval(ringTimer);
  $('inNum').textContent = `Pregunta ${q.index + 1} de ${q.total}`;
  $('inText').textContent = q.text;
  setImg($('inImg'), q.image);
  const total = q.readRemainingMs || 4000, end = Date.now() + total;
  clearInterval(introTimer);
  const tick = () => { const left = Math.max(0, end - Date.now()); $('inBar').style.width = (left / total) * 100 + '%'; if (!left) clearInterval(introTimer); };
  tick(); introTimer = setInterval(tick, 50);
  show('intro');
});
function setImg(el, src) { el.classList.toggle('hidden', !src); if (src) el.src = src; else el.removeAttribute('src'); }

// ====================== Pregunta ======================
socket.on('question', q => {
  clearInterval(introTimer);
  $('qNum').textContent = `Pregunta ${q.index + 1} de ${q.total}`;
  $('qText').textContent = q.text;
  setImg($('qImg'), q.image);
  $('ansCount').textContent = q.answeredCount || 0;
  $('qOpts').innerHTML = q.options.map((o, i) => `<div class="opt opt-${i}"><span class="shape">${SHAPES[i]}</span>${esc(o)}</div>`).join('');
  startRing(q.remainingMs, q.timeLimit * 1000);
  show('question');
  Sound.sfx.open();
  Sound.playMusic('question');
});
socket.on('answerCount', ({ answeredCount }) => { $('ansCount').textContent = answeredCount; Sound.sfx.answer(); });
$('skip').onclick = next;

function startRing(ms, total) {
  clearInterval(ringTimer);
  const end = Date.now() + ms, C = 326.7;
  let lastSec = null;
  const tick = () => {
    const left = Math.max(0, end - Date.now());
    const s = Math.ceil(left / 1000);
    $('ringNum').textContent = s;
    $('ringFg').style.strokeDashoffset = C * (1 - left / total);
    $('ring').classList.toggle('warn', s <= 5);
    if (s !== lastSec && s <= 5 && s > 0) Sound.sfx.tick(s <= 3);
    lastSec = s;
    if (!left) clearInterval(ringTimer);
  };
  tick(); ringTimer = setInterval(tick, 100);
}

// ====================== Resultados ======================
socket.on('results', r => {
  clearInterval(ringTimer);
  Sound.stopMusic(); Sound.sfx.timeUp(); setTimeout(() => Sound.sfx.reveal(), 500);
  lastResults = r;
  $('rNum').textContent = `Pregunta ${r.index + 1} de ${r.total} · ${r.answered} respuesta${r.answered === 1 ? '' : 's'}`;
  $('rText').textContent = r.text;
  const max = Math.max(1, ...r.counts);
  $('bars').innerHTML = r.counts.map((c, i) => `
    <div class="bar ${i === r.correct ? '' : 'dim'}">
      <div class="n">${c}${i === r.correct ? ' ✓' : ''}</div>
      <div class="fill opt-${i}" data-h="${Math.max(4, (c / max) * 82)}">${SHAPES[i]}</div>
    </div>`).join('');
  requestAnimationFrame(() => requestAnimationFrame(() => document.querySelectorAll('#bars .fill').forEach(f => (f.style.height = f.dataset.h + '%'))));
  $('rOpts').innerHTML = r.options.map((o, i) => `<div class="opt opt-${i} ${i === r.correct ? 'is-correct' : 'dim'}"><span class="shape">${SHAPES[i]}</span>${esc(o)}</div>`).join('');
  $('toBoard').textContent = 'Ver marcador ▶';
  show('results');
});

function boardRows(list, limit) {
  return list.slice(0, limit).map((p, i) => {
    let delta = '';
    if (p.prevRank && p.prevRank !== p.rank) delta = p.prevRank > p.rank ? `<span class="delta up">▲ ${p.prevRank - p.rank}</span>` : `<span class="delta down">▼ ${p.rank - p.prevRank}</span>`;
    else delta = '<span class="delta"></span>';
    return `<li class="${p.rank === 1 ? 'top1' : ''}" style="animation-delay:${i * 70}ms">
      <span class="rank">${p.rank}</span><span class="av">${esc(p.avatar)}</span>
      <span>${esc(p.name)}${p.streak >= 2 ? ` <small title="Racha de aciertos">🔥${p.streak}</small>` : ''}</span>
      ${delta}<span>${fmt(p.score)}</span></li>`;
  }).join('');
}

$('toBoard').onclick = () => {
  const r = lastResults;
  $('bNum').textContent = r.isLast ? 'Antes del resultado final…' : `Después de ${r.index + 1} de ${r.total}`;
  $('next').textContent = r.isLast ? 'Ver ganador 🏆' : 'Siguiente pregunta ▶';
  $('boardList').innerHTML = boardRows(r.leaderboard, 8) || '<li><span></span><span></span><span>Sin jugadores</span></li>';
  show('board');
};
$('next').onclick = next;

// ====================== Final ======================
socket.on('finished', ({ leaderboard, title, totalQuestions }) => {
  clearInterval(ringTimer); clearInterval(introTimer);
  Sound.stopMusic();
  finalBoard = { leaderboard, title, totalQuestions };
  const [p1, p2, p3] = leaderboard;
  const step = (p, cls, n) => p ? `
    <div class="step ${cls}"><div class="av">${esc(p.avatar)}</div><div class="name">${esc(p.name)}</div>
      <div class="light-muted" style="margin-bottom:8px;font-weight:700">${fmt(p.score)} pts</div>
      <div class="block">${n}</div></div>` : '';
  $('podium').innerHTML = step(p2, 'p2', 2) + step(p1, 'p1', 1) + step(p3, 'p3', 3);
  $('finalList').innerHTML = boardRows(leaderboard.slice(3).map(p => ({ ...p, prevRank: null })), 20);
  $('fnTitle').textContent = title;
  sessionStorage.removeItem(SESSION);
  show('final');
  // Revelación del podio: 3.º → 2.º → 1.º
  Sound.sfx.drum();
  const reveal = (sel, d) => setTimeout(() => document.querySelector(sel)?.classList.add('show'), d);
  reveal('.podium .p3', 900); reveal('.podium .p2', 1700); reveal('.podium .p1', 2700);
  setTimeout(() => { Sound.sfx.fanfare(); confetti(); }, 2700);
});
$('csvBtn').onclick = () => {
  if (!finalBoard) return;
  const rows = [['Lugar', 'Jugador', 'Puntos', 'Aciertos', 'Preguntas'], ...finalBoard.leaderboard.map(p => [p.rank, p.name, p.score, p.correctCount, finalBoard.totalQuestions])];
  downloadFile(`resultados-${(finalBoard.title || 'trivia').replace(/[^\w\-áéíóúñ ]/gi, '')}.csv`, '﻿' + rows.map(r => r.map(csvCell).join(',')).join('\r\n'), 'text/csv');
};
$('again').onclick = () => { const q = quizzes.find(x => x.id === playing?.id) || playing; if (q) openPlayModal(q); };
$('toDash').onclick = async () => { session = null; await loadQuizzes(); show('dash'); };
$('endBtn').onclick = () => { if (confirm('¿Terminar la partida ahora y mostrar el ganador?')) socket.emit('host:end', { hostKey: session.hostKey }); };

// ====================== Controles ======================
function syncMute() { $('muteBtn').textContent = Sound.isMuted() ? '🔇' : '🔊'; }
$('muteBtn').onclick = () => {
  Sound.setMuted(!Sound.isMuted()); syncMute();
  if (!Sound.isMuted() && screen === 'lobby') Sound.playMusic('lobby');
};
const toggleFs = () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.().catch(() => {});
$('fsBtn').onclick = toggleFs;
syncMute();
show('dash');

document.addEventListener('keydown', e => {
  if (!GAME_SCREENS.includes(screen) || e.target.matches('input, textarea, select') || !$('playModal').classList.contains('hidden')) return;
  if (e.key === 'm' || e.key === 'M') return $('muteBtn').click();
  if (e.key === 'f' || e.key === 'F') return toggleFs();
  if (![' ', 'Enter', 'ArrowRight'].includes(e.key)) return;
  e.preventDefault();
  const primary = { lobby: 'start', intro: null, question: 'skip', results: 'toBoard', board: 'next' }[screen];
  if (screen === 'intro') return next();
  const b = primary && $(primary);
  if (b && !b.disabled) b.click();
});

// ====================== Inicio / reconexión ======================
function tryResume() {
  let saved = null;
  try { saved = JSON.parse(sessionStorage.getItem(SESSION)); } catch {}
  if (!saved) return;
  socket.emit('host:resume', saved, res => {
    if (res.error) { sessionStorage.removeItem(SESSION); return; }
    session = saved;
    playing = quizzes.find(q => q.id === saved.quizId) || null;
    if (res.state === 'lobby') showLobby(res);
  });
}
socket.on('connect', () => {
  if (session) socket.emit('host:resume', session, () => {});
  else tryResume();
});

loadQuizzes();
