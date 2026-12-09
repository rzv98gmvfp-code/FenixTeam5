// Pantalla del anfitrión: panel de trivias, editor y conducción del juego.
const socket = io();
const SESSION = 'trivia-host-session';
const GAME_SCREENS = ['lobby', 'intro', 'question', 'results', 'board', 'final'];

let quizzes = [];
let me = null;            // { user, stats, price, currency }
let limits = {};          // límites del plan del anfitrión
const VIEWS = ['dash', 'templates', 'history', 'profile', 'pro', 'admin', 'editor'];
const onView = {};        // cargadores por sección (account.js, admin.js)
let gameBranding = false;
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
  $('nav').classList.toggle('hidden', inGame);
  $('userChip').classList.toggle('hidden', inGame || !me);
  $('brandFoot').classList.toggle('hidden', !inGame || !gameBranding);
  document.querySelectorAll('#nav button').forEach(b => b.classList.toggle('on', b.dataset.view === (id === 'editor' ? 'dash' : id)));
  scrollTo(0, 0);
  onView[id]?.();
}
$('nav').addEventListener('click', e => { const v = e.target.closest('[data-view]')?.dataset.view; if (v) go(v); });
$('userChip').onclick = () => go('profile');
// Cambia de sección guardando primero lo que esté pendiente en el editor
async function go(view) {
  if (screen === 'editor') await flushSave();
  if (view === 'dash') await loadQuizzes();
  history.replaceState(null, '', view === 'dash' ? '/host' : '/host#' + view);
  show(view);
}

// Avisos de funciones Pro
function showUpgrade(msg) {
  $('upMsg').textContent = msg || 'Pásate a Pro para usar esta función.';
  $('upModal').classList.remove('hidden');
  $('upGo').focus();
}
$('upClose').onclick = () => $('upModal').classList.add('hidden');
$('upGo').onclick = () => { $('upModal').classList.add('hidden'); go('pro'); };
$('upModal').addEventListener('click', e => { if (e.target.id === 'upModal') $('upModal').classList.add('hidden'); });
$('infoClose').onclick = () => $('infoModal').classList.add('hidden');
$('infoModal').addEventListener('click', e => { if (e.target.id === 'infoModal') $('infoModal').classList.add('hidden'); });
function handleErr(err) {
  if (err?.data?.upgrade) showUpgrade(err.message);
  else alert(err?.message || 'Ocurrió un error.');
}
const needPro = (flag, msg) => { if (limits[flag]) return false; showUpgrade(msg); return true; };

async function loadMe() {
  me = await API('/me');
  if (!me.user) { location.href = '/login?next=' + encodeURIComponent(location.pathname + location.hash); throw new Error('login'); }
  limits = me.user.limits;
  $('ucAv').textContent = me.user.avatar;
  $('ucName').textContent = me.user.name.split(' ')[0];
  const st = me.user.plan.status;
  $('ucPlan').textContent = { admin: 'Admin', pro: 'Pro', trial: 'Prueba Pro', free: 'Básico' }[st];
  $('ucPlan').className = 'planbadge ' + st;
  $('adminTab').classList.toggle('hidden', me.user.role !== 'admin');
  $('userChip').classList.toggle('hidden', GAME_SCREENS.includes(screen));
  return me;
}
const daysLeft = d => Math.max(0, Math.ceil((new Date(d) - Date.now()) / 864e5));

// ====================== Panel: Mis trivias ======================
async function loadQuizzes() {
  quizzes = await Store.all();
  renderDash();
  checkLocalQuizzes();
}

// Trivias que quedaron en este navegador (versión anterior, sin cuentas)
let localQuizzes = [];
async function checkLocalQuizzes() {
  if (localStorage.getItem('trivia-migrated')) return;
  localQuizzes = (await LocalDB.all()).filter(q => !(q.questions || []).every(x => !x.text));
  $('migrateBox').classList.toggle('hidden', !localQuizzes.length);
  $('migrateBtn').textContent = `Pasar a mi cuenta ${localQuizzes.length} trivia${localQuizzes.length === 1 ? '' : 's'} guardada${localQuizzes.length === 1 ? '' : 's'} en este navegador`;
}
$('migrateBtn').onclick = async () => {
  let ok = 0;
  for (const q of localQuizzes) {
    try { await Store.create({ title: q.title, description: q.description, timeLimit: q.timeLimit, questions: q.questions }); ok++; }
    catch (err) { handleErr(err); break; }
  }
  if (ok === localQuizzes.length) localStorage.setItem('trivia-migrated', '1');
  toast(`${ok} trivia(s) pasadas a tu cuenta`);
  loadQuizzes();
};

