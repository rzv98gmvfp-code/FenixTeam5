// Incognito · Dojo Evolve
// El anfitrión crea una partida, los jugadores se unen con un código QR o una
// liga, contestan preguntas de 4 opciones y se lleva un marcador acumulado.
// También hay actividades sin puntaje: nube de palabras, votación, ranking,
// reparto de 100 puntos, respuestas abiertas y preguntas anónimas (Q&A).
const path = require('path');
const fs = require('fs');
const http = require('http');
const crypto = require('crypto');
const express = require('express');
const { Server } = require('socket.io');
const QRCode = require('qrcode');
const db = require('./lib/db');
const auth = require('./lib/auth');
const { planOf } = require('./lib/plans');
const dlocal = require('./lib/dlocal');
const TEMPLATES = require('./lib/templates');
const api = require('./lib/api');
const ACT = require('./lib/activities');

const PORT = process.env.PORT || 4000;
const PUBLIC_URL = process.env.PUBLIC_URL || ''; // p. ej. https://trivia.dojoevolve.com
const ADMIN_EMAILS = (process.env.ADMIN_EMAILS || '').toLowerCase().split(',').map(s => s.trim()).filter(Boolean);

const app = express();
app.set('trust proxy', true);
const server = http.createServer(app);
const io = new Server(server, { maxHttpBufferSize: 5 * 1024 * 1024 });

const PUB = path.join(__dirname, 'public');
// Dominio oficial: el dominio temporal de Hostinger redirige a PUBLIC_URL
const CANONICAL = (() => { try { return PUBLIC_URL ? new URL(PUBLIC_URL).host : ''; } catch { return ''; } })();
app.use((req, res, next) => {
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  if (CANONICAL && host && host !== CANONICAL && host.endsWith('.hostingersite.com') && req.method === 'GET' && !req.path.startsWith('/api/') && !req.path.startsWith('/socket.io')) {
    return res.redirect(301, PUBLIC_URL.replace(/\/$/, '') + req.originalUrl);
  }
  next();
});

