// Utilidades compartidas por anfitrión y jugador.
window.$ = id => document.getElementById(id);
window.esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
window.fmt = n => Number(n || 0).toLocaleString('es-MX');

// Figuras de las 4 opciones (no dependen solo del color)
window.SHAPES = [
  '<svg viewBox="0 0 24 24"><path d="M12 3 22 20H2z"/></svg>',
  '<svg viewBox="0 0 24 24"><path d="M12 2 22 12 12 22 2 12z"/></svg>',
  '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/></svg>',
  '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="2"/></svg>',
];
window.LETTERS = ['A', 'B', 'C', 'D'];

window.toast = (msg, ms = 2200) => {
  const t = document.createElement('div');
  t.className = 'toast'; t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), ms);
};

window.vibrate = p => { try { navigator.vibrate && navigator.vibrate(p); } catch {} };

// Confeti ligero en canvas
window.confetti = (ms = 4500) => {
  let c = document.getElementById('confetti');
  if (!c) { c = document.createElement('canvas'); c.id = 'confetti'; document.body.appendChild(c); }
  const ctx = c.getContext('2d');
  const W = (c.width = innerWidth), H = (c.height = innerHeight);
  const colors = ['#F57400', '#EF8420', '#FFFFFF', '#1F6FD1', '#1E9E6A', '#FFD166'];
  const parts = Array.from({ length: 180 }, () => ({
    x: Math.random() * W, y: -20 - Math.random() * H * .5, w: 6 + Math.random() * 8, h: 8 + Math.random() * 10,
    vx: -2 + Math.random() * 4, vy: 2 + Math.random() * 4, r: Math.random() * 6, vr: -.2 + Math.random() * .4,
    c: colors[(Math.random() * colors.length) | 0],
  }));
  const end = performance.now() + ms;
  (function frame(t) {
    ctx.clearRect(0, 0, W, H);
    for (const p of parts) {
      p.x += p.vx; p.y += p.vy; p.vy += .04; p.r += p.vr;
      if (p.y > H + 20 && t < end) { p.y = -20; p.vy = 2 + Math.random() * 3; }
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.fillStyle = p.c; ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); ctx.restore();
    }
    if (t < end + 3000) requestAnimationFrame(frame); else ctx.clearRect(0, 0, W, H);
  })(performance.now());
};

window.downloadFile = (name, content, type = 'text/plain') => {
  const blob = content instanceof Blob ? content : new Blob([content], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
};

window.csvCell = v => {
  const s = String(v ?? '');
  return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
