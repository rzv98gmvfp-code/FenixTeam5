// Trivia en Vivo · Dojo Evolve
// El anfitrión crea una partida, los jugadores se unen con un código QR o una
// liga, contestan preguntas de 4 opciones y se lleva un marcador acumulado.
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const express = require('express');
const { Server } = require('socket.io');
const QRCode = require('qrcode');

const PORT = process.env.PORT || 4000;
const PUBLIC_URL = process.env.PUBLIC_URL || ''; // p. ej. https://trivia.dojoevolve.com

const app = express();
const server = http.createServer(app);
// Se permiten mensajes grandes porque las preguntas pueden llevar imágenes.
const io = new Server(server, { maxHttpBufferSize: 30 * 1024 * 1024 });

const PUB = path.join(__dirname, 'public');
app.use(express.static(PUB, { maxAge: '1h' }));
app.get('/', (req, res) => res.sendFile(path.join(PUB, 'index.html')));
app.get('/host', (req, res) => res.sendFile(path.join(PUB, 'host.html')));
app.get('/play', (req, res) => res.sendFile(path.join(PUB, 'play.html')));
app.get('/play/:pin', (req, res) => res.sendFile(path.join(PUB, 'play.html')));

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
    .map(q => ({
      text: String(q?.text || '').trim().slice(0, 300),
      options: Array.isArray(q?.options) ? q.options.slice(0, 4).map(o => String(o || '').trim().slice(0, 120)) : [],
      correct: Number(q?.correct),
      time: Number(q?.time) || 0,
      image: parseImage(q?.image),
      imageUrl: typeof q?.image === 'string' && /^https:\/\/\S+$/i.test(q.image) ? q.image.slice(0, 1000) : null,
    }))
    .filter(q => q.text && q.options.length === 4 && q.options.every(Boolean) && q.correct >= 0 && q.correct <= 3)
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
  return { players: [...game.players.values()].map(p => ({ id: p.id, name: p.name, avatar: p.avatar, connected: p.connected })) };
}

function qTime(game, q) { return Math.min(120, Math.max(5, q.time || game.timeLimit)); }
function imageFor(game, i) {
  const q = game.questions[i];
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
  io.to(`host:${game.pin}`).emit('results', payload);
  for (const p of game.players.values()) {
    io.to(`player:${p.id}`).emit('answerResult', playerResult(game, p, payload.leaderboard));
  }
}

function finishedForPlayer(game, p, board) {
  const r = board.find(b => b.id === p.id);
  return { rank: r.rank, score: p.score, totalPlayers: board.length, podium: board.slice(0, 3), correctCount: p.correctCount, totalQuestions: game.questions.length };
}

