// Servidor de Trivia en vivo: el anfitrión crea una partida, los jugadores se
// unen con un código QR o una liga, contestan preguntas de 4 opciones y se
// lleva un marcador acumulado hasta el final.
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const express = require('express');
const { Server } = require('socket.io');
const QRCode = require('qrcode');

const PORT = process.env.PORT || 4000;
const PUBLIC_URL = process.env.PUBLIC_URL || ''; // p. ej. https://mi-trivia.com

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, 'public')));
app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));
app.get('/host', (req, res) => res.sendFile(path.join(__dirname, 'public', 'host.html')));
app.get('/play', (req, res) => res.sendFile(path.join(__dirname, 'public', 'play.html')));
app.get('/play/:pin', (req, res) => res.sendFile(path.join(__dirname, 'public', 'play.html')));

/** @type {Map<string, Game>} */
const games = new Map();

const MAX_POINTS = 1000;
const MIN_POINTS = 500; // una respuesta correcta en el último segundo vale 500

function newPin() {
  let pin;
  do { pin = String(Math.floor(100000 + Math.random() * 900000)); } while (games.has(pin));
  return pin;
}

function sanitizeQuestions(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .map(q => ({
      text: String(q?.text || '').trim().slice(0, 300),
      options: Array.isArray(q?.options) ? q.options.slice(0, 4).map(o => String(o || '').trim().slice(0, 120)) : [],
      correct: Number(q?.correct),
    }))
    .filter(q => q.text && q.options.length === 4 && q.options.every(Boolean) && q.correct >= 0 && q.correct <= 3)
    .slice(0, 20);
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
    .map(p => ({ id: p.id, name: p.name, score: p.score, streak: p.streak, connected: p.connected }))
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
    .map((p, i) => ({ ...p, rank: i + 1 }));
}

function lobbyState(game) {
  return { players: [...game.players.values()].map(p => ({ id: p.id, name: p.name, connected: p.connected })) };
}

function publicQuestion(game) {
  const q = game.questions[game.current];
  return {
    index: game.current,
    total: game.questions.length,
    text: q.text,
    options: q.options,
    timeLimit: game.timeLimit,
    remainingMs: Math.max(0, game.questionEndsAt - Date.now()),
  };
}

function emitLobby(game) {
  io.to(`host:${game.pin}`).emit('lobby', lobbyState(game));
}

function startQuestion(game) {
  game.state = 'question';
  game.answers = new Map();
  game.questionStartedAt = Date.now();
  game.questionEndsAt = game.questionStartedAt + game.timeLimit * 1000;
  const payload = publicQuestion(game);
  io.to(`host:${game.pin}`).emit('question', { ...payload, answeredCount: 0, playerCount: game.players.size });
  io.to(`players:${game.pin}`).emit('question', payload);
  clearTimeout(game.timer);
  game.timer = setTimeout(() => endQuestion(game), game.timeLimit * 1000 + 300);
}

function endQuestion(game) {
  if (game.state !== 'question') return;
  clearTimeout(game.timer);
  game.state = 'results';
  const q = game.questions[game.current];
  const counts = [0, 0, 0, 0];

  // Calcula puntaje: correcta = 500..1000 según rapidez + bono por racha.
  for (const p of game.players.values()) {
    const a = game.answers.get(p.id);
    let points = 0;
    let correct = false;
    if (a) {
      counts[a.choice]++;
      if (a.choice === q.correct) {
        correct = true;
        const frac = Math.min(1, a.elapsed / (game.timeLimit * 1000));
        points = Math.round(MAX_POINTS - (MAX_POINTS - MIN_POINTS) * frac);
        p.streak += 1;
        if (p.streak >= 2) points += Math.min(p.streak - 1, 5) * 50; // bono por racha
      } else {
        p.streak = 0;
      }
    } else {
      p.streak = 0;
    }
    p.score += points;
    p.last = { answered: !!a, correct, points, choice: a ? a.choice : null };
  }

  const board = leaderboard(game);
  const isLast = game.current >= game.questions.length - 1;
  io.to(`host:${game.pin}`).emit('results', {
    index: game.current,
    total: game.questions.length,
    text: q.text,
    options: q.options,
    correct: q.correct,
    counts,
    leaderboard: board,
    isLast,
  });
  for (const p of game.players.values()) {
    const r = board.find(b => b.id === p.id);
    io.to(`player:${p.id}`).emit('answerResult', {
      ...p.last,
      correctIndex: q.correct,
      correctText: q.options[q.correct],
      score: p.score,
      rank: r.rank,
      totalPlayers: board.length,
      streak: p.streak,
      isLast,
    });
  }
}

function finishGame(game) {
  game.state = 'finished';
  clearTimeout(game.timer);
  const board = leaderboard(game);
  io.to(`host:${game.pin}`).emit('finished', { leaderboard: board });
  for (const p of game.players.values()) {
    const r = board.find(b => b.id === p.id);
    io.to(`player:${p.id}`).emit('finished', { rank: r.rank, score: p.score, totalPlayers: board.length, podium: board.slice(0, 3) });
  }
}

