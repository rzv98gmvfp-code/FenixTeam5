// Música y efectos generados con Web Audio (sin archivos externos).
window.Sound = (() => {
  const KEY = 'trivia-muted';
  let ctx = null, master, musicBus, sfxBus, noiseBuf;
  let muted = localStorage.getItem(KEY) === '1';
  let seq = null; // secuenciador de música activo

  // iPhone/iPad: con el interruptor de silencio activo, Safari calla el Web Audio.
  // Declarar la sesión como "playback" hace que suene como un video (iOS 17+).
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) {}

  // Respaldo para iOS anteriores: un <audio> silencioso en bucle cambia la sesión a "playback".
  let silentEl = null;
  function silentWav() {
    const n = 4410, b = new ArrayBuffer(44 + n * 2), v = new DataView(b);
    const w = (o, str) => { for (let i = 0; i < str.length; i++) v.setUint8(o + i, str.charCodeAt(i)); };
    w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, 44100, true); v.setUint32(28, 88200, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    w(36, 'data'); v.setUint32(40, n * 2, true);
    return URL.createObjectURL(new Blob([b], { type: 'audio/wav' }));
  }
  function unlockSilentAudio() {
    if (navigator.audioSession || silentEl) return;
    const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    if (!isIOS) return;
    silentEl = document.createElement('audio');
    silentEl.setAttribute('playsinline', ''); silentEl.setAttribute('x-webkit-airplay', 'deny');
    silentEl.loop = true; silentEl.preload = 'auto'; silentEl.src = silentWav();
    const p = silentEl.play(); if (p && p.catch) p.catch(() => { silentEl = null; });
  }

  function init() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      ctx = new AC();
      master = ctx.createGain(); master.gain.value = muted ? 0 : 1; master.connect(ctx.destination);
      const comp = ctx.createDynamicsCompressor(); comp.connect(master);
      musicBus = ctx.createGain(); musicBus.gain.value = .32; musicBus.connect(comp);
      sfxBus = ctx.createGain(); sfxBus.gain.value = .7; sfxBus.connect(comp);
      noiseBuf = ctx.createBuffer(1, ctx.sampleRate * .5, ctx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    // "interrupted" ocurre en iOS tras una llamada o al volver de otra app
    if (ctx.state !== 'running') { const r = ctx.resume(); if (r && r.catch) r.catch(() => {}); }
    return true;
  }
  // Desbloquea el audio con una interacción real. iOS solo acepta touchend/click
  // (no touchstart) y exige reproducir algo dentro del mismo gesto.
  let unlocked = false;
  function unlock() {
    if (!init()) return;
    unlockSilentAudio();
    if (!unlocked) {
      const src = ctx.createBufferSource();
      src.buffer = ctx.createBuffer(1, 1, 22050);
      src.connect(ctx.destination); src.start(0);
    }
    if (ctx.state === 'running') unlocked = true;
  }
  ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'].forEach(ev => addEventListener(ev, unlock, { capture: true, passive: true }));
  // Al volver a la pestaña, reactiva el contexto si el sistema lo pausó
  document.addEventListener('visibilitychange', () => { if (!document.hidden && ctx && ctx.state !== 'running') ctx.resume().catch(() => {}); });

  const hz = n => 440 * Math.pow(2, (n - 69) / 12); // MIDI → Hz

  function tone(note, t, dur, o = {}) {
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(typeof note === 'number' && note < 200 ? hz(note) : note, t);
    if (o.slide) osc.frequency.exponentialRampToValueAtTime(o.slide, t + dur);
    const peak = o.gain ?? .25, a = o.attack ?? .008, r = o.release ?? .08;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + a);
    g.gain.setValueAtTime(peak, t + Math.max(a, dur - r));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let node = osc;
    if (o.lowpass) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = o.lowpass; osc.connect(f); node = f; }
    node.connect(g); g.connect(o.bus || sfxBus);
    osc.start(t); osc.stop(t + dur + .05);
  }
  function noise(t, dur, o = {}) {
    if (!ctx) return;
    const src = ctx.createBufferSource(); src.buffer = noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = o.filter || 'highpass'; f.frequency.value = o.freq || 7000;
    const g = ctx.createGain();
    g.gain.setValueAtTime(o.gain ?? .12, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(o.bus || musicBus);
    src.start(t); src.stop(t + dur + .02);
  }

  // ---------- Música ----------
  // Progresiones en MIDI. Cada compás = 8 corcheas.
  const SONGS = {
    lobby: { bpm: 112, chords: [[60, 64, 67], [57, 60, 64], [53, 57, 60], [55, 59, 62]], bass: [36, 33, 29, 31], arp: [0, 1, 2, 1, 0, 2, 1, 2], lead: true },
    question: { bpm: 138, chords: [[57, 60, 64], [53, 57, 60], [57, 60, 64], [52, 56, 59]], bass: [33, 29, 33, 28], arp: [0, 2, 1, 2, 0, 2, 1, 2], lead: false, tense: true },
  };
  function playMusic(name) {
    stopMusic();
    if (!init()) return;
    const song = SONGS[name]; if (!song) return;
    const step = 60 / song.bpm / 2; // corchea
    let i = 0, next = ctx.currentTime + .08;
    const bus = ctx.createGain(); bus.gain.value = 0; bus.connect(musicBus);
    bus.gain.linearRampToValueAtTime(1, ctx.currentTime + 1.2);
    const timer = setInterval(() => {
      while (next < ctx.currentTime + .15) {
        const bar = Math.floor(i / 8) % song.chords.length, s = i % 8, ch = song.chords[bar];
        if (s % 2 === 0 || song.tense) tone(song.bass[bar], next, step * (song.tense ? .9 : 1.8), { type: 'triangle', gain: .32, bus, release: .05 });
        tone(ch[song.arp[s]] + 12, next, step * .9, { type: 'square', gain: .05, lowpass: song.tense ? 2200 : 1600, bus });
        if (s === 0) ch.forEach(n => tone(n, next, step * 7.5, { type: 'sawtooth', gain: .025, lowpass: 900, attack: .2, release: .6, bus }));
        if (song.lead && bar % 2 === 1 && (s === 0 || s === 3 || s === 6)) tone(ch[(s / 3) | 0] + 24, next, step * 1.5, { type: 'triangle', gain: .07, bus });
        if (s % 2 === 1) noise(next, .04, { gain: song.tense ? .07 : .05, bus });
        if (s === 0 || s === 4) tone(55, next, .12, { type: 'sine', gain: .35, slide: 40, bus }); // bombo
        next += step; i++;
      }
    }, 25);
    seq = { timer, bus };
  }
  function stopMusic() {
    if (!seq) return;
    const { timer, bus } = seq; seq = null;
    clearInterval(timer);
    if (ctx) { bus.gain.cancelScheduledValues(ctx.currentTime); bus.gain.setValueAtTime(bus.gain.value, ctx.currentTime); bus.gain.linearRampToValueAtTime(0, ctx.currentTime + .4); }
    setTimeout(() => bus.disconnect(), 600);
  }

  // ---------- Efectos ----------
  const now = () => (init() ? ctx.currentTime : 0);
  const sfx = {
    join() { const t = now(); tone(72, t, .09, { type: 'triangle', gain: .25 }); tone(79, t + .07, .14, { type: 'triangle', gain: .25 }); },
    tick(urgent) { const t = now(); tone(urgent ? 88 : 81, t, .05, { type: 'square', gain: urgent ? .12 : .06, lowpass: 4000 }); },
    whoosh() { const t = now(); noise(t, .5, { filter: 'bandpass', freq: 1200, gain: .25, bus: sfxBus }); tone(48, t, .5, { type: 'sine', slide: 900, gain: .12 }); },
    open() { const t = now(); [72, 76, 79].forEach((n, i) => tone(n, t + i * .06, .2, { type: 'triangle', gain: .2 })); },
    timeUp() { const t = now(); tone(45, t, 1.4, { type: 'sine', gain: .45, release: 1.2 }); tone(57, t, 1.2, { type: 'triangle', gain: .12, release: 1 }); },
    reveal() { const t = now(); [67, 72, 76, 79, 84].forEach((n, i) => tone(n, t + i * .07, .35, { type: 'triangle', gain: .16 })); },
    correct() { const t = now(); tone(76, t, .12, { type: 'square', gain: .1, lowpass: 3000 }); tone(83, t + .1, .3, { type: 'square', gain: .1, lowpass: 3000 }); },
    wrong() { const t = now(); tone(52, t, .18, { type: 'sawtooth', gain: .12, lowpass: 900 }); tone(46, t + .16, .35, { type: 'sawtooth', gain: .12, lowpass: 700 }); },
    answer() { const t = now(); tone(70, t, .08, { type: 'triangle', gain: .2 }); },
    drum() { const t = now(); for (let i = 0; i < 18; i++) noise(t + i * .055, .05, { filter: 'bandpass', freq: 900, gain: .08 + i * .01, bus: sfxBus }); },
    fanfare() {
      const t = now();
      [[60, 0], [64, .14], [67, .28], [72, .42], [67, .62], [72, .76]].forEach(([n, d]) => tone(n + 12, t + d, .18, { type: 'square', gain: .1, lowpass: 3500 }));
      [60, 64, 67, 72].forEach(n => tone(n, t + .95, 1.6, { type: 'sawtooth', gain: .06, lowpass: 2500, attack: .03, release: 1 }));
      tone(84, t + .95, 1.4, { type: 'triangle', gain: .12, release: 1 });
    },
  };

  function setMuted(m) {
    muted = m; localStorage.setItem(KEY, m ? '1' : '0');
    if (ctx) master.gain.setTargetAtTime(m ? 0 : 1, ctx.currentTime, .05);
  }
  return { init, playMusic, stopMusic, sfx, setMuted, isMuted: () => muted };
})();