function verifyBanner() {
  const u = me.user;
  if (u.emailVerified || u.role === 'admin') return '';
  return `<div class="banner" style="border-left-color:var(--b)">✉️ <span>Confirma tu correo: te enviamos una liga a <b>${esc(u.email)}</b>. Así podrás recuperar tu contraseña y suscribirte a Pro.</span><div class="spacer"></div><button class="secondary" onclick="resendVerify(this)">Reenviar correo</button></div>`;
}
async function resendVerify(btn) {
  btn.disabled = true;
  try { const r = await API('/me/verify', { method: 'POST' }); toast(r.already ? 'Tu correo ya está confirmado' : 'Te enviamos otro correo. Revisa también spam.', 4000); }
  catch (err) { handleErr(err); btn.disabled = false; }
}
function dashBanner() {
  const u = me.user, st = u.plan.status;
  return verifyBanner() + planBanner(u, st);
}
function planBanner(u, st) {
  if (st === 'trial') return `<div class="banner">🎁 <span>Estás probando <b>Pro</b> gratis: te quedan <b>${daysLeft(u.plan.until)} días</b>.</span><div class="spacer"></div><button class="secondary" onclick="go('pro')">Ver planes</button></div>`;
  if (st === 'free') return `<div class="banner"><span>Plan <b>Básico</b>: ${quizzes.length} de ${limits.maxQuizzes} trivias · hasta ${limits.maxQuestions} preguntas y ${limits.maxPlayers} jugadores por partida.</span><div class="spacer"></div><button onclick="go('pro')">Pásate a Pro · $${me.price} ${me.currency}/mes</button></div>`;
  return '';
}

