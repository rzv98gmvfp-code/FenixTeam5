// Ventana de moderación del facilitador: aprueba preguntas del Q&A, marca respondidas
// y oculta entradas de la nube de palabras o de respuestas abiertas.
const socket = io();
const [pin, hostKey] = decodeURIComponent(location.hash.slice(1)).split('.');
const NAMES = { wordcloud: '☁️ Nube de palabras', poll: '🗳️ Votación', ranking: '🏅 Ranking', points: '💯 100 puntos', open: '💬 Respuesta abierta', qa: '🙋 Preguntas anónimas (Q&A)' };

function join() {
  if (!pin || !hostKey) { idle('Abre esta ventana con el botón «Moderar» de la pantalla del anfitrión.'); return; }
  socket.emit('mod:join', { pin, hostKey }, r => {
    if (r.error) return idle(r.error);
    $('mTitle').textContent = r.title;
  });
}
socket.on('connect', join);

function idle(msg) {
  $('mHead').textContent = 'Sin actividad abierta';
  $('mSub').textContent = '';
  $('mBody').innerHTML = `<div class="idle">${esc(msg)}</div>`;
}
socket.on('modIdle', () => idle('Cuando el anfitrión abra una nube de palabras, respuestas abiertas o Q&A, aquí podrás moderarla.'));
socket.on('modFinished', () => idle('La sesión terminó. Ya puedes cerrar esta ventana.'));

function act(op, extra) {
  socket.emit('mod:action', { hostKey, op, ...extra }, r => { if (r?.error) toast(r.error); });
}

const btn = (label, op, attr, cls = 'secondary') => `<button class="${cls}" data-op="${op}" ${attr}>${label}</button>`;

socket.on('modState', s => {
  $('mHead').textContent = s.text;
  $('mSub').textContent = `${NAMES[s.type] || ''} · ${s.index + 1} de ${s.total} · ${s.responders} de ${s.participants} participaron${s.open ? '' : ' · cerrada'}`;
  let html = '';
  if (s.type === 'wordcloud') {
    html = s.words.length
      ? `<div class="mgroup"><h2>Entradas (${s.words.length})</h2>${s.words.map(w => `
        <div class="mitem ${w.hidden ? 'off' : ''}"><span class="t">${esc(w.label)}</span><span class="c">×${w.count}</span>
          <div class="acts">${w.hidden ? btn('Mostrar', 'show', `data-key="${esc(w.key)}"`) : btn('Ocultar', 'hide', `data-key="${esc(w.key)}"`, 'danger')}</div></div>`).join('')}</div>`
      : '<div class="idle">Aún no llegan palabras.</div>';
  } else if (s.type === 'open') {
    html = s.answers.length
      ? `<div class="mgroup"><h2>Respuestas (${s.answers.length})</h2>${s.answers.slice().reverse().map(a => `
        <div class="mitem ${a.hidden ? 'off' : ''}"><span class="t">${esc(a.text)}</span>
          <div class="acts">${a.hidden ? btn('Mostrar', 'show', `data-id="${a.id}"`) : btn('Ocultar', 'hide', `data-id="${a.id}"`, 'danger')}</div></div>`).join('')}</div>`
      : '<div class="idle">Aún no llegan respuestas.</div>';
  } else if (s.type === 'qa') {
    const by = st => s.questions.filter(q => q.status === st);
    const group = (title, list, actions) => list.length ? `<div class="mgroup"><h2>${title} (${list.length})</h2>${list.map(q => `
      <div class="mitem"><span class="t">${esc(q.text)}</span><div class="acts">${actions(q)}</div></div>`).join('')}</div>` : '';
    html = group('Pendientes · solo las ves tú', by('pending'), q => btn('Aprobar y proyectar', 'approve', `data-id="${q.id}"`, '') + btn('Descartar', 'reject', `data-id="${q.id}"`))
      + group('En pantalla', by('approved'), q => btn('✓ Marcar respondida', 'answered', `data-id="${q.id}"`, '') + btn('Quitar', 'pending', `data-id="${q.id}"`))
      + group('Respondidas', by('answered'), q => `<span class="badge on">Respondida</span>` + btn('Volver a abrir', 'reopen', `data-id="${q.id}"`))
      + group('Descartadas', by('rejected'), q => btn('Recuperar', 'pending', `data-id="${q.id}"`));
    if (!s.questions.length) html = '<div class="idle">Aún no llegan preguntas.</div>';
  } else {
    html = '<div class="idle">Esta actividad no necesita moderación. Los resultados se ven en la pantalla principal.</div>';
  }
  $('mBody').innerHTML = html;
});

$('mBody').addEventListener('click', e => {
  const b = e.target.closest('[data-op]'); if (!b) return;
  b.disabled = true;
  act(b.dataset.op, b.dataset.key !== undefined ? { key: b.dataset.key } : { id: b.dataset.id });
});