io.on('connection', socket => {
  // ---------- ANFITRIÓN ----------
  socket.on('host:create', async ({ questions, timeLimit } = {}, cb) => {
    const qs = sanitizeQuestions(questions);
    if (qs.length < 1) return cb?.({ error: 'Agrega al menos una pregunta válida (texto, 4 opciones y respuesta correcta).' });
    const pin = newPin();
    const hostKey = crypto.randomUUID();
    const game = {
      pin,
      hostKey,
      questions: qs,
      timeLimit: Math.min(120, Math.max(5, Number(timeLimit) || 20)),
      players: new Map(),
      state: 'lobby',
      current: -1,
      answers: new Map(),
      timer: null,
      createdAt: Date.now(),
    };
    games.set(pin, game);
    socket.join(`host:${pin}`);
    socket.data.hostPin = pin;
    const joinUrl = joinUrlFor(socket, pin);
    const qr = await QRCode.toDataURL(joinUrl, { width: 480, margin: 1 });
    cb?.({ pin, hostKey, joinUrl, qr, totalQuestions: qs.length });
    emitLobby(game);
  });

  // Reconexión del anfitrión (p. ej. si recarga la página)
  socket.on('host:resume', async ({ pin, hostKey } = {}, cb) => {
    const game = games.get(String(pin));
    if (!game || game.hostKey !== hostKey) return cb?.({ error: 'Partida no encontrada' });
    socket.join(`host:${pin}`);
    socket.data.hostPin = pin;
    const joinUrl = joinUrlFor(socket, pin);
    const qr = await QRCode.toDataURL(joinUrl, { width: 480, margin: 1 });
    cb?.({ pin, joinUrl, qr, state: game.state, totalQuestions: game.questions.length });
    emitLobby(game);
    if (game.state === 'question') {
      socket.emit('question', { ...publicQuestion(game), answeredCount: game.answers.size, playerCount: game.players.size });
    } else if (game.state === 'finished') {
      socket.emit('finished', { leaderboard: leaderboard(game) });
    } else if (game.state === 'results') {
      endQuestionReplay(game, socket);
    }
  });

  function endQuestionReplay(game, s) {
    const q = game.questions[game.current];
    const counts = [0, 0, 0, 0];
    for (const a of game.answers.values()) counts[a.choice]++;
    s.emit('results', {
      index: game.current, total: game.questions.length, text: q.text, options: q.options,
      correct: q.correct, counts, leaderboard: leaderboard(game), isLast: game.current >= game.questions.length - 1,
    });
  }

  function hostGame(hostKey) {
    const game = games.get(socket.data.hostPin);
    if (!game || game.hostKey !== hostKey) return null;
    return game;
  }

  socket.on('host:next', ({ hostKey } = {}) => {
    const game = hostGame(hostKey);
    if (!game) return;
    if (game.state === 'question') return endQuestion(game); // saltar / cerrar pregunta
    if (game.current >= game.questions.length - 1) return finishGame(game);
    game.current += 1;
    startQuestion(game);
  });

  socket.on('host:kick', ({ hostKey, playerId } = {}) => {
    const game = hostGame(hostKey);
    if (!game || game.state !== 'lobby') return;
    game.players.delete(playerId);
    io.to(`player:${playerId}`).emit('kicked');
    emitLobby(game);
  });

  // ---------- JUGADOR ----------
  socket.on('player:join', ({ pin, name, playerId } = {}, cb) => {
    pin = String(pin || '').trim();
    const game = games.get(pin);
    if (!game) return cb?.({ error: 'No existe una partida con ese código.' });

    // Reconexión
    if (playerId && game.players.has(playerId)) {
      const p = game.players.get(playerId);
      p.connected = true;
      socket.join(`players:${pin}`);
      socket.join(`player:${p.id}`);
      socket.data.pin = pin;
      socket.data.playerId = p.id;
      emitLobby(game);
      cb?.({ ok: true, playerId: p.id, name: p.name, state: game.state, score: p.score });
      if (game.state === 'question') {
        socket.emit('question', { ...publicQuestion(game), alreadyAnswered: game.answers.has(p.id) });
      } else if (game.state === 'finished') {
        const board = leaderboard(game);
        const r = board.find(b => b.id === p.id);
        socket.emit('finished', { rank: r.rank, score: p.score, totalPlayers: board.length, podium: board.slice(0, 3) });
      } else if (game.state === 'results' && p.last) {
        const board = leaderboard(game);
        const q = game.questions[game.current];
        socket.emit('answerResult', {
          ...p.last, correctIndex: q.correct, correctText: q.options[q.correct], score: p.score,
          rank: board.find(b => b.id === p.id).rank, totalPlayers: board.length, streak: p.streak,
          isLast: game.current >= game.questions.length - 1,
        });
      }
      return;
    }

    if (game.state !== 'lobby') return cb?.({ error: 'La partida ya comenzó.' });
    name = String(name || '').trim().replace(/\s+/g, ' ').slice(0, 20);
    if (!name) return cb?.({ error: 'Escribe tu nombre.' });
    const taken = [...game.players.values()].some(p => p.name.toLowerCase() === name.toLowerCase());
    if (taken) return cb?.({ error: 'Ese nombre ya está en uso, elige otro.' });
    if (game.players.size >= 200) return cb?.({ error: 'La partida está llena.' });

    const p = { id: crypto.randomUUID(), name, score: 0, streak: 0, connected: true, last: null };
    game.players.set(p.id, p);
    socket.join(`players:${pin}`);
    socket.join(`player:${p.id}`);
    socket.data.pin = pin;
    socket.data.playerId = p.id;
    cb?.({ ok: true, playerId: p.id, name: p.name, state: game.state, score: 0 });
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
    if (elapsed > game.timeLimit * 1000 + 500) return cb?.({ error: 'Fuera de tiempo' });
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
        // Solo marca desconectado si no hay otro socket del mismo jugador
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