// dojoevolve.com puede leer las métricas (con la sesión del administrador) y el precio público de los planes
const CORS_ORIGINS = (process.env.CORS_ORIGINS || 'https://dojoevolve.com,https://www.dojoevolve.com').split(',').map(s => s.trim()).filter(Boolean);
app.use(['/api/me', '/api/admin/stats', '/api/public/plans'], (req, res, next) => {
  const origin = req.headers.origin;
  if (origin && CORS_ORIGINS.includes(origin)) {
    res.set({ 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Credentials': 'true', 'Access-Control-Allow-Methods': 'GET', Vary: 'Origin' });
    if (req.method === 'OPTIONS') return res.status(204).end();
  }
  if (req.method !== 'GET' && req.method !== 'OPTIONS' && origin && CORS_ORIGINS.includes(origin)) return res.status(405).end();
  next();
});

// Notificaciones de dLocal Go: cuerpo crudo para validar la firma
app.post('/api/billing/dlocal/notify', express.raw({ type: '*/*', limit: '256kb' }), api.dlocalNotify);
app.use('/api', api.router);
// Versión de los archivos (cambia en cada despliegue): las páginas piden /js y /style.css con ?v=
// para que ningún caché (navegador o CDN) mezcle archivos de una versión anterior.
const ASSET_VERSION = (() => {
  const h = crypto.createHash('sha1');
  const walk = dir => {
    for (const f of fs.readdirSync(dir, { withFileTypes: true }).sort((x, y) => x.name.localeCompare(y.name))) {
      const full = path.join(dir, f.name);
      if (f.isDirectory()) walk(full); else if (/\.(js|css)$/.test(f.name)) h.update(f.name).update(fs.readFileSync(full));
    }
  };
  walk(PUB);
  return h.digest('hex').slice(0, 10);
})();
const pageCache = new Map();
function sendPage(file) {
  return (req, res) => {
    let html = pageCache.get(file);
    if (!html) {
      html = fs.readFileSync(path.join(PUB, file), 'utf8')
        .replace(/(src|href)="(\/js\/[\w.-]+\.js|\/style\.css)"/g, `$1="$2?v=${ASSET_VERSION}"`);
      pageCache.set(file, html);
    }
    res.set('Cache-Control', 'no-cache').type('html').send(html);
  };
}
app.get('/', sendPage('index.html'));
app.get('/login', sendPage('login.html'));
app.get('/host', sendPage('host.html'));
app.get('/play', sendPage('play.html'));
app.get('/play/:pin', sendPage('play.html'));
app.get('/moderar', sendPage('moderar.html'));
app.use(express.static(PUB, { maxAge: '1h', index: false }));

/** @type {Map<string, any>} */
const games = new Map();

const MAX_POINTS = 1000;
const MIN_POINTS = 500;      // correcta en el último segundo
const READ_MS = 4000;        // tiempo para leer la pregunta antes de ver las opciones
const AVATARS = ['🦊', '🐼', '🐯', '🦁', '🐸', '🐵', '🦄', '🐙', '🐳', '🦉', '🐧', '🐨', '🐶', '🐱', '🐰', '🐻', '🦖', '🐝', '🦋', '🐢', '🚀', '⚡', '🔥', '🌟'];

function newPin() {
  let pin;
  do { pin = String(Math.floor(100000 + Math.random() * 900000)); } while (games.has(pin));
  return pin;
}

// Convierte una imagen data:URL en un buffer que se sirve por HTTP.
function parseImage(dataUrl) {
  if (typeof dataUrl !== 'string') return null;
  const m = dataUrl.match(/^data:(image\/(?:png|jpeg|jpg|gif|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!m) return null;
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > 3 * 1024 * 1024) return null;
  return { type: m[1], buf };
}

function sanitizeQuestions(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .map(q => ACT.isActivity(q) ? ACT.sanitizeActivity(q) : ({
      text: String(q?.text || '').trim().slice(0, 300),
      options: Array.isArray(q?.options) ? q.options.slice(0, 4).map(o => String(o || '').trim().slice(0, 120)) : [],
      correct: Number(q?.correct),
      time: Number(q?.time) || 0,
      image: parseImage(q?.image),
      imageUrl: typeof q?.image === 'string' && /^https:\/\/\S+$/i.test(q.image) ? q.image.slice(0, 1000) : null,
    }))
    .filter(q => q && (ACT.isActivity(q) || (q.text && q.options.length === 4 && q.options.every(Boolean) && q.correct >= 0 && q.correct <= 3)))
    .slice(0, 100);
}

function joinUrlFor(socket, pin) {
  let base = PUBLIC_URL;
  if (!base) {
    const h = socket.handshake.headers;
    const proto = (h['x-forwarded-proto'] || 'http').split(',')[0];
    base = `${proto}://${h['x-forwarded-host'] || h.host}`;
  }
  return `${base.replace(/\/$/, '')}/play/${pin}`;
}

function leaderboard(game) {
  return [...game.players.values()]
    .map(p => ({ id: p.id, name: p.name, avatar: p.avatar, score: p.score, streak: p.streak, correctCount: p.correctCount, connected: p.connected, prevRank: p.prevRank }))
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
    .map((p, i) => ({ ...p, rank: i + 1 }));
}

function lobbyState(game) {
  return { maxPlayers: game.maxPlayers, players: [...game.players.values()].map(p => ({ id: p.id, name: p.name, avatar: p.avatar, connected: p.connected })) };
}

function qTime(game, q) { return Math.min(120, Math.max(5, q.time || game.timeLimit)); }
function imageFor(game, i) {
  const q = game.questions[i];
  if (ACT.isActivity(q)) return null;
  if (q.image) return `/media/${game.pin}/${i}?v=${game.mediaKey}`;
  return q.imageUrl || null;
}

function publicQuestion(game) {
  const q = game.questions[game.current];
  const t = qTime(game, q);
  return {
    index: game.current,
    total: game.questions.length,
    text: q.text,
    image: imageFor(game, game.current),
    options: game.state === 'question' ? q.options : null,
    timeLimit: t,
    remainingMs: game.state === 'question' ? Math.max(0, game.questionEndsAt - Date.now()) : t * 1000,
    readRemainingMs: game.state === 'intro' ? Math.max(0, game.openAt - Date.now()) : 0,
  };
}

function emitLobby(game) {
  io.to(`host:${game.pin}`).emit('lobby', lobbyState(game));
}

function startQuestion(game) {
  clearTimeout(game.timer);
  if (ACT.isActivity(game.questions[game.current])) return startActivity(game);
  game.state = 'intro';
  game.answers = new Map();
  game.openAt = Date.now() + READ_MS;
  const intro = publicQuestion(game);
  io.to(`host:${game.pin}`).emit('intro', intro);
  io.to(`players:${game.pin}`).emit('intro', intro);
  game.timer = setTimeout(() => openQuestion(game), READ_MS);
}

function openQuestion(game) {
  if (game.state !== 'intro') return;
  const q = game.questions[game.current];
  const t = qTime(game, q);
  game.state = 'question';
  game.questionStartedAt = Date.now();
  game.questionEndsAt = game.questionStartedAt + t * 1000;
  const payload = publicQuestion(game);
  io.to(`host:${game.pin}`).emit('question', { ...payload, answeredCount: 0, playerCount: game.players.size });
  io.to(`players:${game.pin}`).emit('question', payload);
  clearTimeout(game.timer);
  game.timer = setTimeout(() => endQuestion(game), t * 1000 + 300);
}

function resultsPayload(game) {
  const q = game.questions[game.current];
  const counts = [0, 0, 0, 0];
  for (const a of game.answers.values()) counts[a.choice]++;
  return {
    index: game.current,
    total: game.questions.length,
    text: q.text,
    image: imageFor(game, game.current),
    options: q.options,
    correct: q.correct,
    counts,
    answered: game.answers.size,
    leaderboard: leaderboard(game),
    isLast: game.current >= game.questions.length - 1,
  };
}

function playerResult(game, p, board) {
  const q = game.questions[game.current];
  const idx = board.findIndex(b => b.id === p.id);
  const r = board[idx];
  const ahead = idx > 0 ? board[idx - 1] : null;
  return {
    ...p.last,
    correctIndex: q.correct,
    correctText: q.options[q.correct],
    score: p.score,
    rank: r.rank,
    prevRank: p.prevRank,
    totalPlayers: board.length,
    streak: p.streak,
    gap: ahead ? ahead.score - p.score : 0,
    aheadName: ahead ? ahead.name : null,
    isLast: game.current >= game.questions.length - 1,
  };
}

function endQuestion(game) {
  if (game.state !== 'question') return;
  clearTimeout(game.timer);
  game.state = 'results';
  const q = game.questions[game.current];
  const t = qTime(game, q);

  // Guarda posición anterior para mostrar si subió o bajó.
  const before = leaderboard(game);
  for (const b of before) game.players.get(b.id).prevRank = b.rank;

  for (const p of game.players.values()) {
    const a = game.answers.get(p.id);
    let points = 0;
    let correct = false;
    if (a && a.choice === q.correct) {
      correct = true;
      const frac = Math.min(1, a.elapsed / (t * 1000));
      points = Math.round(MAX_POINTS - (MAX_POINTS - MIN_POINTS) * frac);
      p.streak += 1;
      p.correctCount += 1;
      if (p.streak >= 2) points += Math.min(p.streak - 1, 5) * 50; // bono por racha
    } else {
      p.streak = 0;
    }
    p.score += points;
    p.last = { answered: !!a, correct, points, choice: a ? a.choice : null };
  }

  const payload = resultsPayload(game);
  game.stats[game.current] = {
    text: q.text, options: q.options, correct: q.correct, counts: payload.counts,
    answered: game.answers.size, players: game.players.size,
    correctPct: game.players.size ? Math.round(100 * payload.counts[q.correct] / game.players.size) : 0,
  };
  io.to(`host:${game.pin}`).emit('results', payload);
  for (const p of game.players.values()) {
    io.to(`player:${p.id}`).emit('answerResult', playerResult(game, p, payload.leaderboard));
  }
}

// ---------- Actividades sin puntaje ----------
const quizCount = game => game.questions.filter(q => !ACT.isActivity(q)).length;
const connectedCount = game => [...game.players.values()].filter(p => p.connected).length;
const actPublic = game => ({ index: game.current, total: game.questions.length, ...ACT.publicView(game.questions[game.current], game.act, game.players.size) });
const actModerator = game => ({ index: game.current, total: game.questions.length, title: game.title, ...ACT.moderatorView(game.questions[game.current], game.act, game.players.size) });
const actPlayer = (game, pid) => ({ index: game.current, total: game.questions.length, ...ACT.playerView(game.questions[game.current], game.act, pid) });

function startActivity(game) {
  game.state = 'activity';
  game.act = ACT.newState(game.questions[game.current]);
  io.to(`host:${game.pin}`).emit('activity', actPublic(game));
  io.to(`mod:${game.pin}`).emit('modState', actModerator(game));
  for (const p of game.players.values()) io.to(`player:${p.id}`).emit('activity', actPlayer(game, p.id));
}

// Actualiza proyección y moderación (agrupa ráfagas de respuestas)
function pushActivity(game) {
  if (game.actPush) return;
  game.actPush = setTimeout(() => {
    game.actPush = null;
    if (game.state !== 'activity') return;
    io.to(`host:${game.pin}`).emit('activityUpdate', actPublic(game));
    io.to(`mod:${game.pin}`).emit('modState', actModerator(game));
  }, 150);
}

function closeActivity(game) {
  if (game.state !== 'activity' || !game.act || !game.act.open) return;
  const q = game.questions[game.current];
  game.act.open = false;
  game.stats[game.current] = ACT.summary(q, game.act, game.players.size);
  io.to(`players:${game.pin}`).emit('activityClosed', { index: game.current, isLast: game.current >= game.questions.length - 1 });
  io.to(`mod:${game.pin}`).emit('modState', actModerator(game));
}

function finishedForPlayer(game, p, board) {
  const r = board.find(b => b.id === p.id);
  return { rank: r.rank, score: p.score, totalPlayers: board.length, podium: board.slice(0, 3), correctCount: p.correctCount, totalQuestions: quizCount(game), hasQuiz: quizCount(game) > 0 };
}

function finishGame(game) {
  closeActivity(game);
  game.state = 'finished';
  clearTimeout(game.timer);
  const board = leaderboard(game);
  io.to(`host:${game.pin}`).emit('finished', { leaderboard: board, title: game.title, totalQuestions: quizCount(game), hasQuiz: quizCount(game) > 0 });
  io.to(`mod:${game.pin}`).emit('modFinished');
  for (const p of game.players.values()) io.to(`player:${p.id}`).emit('finished', finishedForPlayer(game, p, board));
  saveGame(game, board).catch(e => console.error('[games] no se pudo guardar', e.message));
}

// Guarda la partida en el historial del anfitrión
async function saveGame(game, board) {
  if (game.saved || game.current < 0) return;
  game.saved = true;
  const results = {
    leaderboard: board.map(b => ({ rank: b.rank, name: b.name, avatar: b.avatar, score: b.score, correctCount: b.correctCount })),
    questions: game.stats,
    playedQuestions: game.stats.length,
    quizQuestions: game.stats.filter(s => s && !s.type).length,
  };
  await db.q(`INSERT INTO games (user_id, quiz_id, title, pin, players_count, questions_count, winner_name, results, started_at, finished_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())`,
    [game.userId, game.quizId, game.title, game.pin, game.players.size, game.stats.length, board[0]?.name || null, JSON.stringify(results), new Date(game.createdAt)]);
  await db.q('UPDATE quizzes SET plays = plays + 1 WHERE id = ?', [game.quizId]);
  await db.log(game.userId, 'game_played', `${game.title} · ${game.players.size} jugadores`);
}

// Imágenes de las preguntas (solo mientras exista la partida)
app.get('/media/:pin/:i', (req, res) => {
  const game = games.get(req.params.pin);
  const q = game?.questions[Number(req.params.i)];
  if (!q?.image) return res.status(404).end();
  res.set('Content-Type', q.image.type).set('Cache-Control', 'public, max-age=86400').send(q.image.buf);
});

io.on('connection', socket => {
  // ---------- ANFITRIÓN ----------
  // El anfitrión necesita sesión; la trivia se lee de la base de datos
  socket.on('host:create', async ({ quizId, count, shuffle } = {}, cb) => {
    try {
      const user = await auth.userFromCookieHeader(socket.handshake.headers.cookie);
      if (!user) return cb?.({ error: 'Inicia sesión para lanzar una trivia.', login: true });
      const row = await db.one('SELECT * FROM quizzes WHERE id = ? AND user_id = ?', [String(quizId || ''), user.id]);
      if (!row) return cb?.({ error: 'No encontramos esa trivia.' });
      const plan = planOf(user);
      let raw = JSON.parse(row.questions || '[]');
      if (!plan.images) raw = raw.map(x => ({ ...x, image: null }));
      if (!plan.customTime) raw = raw.map(x => ({ ...x, time: 0 }));
      let qs = sanitizeQuestions(raw);
      if (qs.length < 1) return cb?.({ error: 'Agrega al menos una pregunta completa (texto, 4 opciones y respuesta correcta).' });
      if (shuffle) qs = qs.map(v => [Math.random(), v]).sort((a, b) => a[0] - b[0]).map(v => v[1]);
      const n = Math.max(1, Math.min(parseInt(count, 10) || qs.length, qs.length, plan.maxQuestions));
      qs = qs.slice(0, n);
      const pin = newPin();
      const hostKey = crypto.randomUUID();
      const game = {
        pin, hostKey, userId: user.id, quizId: row.id,
        title: String(row.title || 'Trivia').trim().slice(0, 80) || 'Trivia',
        questions: qs,
        timeLimit: Math.min(120, Math.max(5, Number(row.time_limit) || 20)),
        maxPlayers: plan.maxPlayers, branding: plan.branding, planName: plan.name,
        players: new Map(), state: 'lobby', current: -1, answers: new Map(), timer: null, stats: [],
        mediaKey: crypto.randomBytes(4).toString('hex'),
        createdAt: Date.now(),
      };
      games.set(pin, game);
      socket.join(`host:${pin}`);
      socket.data.hostPin = pin;
      const joinUrl = joinUrlFor(socket, pin);
      const qr = await QRCode.toDataURL(joinUrl, { width: 520, margin: 1, color: { dark: '#0B1628', light: '#FFFFFF' } });
      cb?.({ pin, hostKey, joinUrl, qr, title: game.title, totalQuestions: qs.length, activities: qs.filter(ACT.isActivity).length, maxPlayers: game.maxPlayers, branding: game.branding });
      emitLobby(game);
    } catch (e) {
      console.error('[host:create]', e);
      cb?.({ error: 'No se pudo crear la partida. Intenta de nuevo.' });
    }
  });

  // Reconexión del anfitrión (p. ej. si recarga la página)
  socket.on('host:resume', async ({ pin, hostKey } = {}, cb) => {
    const game = games.get(String(pin));
    if (!game || game.hostKey !== hostKey) return cb?.({ error: 'Partida no encontrada' });
    socket.join(`host:${pin}`);
    socket.data.hostPin = pin;
    const joinUrl = joinUrlFor(socket, pin);
    const qr = await QRCode.toDataURL(joinUrl, { width: 520, margin: 1, color: { dark: '#0B1628', light: '#FFFFFF' } });
    cb?.({ pin, joinUrl, qr, title: game.title, state: game.state, totalQuestions: game.questions.length, activities: game.questions.filter(ACT.isActivity).length, maxPlayers: game.maxPlayers, branding: game.branding });
    emitLobby(game);
    if (game.state === 'intro') socket.emit('intro', publicQuestion(game));
    else if (game.state === 'question') socket.emit('question', { ...publicQuestion(game), answeredCount: game.answers.size, playerCount: game.players.size });
    else if (game.state === 'results') socket.emit('results', resultsPayload(game));
    else if (game.state === 'activity') socket.emit('activity', actPublic(game));
    else if (game.state === 'finished') socket.emit('finished', { leaderboard: leaderboard(game), title: game.title, totalQuestions: quizCount(game), hasQuiz: quizCount(game) > 0 });
  });

  function hostGame(hostKey) {
    const game = games.get(socket.data.hostPin);
    if (!game || game.hostKey !== hostKey) return null;
    return game;
  }

  socket.on('host:next', ({ hostKey } = {}) => {
    const game = hostGame(hostKey);
    if (!game) return;
    if (game.state === 'intro') return openQuestion(game);   // saltar lectura
    if (game.state === 'question') return endQuestion(game); // cerrar pregunta
    if (game.state === 'finished') return;
    if (game.state === 'activity') closeActivity(game);      // la actividad pasa al historial
    if (game.current >= game.questions.length - 1) return finishGame(game);
    game.current += 1;
    startQuestion(game);
  });

  socket.on('host:end', ({ hostKey } = {}) => {
    const game = hostGame(hostKey);
    if (game && game.state !== 'finished') finishGame(game);
  });

  // ---------- MODERACIÓN (ventana aparte del facilitador; no se proyecta) ----------
  socket.on('mod:join', ({ pin, hostKey } = {}, cb) => {
    const game = games.get(String(pin || ''));
    if (!game || game.hostKey !== hostKey) return cb?.({ error: 'No encontramos la partida. Abre la moderación desde la pantalla del anfitrión.' });
    socket.join(`mod:${game.pin}`);
    socket.data.modPin = game.pin;
    cb?.({ ok: true, title: game.title, state: game.state });
    if (game.state === 'activity') socket.emit('modState', actModerator(game));
    else socket.emit('modIdle', { state: game.state, index: game.current, total: game.questions.length });
  });

  socket.on('mod:action', ({ hostKey, ...action } = {}, cb) => {
    const game = games.get(socket.data.modPin) || games.get(socket.data.hostPin);
    if (!game || game.hostKey !== hostKey || game.state !== 'activity') return cb?.({ error: 'No hay una actividad abierta.' });
    const changed = ACT.moderate(game.questions[game.current], game.act, action);
    cb?.({ ok: changed });
    if (changed) {
      io.to(`host:${game.pin}`).emit('activityUpdate', actPublic(game));
      io.to(`mod:${game.pin}`).emit('modState', actModerator(game));
    }
  });

  socket.on('host:kick', ({ hostKey, playerId } = {}) => {
    const game = hostGame(hostKey);
    if (!game || game.state !== 'lobby') return;
    game.players.delete(playerId);
    io.to(`player:${playerId}`).emit('kicked');
    emitLobby(game);
  });

  // ---------- JUGADOR ----------
  socket.on('player:check', ({ pin } = {}, cb) => {
    const game = games.get(String(pin || '').trim());
    if (!game) return cb?.({ error: 'No existe una partida con ese código.' });
    cb?.({ ok: true, title: game.title, state: game.state, canJoin: game.state === 'lobby' || game.state === 'activity', avatars: AVATARS, branding: game.branding });
  });

  socket.on('player:join', ({ pin, name, avatar, playerId } = {}, cb) => {
    pin = String(pin || '').trim();
    const game = games.get(pin);
    if (!game) return cb?.({ error: 'No existe una partida con ese código.' });

    const attach = p => {
      socket.join(`players:${pin}`);
      socket.join(`player:${p.id}`);
      socket.data.pin = pin;
      socket.data.playerId = p.id;
    };

    // Reconexión
    if (playerId && game.players.has(playerId)) {
      const p = game.players.get(playerId);
      p.connected = true;
      attach(p);
      emitLobby(game);
      cb?.({ ok: true, playerId: p.id, name: p.name, avatar: p.avatar, title: game.title, state: game.state, score: p.score, branding: game.branding });
      if (game.state === 'intro') socket.emit('intro', publicQuestion(game));
      else if (game.state === 'question') socket.emit('question', { ...publicQuestion(game), alreadyAnswered: game.answers.has(p.id) });
      else if (game.state === 'results' && p.last) socket.emit('answerResult', playerResult(game, p, leaderboard(game)));
      else if (game.state === 'activity') socket.emit('activity', actPlayer(game, p.id));
      else if (game.state === 'finished') socket.emit('finished', finishedForPlayer(game, p, leaderboard(game)));
      return;
    }

    // En actividades (sin puntaje) todavía se puede entrar
    if (game.state !== 'lobby' && game.state !== 'activity') return cb?.({ error: 'La partida ya comenzó.' });
    name = String(name || '').trim().replace(/\s+/g, ' ').slice(0, 20);
    if (!name) return cb?.({ error: 'Escribe tu nombre.' });
    const taken = [...game.players.values()].some(p => p.name.toLowerCase() === name.toLowerCase());
    if (taken) return cb?.({ error: 'Ese nombre ya está en uso, elige otro.' });
    if (game.players.size >= game.maxPlayers) return cb?.({ error: `La partida está llena (máximo ${game.maxPlayers} jugadores).` });
    if (!AVATARS.includes(avatar)) avatar = AVATARS[Math.floor(Math.random() * AVATARS.length)];

    const p = { id: crypto.randomUUID(), name, avatar, score: 0, streak: 0, correctCount: 0, prevRank: null, connected: true, last: null };
    game.players.set(p.id, p);
    attach(p);
    cb?.({ ok: true, playerId: p.id, name: p.name, avatar: p.avatar, title: game.title, state: game.state, score: 0, branding: game.branding });
    emitLobby(game);
    if (game.state === 'activity') { socket.emit('activity', actPlayer(game, p.id)); pushActivity(game); }
    if (game.players.size >= game.maxPlayers) io.to(`host:${game.pin}`).emit('lobbyFull', { maxPlayers: game.maxPlayers });
  });

  socket.on('player:answer', ({ choice } = {}, cb) => {
    const game = games.get(socket.data.pin);
    const pid = socket.data.playerId;
    if (!game || !pid || game.state !== 'question') return cb?.({ error: 'Fuera de tiempo' });
    choice = Number(choice);
    if (!(choice >= 0 && choice <= 3)) return cb?.({ error: 'Opción inválida' });
    if (game.answers.has(pid)) return cb?.({ error: 'Ya respondiste' });
    const elapsed = Date.now() - game.questionStartedAt;
    const t = qTime(game, game.questions[game.current]);
    if (elapsed > t * 1000 + 500) return cb?.({ error: 'Fuera de tiempo' });
    game.answers.set(pid, { choice, elapsed });
    cb?.({ ok: true });
    io.to(`host:${game.pin}`).emit('answerCount', { answeredCount: game.answers.size, playerCount: game.players.size });
    const connected = [...game.players.values()].filter(p => p.connected).length;
    if (game.answers.size >= connected) endQuestion(game); // todos respondieron
  });

  socket.on('player:activity', (payload = {}, cb) => {
    const game = games.get(socket.data.pin);
    const pid = socket.data.playerId;
    if (!game || !pid || !game.players.has(pid) || game.state !== 'activity') return cb?.({ error: 'La actividad ya cerró.' });
    const res = ACT.submit(game.questions[game.current], game.act, pid, payload);
    cb?.(res);
    if (res.ok) pushActivity(game);
  });

  socket.on('disconnect', () => {
    const game = games.get(socket.data.pin);
    if (game && socket.data.playerId) {
      const p = game.players.get(socket.data.playerId);
      if (p) {
        const room = io.sockets.adapter.rooms.get(`player:${p.id}`);
        if (!room || room.size === 0) p.connected = false;
        emitLobby(game);
      }
    }
  });
});

// Limpia partidas viejas (más de 6 horas)
setInterval(() => {
  const limit = Date.now() - 6 * 60 * 60 * 1000;
  for (const [pin, g] of games) if (g.createdAt < limit) {
    clearTimeout(g.timer);
    if (g.state !== 'finished') saveGame(g, leaderboard(g)).catch(() => {});
    games.delete(pin);
  }
}, 10 * 60 * 1000);

// Plantillas iniciales (una sola vez)
async function seedTemplates() {
  const done = await db.one("SELECT v FROM settings WHERE k = 'templates_seeded'");
  if (done) return;
  for (const t of TEMPLATES) {
    await db.q(`INSERT INTO quizzes (id, user_id, title, description, time_limit, questions, is_template, template_tier, template_category)
      VALUES (?, 0, ?, ?, ?, ?, 1, ?, ?)`,
      [crypto.randomUUID(), t.title, t.description || '', t.timeLimit || 20, JSON.stringify(t.questions), t.tier, t.category]);
  }
  await db.setSetting('templates_seeded', '1');
}

async function boot() {
  await db.migrate();
  await seedTemplates();
  await dlocal.loadCreds();
  if (ADMIN_EMAILS.length) await db.q("UPDATE users SET role = 'admin' WHERE email IN (?)", [ADMIN_EMAILS]);
  // Una sola vez: el perfil del administrador se llama como la app (se puede cambiar después en Perfil)
  if (!(await db.one("SELECT v FROM settings WHERE k = 'admin_named_incognito'"))) {
    await db.q("UPDATE users SET name = 'Incognito' WHERE role = 'admin'");
    await db.setSetting('admin_named_incognito', '1');
  }
  await db.q('DELETE FROM sessions WHERE expires_at < UTC_TIMESTAMP()');
  // Sincronización periódica con dLocal Go (respaldo de las notificaciones)
  setInterval(() => dlocal.reconcile({ force: true }).catch(e => console.error('[dlocal] reconcile', e.message)), 3 * 60 * 60 * 1000);
  setTimeout(() => dlocal.reconcile().catch(() => {}), 15000);
  server.listen(PORT, () => {
    console.log(`Incognito escuchando en http://localhost:${PORT}`);
    console.log(`  Anfitrión: http://localhost:${PORT}/host`);
  });
}
boot().catch(e => { console.error('No se pudo iniciar:', e); process.exit(1); });