function finishGame(game) {
  game.state = 'finished';
  clearTimeout(game.timer);
  const board = leaderboard(game);
  io.to(`host:${game.pin}`).emit('finished', { leaderboard: board, title: game.title, totalQuestions: game.questions.length });
  for (const p of game.players.values()) io.to(`player:${p.id}`).emit('finished', finishedForPlayer(game, p, board));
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
  socket.on('host:create', async ({ questions, timeLimit, title } = {}, cb) => {
    const qs = sanitizeQuestions(questions);
    if (qs.length < 1) return cb?.({ error: 'Agrega al menos una pregunta completa (texto, 4 opciones y respuesta correcta).' });
    const pin = newPin();
    const hostKey = crypto.randomUUID();
    const game = {
      pin,
      hostKey,
      title: String(title || 'Trivia').trim().slice(0, 80) || 'Trivia',
      questions: qs,
      timeLimit: Math.min(120, Math.max(5, Number(timeLimit) || 20)),
      players: new Map(),
      state: 'lobby',
      current: -1,
      answers: new Map(),
      timer: null,
      mediaKey: crypto.randomBytes(4).toString('hex'),
      createdAt: Date.now(),
    };
    games.set(pin, game);
    socket.join(`host:${pin}`);
    socket.data.hostPin = pin;
    const joinUrl = joinUrlFor(socket, pin);
    const qr = await QRCode.toDataURL(joinUrl, { width: 520, margin: 1, color: { dark: '#0B1628', light: '#FFFFFF' } });
    cb?.({ pin, hostKey, joinUrl, qr, title: game.title, totalQuestions: qs.length });
    emitLobby(game);
  });

  // Reconexión del anfitrión (p. ej. si recarga la página)
  socket.on('host:resume', async ({ pin, hostKey } = {}, cb) => {
    const game = games.get(String(pin));
    if (!game || game.hostKey !== hostKey) return cb?.({ error: 'Partida no encontrada' });
    socket.join(`host:${pin}`);
    socket.data.hostPin = pin;
    const joinUrl = joinUrlFor(socket, pin);
    const qr = await QRCode.toDataURL(joinUrl, { width: 520, margin: 1, color: { dark: '#0B1628', light: '#FFFFFF' } });
    cb?.({ pin, joinUrl, qr, title: game.title, state: game.state, totalQuestions: game.questions.length });
    emitLobby(game);
    if (game.state === 'intro') socket.emit('intro', publicQuestion(game));
    else if (game.state === 'question') socket.emit('question', { ...publicQuestion(game), answeredCount: game.answers.size, playerCount: game.players.size });
    else if (game.state === 'results') socket.emit('results', resultsPayload(game));
    else if (game.state === 'finished') socket.emit('finished', { leaderboard: leaderboard(game), title: game.title, totalQuestions: game.questions.length });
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
    if (game.current >= game.questions.length - 1) return finishGame(game);
    game.current += 1;
    startQuestion(game);
  });

  socket.on('host:end', ({ hostKey } = {}) => {
    const game = hostGame(hostKey);
    if (game && game.state !== 'finished') finishGame(game);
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
    cb?.({ ok: true, title: game.title, state: game.state, avatars: AVATARS });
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
      cb?.({ ok: true, playerId: p.id, name: p.name, avatar: p.avatar, title: game.title, state: game.state, score: p.score });
      if (game.state === 'intro') socket.emit('intro', publicQuestion(game));
      else if (game.state === 'question') socket.emit('question', { ...publicQuestion(game), alreadyAnswered: game.answers.has(p.id) });
      else if (game.state === 'results' && p.last) socket.emit('answerResult', playerResult(game, p, leaderboard(game)));
      else if (game.state === 'finished') socket.emit('finished', finishedForPlayer(game, p, leaderboard(game)));
      return;
    }

    if (game.state !== 'lobby') return cb?.({ error: 'La partida ya comenzó.' });
    name = String(name || '').trim().replace(/\s+/g, ' ').slice(0, 20);
    if (!name) return cb?.({ error: 'Escribe tu nombre.' });
    const taken = [...game.players.values()].some(p => p.name.toLowerCase() === name.toLowerCase());
    if (taken) return cb?.({ error: 'Ese nombre ya está en uso, elige otro.' });
    if (game.players.size >= 300) return cb?.({ error: 'La partida está llena.' });
    if (!AVATARS.includes(avatar)) avatar = AVATARS[Math.floor(Math.random() * AVATARS.length)];

    const p = { id: crypto.randomUUID(), name, avatar, score: 0, streak: 0, correctCount: 0, prevRank: null, connected: true, last: null };
    game.players.set(p.id, p);
    attach(p);
    cb?.({ ok: true, playerId: p.id, name: p.name, avatar: p.avatar, title: game.title, state: game.state, score: 0 });
    emitLobby(game);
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
  for (const [pin, g] of games) if (g.createdAt < limit) { clearTimeout(g.timer); games.delete(pin); }
}, 10 * 60 * 1000);

server.listen(PORT, () => {
  console.log(`Trivia en vivo escuchando en http://localhost:${PORT}`);
  console.log(`  Anfitrión: http://localhost:${PORT}/host`);
});