function renderDash() {
  $('dashBanner').innerHTML = dashBanner();
  const cards = quizzes.map(q => {
    const complete = q.completeCount;
    const missing = q.questionsCount - complete;
    const imgs = q.imagesCount;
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
  const full = quizzes.length >= limits.maxQuizzes;
  $('quizGrid').innerHTML = cards + `<button class="qcard-new" id="newCard">${full ? '🔒 Límite de trivias de tu plan' : '＋ Crear nueva trivia'}</button>
    <button class="qcard-new" id="tplCard" style="font-size:15px">📚 Empezar desde una plantilla</button>`;
}

$('quizGrid').addEventListener('click', async e => {
  if (e.target.closest('#newCard')) return createQuiz();
  if (e.target.closest('#tplCard')) return go('templates');
  const card = e.target.closest('.qcard-dash'); if (!card) return;
  let quiz = quizzes.find(q => q.id === card.dataset.id);
  const act = e.target.closest('[data-act]')?.dataset.act;
  document.querySelectorAll('.menu').forEach(m => m.remove());
  if (act === 'play') openPlayModal(quiz);
  else if (act === 'edit') openEditor(quiz.id);
  else if (act === 'menu') {
    const m = document.createElement('div');
    m.className = 'menu';
    m.innerHTML = `<button data-act="dup">Duplicar</button><button data-act="export">Exportar a Excel (CSV)</button><button data-act="del" class="del">Eliminar</button>`;
    card.appendChild(m);
    e.stopPropagation();
  } else if (act === 'dup') {
    try { await Store.dup(quiz.id); toast('Trivia duplicada'); loadQuizzes(); } catch (err) { handleErr(err); }
  } else if (act === 'export') {
    quiz = await Store.get(quiz.id);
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
  try {
    if (data?.questions?.length > limits.maxQuestions) {
      toast(`Tu plan permite ${limits.maxQuestions} preguntas por trivia; se importaron las primeras ${limits.maxQuestions}.`, 4500);
      data.questions = data.questions.slice(0, limits.maxQuestions);
    }
    const q = await Store.create(data);
    await loadQuizzes();
    openEditor(q.id);
  } catch (err) { handleErr(err); }
}
$('newBtn').onclick = () => createQuiz();
$('tplBtn').onclick = () => downloadFile('plantilla-trivia.csv', Importer.templateCSV(), 'text/csv');
$('importBtn').onclick = () => {
  if (needPro('importExcel', 'Importar preguntas desde Excel o CSV es parte del plan Pro.')) return; pendingImport = 'new'; $('fileIn').value = ''; $('fileIn').click(); };
$('restoreBtn').onclick = () => { pendingImport = 'new'; $('fileIn').accept = '.json'; $('fileIn').value = ''; $('fileIn').click(); $('fileIn').accept = '.xlsx,.csv,.txt,.json'; };
$('backupBtn').onclick = async () => {
  const all = await Promise.all((await Store.all()).map(q => Store.get(q.id)));
  downloadFile(`respaldo-trivias-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify({ app: 'trivia-en-vivo', version: 1, quizzes: all }), 'application/json');
};

$('fileIn').addEventListener('change', async () => {
  const file = $('fileIn').files[0]; if (!file) return;
  try {
    const res = await Importer.fromFile(file);
    if (res.kind === 'quizzes') {
      let ok = 0;
      for (const q of res.quizzes) {
        try { await Store.create({ title: q.title, description: q.description, timeLimit: q.timeLimit, questions: (q.questions || []).slice(0, limits.maxQuestions) }); ok++; }
        catch (err) { handleErr(err); break; }
      }
      toast(`${ok} trivia(s) restaurada(s)`);
      await loadQuizzes();
      return;
    }
    if (!res.questions.length) throw new Error('No encontré preguntas. Revisa que el archivo tenga el formato de la plantilla.');
    const incomplete = res.questions.filter(q => !Store.isComplete(q)).length;
    if (pendingImport === 'editor' && editing) {
      // Si la única pregunta está vacía, se reemplaza
      if (editing.questions.length === 1 && !editing.questions[0].text.trim()) editing.questions = [];
      editing.questions.push(...res.questions);
      if (editing.questions.length > limits.maxQuestions) {
        editing.questions = editing.questions.slice(0, limits.maxQuestions);
        toast(`Tu plan permite ${limits.maxQuestions} preguntas por trivia.`, 4000);
      }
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
async function openEditor(id) {
  try { editing = await Store.get(id); } catch (err) { return handleErr(err); }
  if (!editing.questions.length) editing.questions.push(Store.blankQuestion());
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
          : `<button class="secondary" data-act="img" style="padding:8px 14px;font-size:14px">🖼 Agregar imagen${limits.images ? '' : '<span class="lock">PRO</span>'}</button>`}
        ${limits.customTime ? `<label class="small" style="margin:0;font-weight:600;color:var(--muted)">Tiempo:</label>
        <select class="qtime">${TIME_OPTS.map(t => `<option value="${t}" ${Number(q.time || 0) === t ? 'selected' : ''}>${t ? t + ' s' : 'Predeterminado'}</option>`).join('')}</select>` : ''}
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

let saveT = null, saving = null, dirty = false;
function save() {
  dirty = true;
  $('saveState').textContent = 'Guardando…';
  $('saveState').style.color = '';
  clearTimeout(saveT);
  saveT = setTimeout(doSave, 700);
}
async function doSave() {
  clearTimeout(saveT);
  if (!editing || !dirty) return saving;
  dirty = false;
  const snapshot = structuredClone(editing);
  saving = Store.put(snapshot).then(() => {
    $('saveState').textContent = 'Guardado ✓';
  }).catch(err => {
    dirty = true;
    $('saveState').textContent = '⚠ ' + err.message;
    $('saveState').style.color = 'var(--bad)';
    if (err.data?.upgrade) showUpgrade(err.message);
    throw err;
  });
  return saving;
}
async function flushSave() { try { await doSave(); await saving; return true; } catch { return false; } }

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
    case 'dup':
      if (qs.length >= limits.maxQuestions) return showUpgrade(`Tu plan permite hasta ${limits.maxQuestions} preguntas por trivia.`);
      qs.splice(i + 1, 0, structuredClone(qs[i])); break;
    case 'del':
      if ((qs[i].text || qs[i].options.some(Boolean)) && !confirm('¿Eliminar esta pregunta?')) return;
      qs.splice(i, 1); if (!qs.length) qs.push(Store.blankQuestion()); break;
    case 'correct': qs[i].correct = +btn.dataset.j; break;
    case 'img': if (needPro('images', 'Agregar imágenes a las preguntas es parte del plan Pro.')) return; imageTarget = i; $('imgIn').value = ''; $('imgIn').click(); return;
    case 'rmimg': qs[i].image = null; break;
    default: return;
  }
  renderEditor(); save();
});
$('addQ').onclick = () => {
  if (editing.questions.length >= limits.maxQuestions) return showUpgrade(`Tu plan permite hasta ${limits.maxQuestions} preguntas por trivia. Con Pro puedes tener hasta 100.`);
  editing.questions.push(Store.blankQuestion());
  renderEditor(); save();
  const boxes = document.querySelectorAll('.qe');
  boxes[boxes.length - 1].scrollIntoView({ behavior: 'smooth', block: 'center' });
  boxes[boxes.length - 1].querySelector('.qt').focus();
};
$('edImport').onclick = () => {
  if (needPro('importExcel', 'Importar preguntas desde Excel o CSV es parte del plan Pro.')) return; pendingImport = 'editor'; $('fileIn').value = ''; $('fileIn').click(); };
$('edBack').onclick = async () => { if (!(await flushSave()) && !confirm('Hay cambios sin guardar. ¿Salir de todos modos?')) return; editing = null; go('dash'); };
$('edPlay').onclick = async () => { if (!(await flushSave())) return; openPlayModal(editing); };
window.addEventListener('beforeunload', e => { if (dirty) { doSave(); e.preventDefault(); } });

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
async function openPlayModal(quiz) {
  if (!quiz.questions) { try { quiz = await Store.get(quiz.id); } catch (err) { return handleErr(err); } }
  modalQuiz = quiz;
  const n = Math.min(limits.maxQuestions, quiz.questions.filter(Store.isComplete).length);
  $('pmTitle').textContent = quiz.title;
  const opts = [`<option value="all">Todas (${n})</option>`];
  for (const k of [5, 10, 15, 20]) if (k < n) opts.push(`<option value="${k}">${k} preguntas</option>`);
  $('pmCount').innerHTML = opts.join('');
  $('pmMusic').checked = !Sound.isMuted();
  const missing = quiz.questions.length - quiz.questions.filter(Store.isComplete).length;
  $('pmErr').textContent = (missing ? `Nota: ${missing} pregunta(s) incompleta(s) no se usarán. ` : '') + (limits.key === 'free' ? `Plan Básico: hasta ${limits.maxPlayers} jugadores.` : '');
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
  const c = $('pmCount').value;
  $('pmGo').disabled = true; $('pmGo').textContent = 'Creando…';
  socket.emit('host:create', { quizId: modalQuiz.id, count: c === 'all' ? 0 : Number(c), shuffle: $('pmShuffle').checked }, async res => {
    $('pmGo').disabled = false; $('pmGo').textContent = 'Crear partida ▶';
    if (res.login) { location.href = '/login?next=/host'; return; }
    if (res.error) { $('pmErr').textContent = res.error; $('pmErr').style.color = 'var(--bad)'; return; }
    $('playModal').classList.add('hidden');
    playing = modalQuiz;
    session = { pin: res.pin, hostKey: res.hostKey, quizId: modalQuiz.id };
    sessionStorage.setItem(SESSION, JSON.stringify(session));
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
  $('maxCount').textContent = `Máx. ${res.maxPlayers} jugadores`;
  gameBranding = !!res.branding;
  show('lobby');
  Sound.playMusic('lobby');
}
$('copy').onclick = async () => {
  try { await navigator.clipboard.writeText($('joinUrl').textContent); toast('Liga copiada'); }
  catch { toast('No se pudo copiar; selecciona la liga manualmente'); }
};

socket.on('lobby', ({ players, maxPlayers }) => {
  if (maxPlayers) $('maxCount').textContent = players.length >= maxPlayers ? `Sala llena (${maxPlayers})` : `Máx. ${maxPlayers} jugadores`;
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
  if (needPro('exportResults', 'Descargar los resultados en Excel es parte del plan Pro. Con el plan Básico los puedes consultar en tu Historial.')) return;
  const rows = [['Lugar', 'Jugador', 'Puntos', 'Aciertos', 'Preguntas'], ...finalBoard.leaderboard.map(p => [p.rank, p.name, p.score, p.correctCount, finalBoard.totalQuestions])];
  downloadFile(`resultados-${(finalBoard.title || 'trivia').replace(/[^\w\-áéíóúñ ]/gi, '')}.csv`, '﻿' + rows.map(r => r.map(csvCell).join(',')).join('\r\n'), 'text/csv');
};
$('again').onclick = () => { if (playing) openPlayModal(playing); };
$('toDash').onclick = async () => { session = null; gameBranding = false; await loadQuizzes(); show('dash'); };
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
    playing = { id: saved.quizId };
    if (res.state === 'lobby') showLobby(res);
    else gameBranding = !!res.branding;
  });
}
let booted = false;
socket.on('connect', () => {
  if (session) socket.emit('host:resume', session, () => {});
  else if (booted) tryResume();
});

async function boot() {
  show('dash');
  try { await loadMe(); } catch { return; }
  await loadQuizzes();
  const view = location.hash.slice(1);
  if (VIEWS.includes(view) && view !== 'editor' && (view !== 'admin' || me.user.role === 'admin')) show(view);
  booted = true;
  window.afterBoot?.();
  if (socket.connected) tryResume();
}
document.addEventListener('DOMContentLoaded', boot);
