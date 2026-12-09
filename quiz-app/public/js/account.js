// Secciones de la cuenta: Plantillas, Historial, Perfil y Plan Pro.
const fmtDate = d => d ? new Date(d).toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
const fmtDateTime = d => d ? new Date(d).toLocaleString('es-MX', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';
const money = (n, cur = 'MXN') => '$' + Number(n || 0).toLocaleString('es-MX', { minimumFractionDigits: 0, maximumFractionDigits: 2 }) + ' ' + cur;
const AVATAR_LIST = ['🦊', '🐼', '🐯', '🦁', '🐸', '🐵', '🦄', '🐙', '🐳', '🦉', '🐧', '🐨', '🐶', '🐱', '🐰', '🐻', '🦖', '🐝', '🦋', '🐢', '🚀', '⚡', '🔥', '🌟'];
function openInfo(html) { $('infoBody').innerHTML = html; $('infoModal').classList.remove('hidden'); }

// ====================== Plantillas ======================
let templates = [];
onView.templates = async () => {
  $('tplGrid').innerHTML = '<p class="muted">Cargando…</p>';
  templates = (await API('/templates')).templates;
  if (!templates.length) { $('tplGrid').innerHTML = '<div class="empty">Aún no hay plantillas.</div>'; return; }
  $('tplGrid').innerHTML = templates.map(t => `
    <div class="qcard-dash" data-id="${t.id}">
      <div class="tpl-cat">${esc(t.templateCategory || 'General')}${t.templateTier === 'pro' ? '<span class="lock">PRO</span>' : ''}</div>
      <h3>${esc(t.title)}</h3>
      <div class="desc">${esc(t.description || '')}</div>
      <div class="meta"><span>${t.completeCount} preguntas</span><span>${t.timeLimit} s</span></div>
      <div class="actions">
        <button data-act="use">${t.locked ? '🔒 Usar plantilla' : '＋ Usar plantilla'}</button>
        <button class="secondary" data-act="preview">Ver preguntas</button>
      </div>
    </div>`).join('');
};
$('tplGrid').addEventListener('click', async e => {
  const card = e.target.closest('.qcard-dash'); const act = e.target.closest('[data-act]')?.dataset.act;
  if (!card || !act) return;
  const t = templates.find(x => x.id === card.dataset.id);
  if (act === 'use') {
    if (t.locked) return showUpgrade('Esta plantilla es exclusiva del plan Pro.');
    try {
      const r = await API(`/templates/${t.id}/use`, { method: 'POST' });
      toast('Plantilla copiada a tus trivias');
      await loadQuizzes();
      openEditor(r.id);
    } catch (err) { handleErr(err); }
  } else if (act === 'preview') {
    const { template } = await API('/templates/' + t.id);
    openInfo(`<div class="eyebrow">${esc(template.templateCategory || 'Plantilla')}</div><h2>${esc(template.title)}</h2>
      <ol style="padding-left:20px;color:var(--navy)">${template.questions.map(q => `<li style="margin-bottom:10px"><b>${esc(q.text)}</b><br>
        <span class="small muted">${q.options.map((o, i) => i === q.correct ? `<b style="color:var(--ok)">✓ ${esc(o)}</b>` : esc(o)).join(' · ')}</span></li>`).join('')}</ol>
      ${template.locked ? `<div class="banner">🔒 Vista previa de ${template.questions.length} de ${template.questionsCount} preguntas. <div class="spacer"></div><button onclick="$('infoModal').classList.add('hidden');go('pro')">Ver plan Pro</button></div>` : ''}`);
  }
});

// ====================== Historial ======================
let historyGames = [];
onView.history = async () => {
  $('histBox').innerHTML = '<p class="muted">Cargando…</p>';
  const r = await API('/games');
  historyGames = r.games;
  $('histSub').innerHTML = r.total
    ? `${r.total} partida${r.total === 1 ? '' : 's'} jugada${r.total === 1 ? '' : 's'}.` + (r.limited ? ` Tu plan muestra las ${r.games.length} más recientes. <button class="link" onclick="go('pro')">Ver todo con Pro</button>` : '')
    : '';
  if (!r.games.length) { $('histBox').innerHTML = '<div class="empty">Todavía no has jugado ninguna partida. Cuando termines una, aquí verás el ganador y los resultados.</div>'; return; }
  $('histBox').innerHTML = `<div class="tblwrap"><table class="tbl">
    <thead><tr><th>Fecha</th><th>Trivia</th><th class="num">Jugadores</th><th class="num">Preguntas</th><th>Ganador</th><th></th></tr></thead>
    <tbody>${r.games.map(g => `<tr>
      <td>${fmtDateTime(g.started_at)}</td><td><b>${esc(g.title)}</b></td>
      <td class="num">${g.players_count}</td><td class="num">${g.questions_count}</td>
      <td>${g.winner_name ? '🏆 ' + esc(g.winner_name) : '—'}</td>
      <td><button class="secondary" data-id="${g.id}" style="padding:7px 12px;font-size:13px">Ver resultados</button></td></tr>`).join('')}</tbody></table></div>`;
};
$('histBox').addEventListener('click', async e => {
  const id = e.target.dataset.id; if (!id) return;
  const { game } = await API('/games/' + id);
  const lb = game.results.leaderboard || [];
  const all = game.results.questions;
  const qs = all && all.filter(q => q && !q.type);
  const acts = (all || []).filter(q => q && q.type);
  const nQuiz = game.results.quizQuestions ?? game.questions_count;
  const csv = () => {
    const rows = [['Lugar', 'Jugador', 'Puntos', 'Aciertos'], ...lb.map(p => [p.rank, p.name, p.score, p.correctCount])];
    downloadFile(`resultados-${game.title}.csv`, '﻿' + rows.map(r => r.map(csvCell).join(',')).join('\r\n'), 'text/csv');
  };
  window._histCsv = () => needPro('exportResults', 'Descargar los resultados en Excel es parte del plan Pro.') || csv();
  openInfo(`<div class="eyebrow">${fmtDateTime(game.started_at)} · ${game.players_count} jugadores</div><h2>${esc(game.title)}</h2>
    <div class="row" style="margin-bottom:10px"><div class="spacer"></div><button class="secondary" onclick="_histCsv()">⬇ Descargar resultados${limits.exportResults ? '' : '<span class="lock">PRO</span>'}</button></div>
    <div class="tblwrap"><table class="tbl"><thead><tr><th>#</th><th>Jugador</th><th class="num">Puntos</th><th class="num">Aciertos</th></tr></thead>
    <tbody>${lb.map(p => `<tr><td>${p.rank}</td><td>${esc(p.avatar || '')} ${esc(p.name)}</td><td class="num">${fmt(p.score)}</td><td class="num">${p.correctCount} / ${nQuiz}</td></tr>`).join('') || '<tr><td colspan="4">Sin jugadores</td></tr>'}</tbody></table></div>
    ${acts.length ? `<h3 style="color:var(--navy);margin:22px 0 8px">Actividades</h3>${acts.map(activitySummary).join('')}` : ''}
    <h3 style="color:var(--navy);margin:22px 0 8px">Cómo les fue en cada pregunta</h3>
    ${game.detailLocked
      ? `<div class="banner">🔒 El análisis por pregunta (qué tanto acertó el grupo en cada una) es parte del plan Pro.<div class="spacer"></div><button onclick="$('infoModal').classList.add('hidden');go('pro')">Ver plan Pro</button></div>`
      : `<div class="tblwrap"><table class="tbl"><thead><tr><th>Pregunta</th><th>Respuesta correcta</th><th class="num">Acertaron</th></tr></thead><tbody>
        ${(qs || []).filter(Boolean).map((q, i) => `<tr><td>${i + 1}. ${esc(q.text)}</td><td>${esc(q.options[q.correct])}</td>
          <td class="num"><b>${q.correctPct}%</b> <span class="small muted">(${q.counts[q.correct]} de ${q.players})</span></td></tr>`).join('')}</tbody></table></div>`}`);
});

// Resumen de una actividad en el historial
function activitySummary(a) {
  const name = { wordcloud: '☁️ Nube de palabras', poll: '🗳️ Votación', ranking: '🏅 Ranking', points: '💯 100 puntos', open: '💬 Respuestas abiertas', qa: '🙋 Q&A' }[a.type] || '';
  let body = '';
  if (a.type === 'wordcloud') body = (a.words || []).map(w => `<span class="pillw">${esc(w.label)} <b>${w.count}</b></span>`).join(' ') || '<span class="muted">Sin respuestas</span>';
  else if (a.type === 'poll') body = a.options.map((o, i) => `${esc(o)}: <b>${a.counts[i]}</b>`).join(' · ');
  else if (a.type === 'ranking') body = (a.rows || []).map((r, i) => `${i + 1}. ${esc(r.label)}${r.avgPos ? ` <span class="muted">(prom. ${r.avgPos.toFixed(1)})</span>` : ''}`).join('<br>');
  else if (a.type === 'points') body = a.options.map((o, i) => `${esc(o)}: <b>${fmt(a.totals[i])}</b> pts`).join(' · ');
  else if (a.type === 'open') body = (a.answers || []).map(t => `• ${esc(t)}`).join('<br>') || '<span class="muted">Sin respuestas</span>';
  else if (a.type === 'qa') body = (a.questions || []).map(q => `• ${esc(q.text)} <span class="muted">${q.status === 'answered' ? '(respondida)' : q.status === 'pending' ? '(sin aprobar)' : ''}</span>`).join('<br>') || '<span class="muted">Sin preguntas</span>';
  return `<div class="card" style="margin-bottom:10px;padding:16px"><div class="small muted" style="font-weight:700">${name} · ${a.responders} de ${a.players} participaron</div>
    <div style="font-weight:800;color:var(--navy);margin:4px 0 8px">${esc(a.text)}</div><div style="color:var(--text);font-size:14px;line-height:1.6">${body}</div></div>`;
}

// ====================== Perfil ======================
let pfAvatar = null;
onView.profile = async () => {
  await loadMe();
  const u = me.user;
  pfAvatar = u.avatar;
  $('pfName').value = u.name; $('pfOrg').value = u.organization || ''; $('pfEmail').value = u.email;
  $('pfAv').innerHTML = AVATAR_LIST.map(a => `<button type="button" class="${a === pfAvatar ? 'on' : ''}" data-a="${a}">${a}</button>`).join('');
  $('pfPlan').innerHTML = planSummary(u) + `<div class="row" style="margin-top:12px"><div class="spacer"></div><button class="secondary" onclick="go('pro')">${u.plan.status === 'pro' || u.plan.status === 'admin' ? 'Administrar plan' : 'Ver plan Pro'}</button></div>`;
  const s = me.stats;
  $('pfStats').innerHTML = `
    <div class="kv"><span>Miembro desde</span><b>${fmtDate(u.createdAt)}</b></div>
    <div class="kv"><span>Trivias creadas</span><b>${fmt(s.quizzes)}</b></div>
    <div class="kv"><span>Partidas jugadas</span><b>${fmt(s.games)}</b></div>
    <div class="kv"><span>Jugadores que han participado</span><b>${fmt(s.players)}</b></div>`;
};
function planSummary(u) {
  const st = u.plan.status;
  const line = {
    admin: 'Administrador del sitio · todas las funciones Pro incluidas.',
    pro: `Plan <b>Pro</b> vigente hasta el <b>${fmtDate(u.plan.until)}</b>${u.subscriptionActive ? ' · se renueva automáticamente' : ''}.`,
    trial: `Prueba gratis de <b>Pro</b>: te quedan <b>${daysLeft(u.plan.until)} días</b> (hasta el ${fmtDate(u.plan.until)}).`,
    free: 'Plan <b>Básico</b> (gratis).',
  }[st];
  return `<p style="margin:0;color:var(--navy)"><span class="planbadge ${st}">${{ admin: 'Admin', pro: 'Pro', trial: 'Prueba Pro', free: 'Básico' }[st]}</span> ${line}</p>`;
}
$('pfAv').addEventListener('click', e => {
  const a = e.target.closest('[data-a]')?.dataset.a; if (!a) return;
  pfAvatar = a; $('pfAv').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.a === a));
});
$('pfSave').onclick = async () => {
  try { await API('/me', { method: 'PATCH', body: { name: $('pfName').value, organization: $('pfOrg').value, avatar: pfAvatar } }); await loadMe(); toast('Perfil actualizado'); }
  catch (err) { handleErr(err); }
};
$('pwSave').onclick = async () => {
  try { await API('/me/password', { method: 'POST', body: { current: $('pwCur').value, next: $('pwNew').value } }); $('pwCur').value = $('pwNew').value = ''; toast('Contraseña actualizada'); }
  catch (err) { handleErr(err); }
};
$('logoutBtn').onclick = async () => { await API('/auth/logout', { method: 'POST' }); location.href = '/login'; };

// ====================== Plan Pro ======================
const FEATURES = [
  ['Trivias guardadas', l => l.maxQuizzes >= 200 ? 'Ilimitadas*' : `Hasta ${l.maxQuizzes}`],
  ['Preguntas por trivia', l => `Hasta ${l.maxQuestions}`],
  ['Jugadores por partida', l => `Hasta ${l.maxPlayers}`],
  ['Plantillas prehechas', l => l.proTemplates ? 'Todas, incluidas las Pro' : 'Plantillas básicas'],
  ['Importar desde Excel / CSV', l => l.importExcel],
  ['Imágenes en las preguntas', l => l.images],
  ['Tiempo distinto por pregunta', l => l.customTime],
  ['Historial de partidas', l => l.historyDetail ? 'Completo, con análisis por pregunta' : `Últimas ${l.historyLimit} partidas`],
  ['Descargar resultados en Excel', l => l.exportResults],
  ['Sin la marca “Hecho con Incognito” en pantalla', l => !l.branding],
];
let billing = null;
onView.pro = async () => {
  const [pub, b] = await Promise.all([fetch('/api/public/plans').then(r => r.json()), API('/billing')]);
  billing = b;
  const u = b.user, st = u.plan.status;
  const li = l => FEATURES.map(([name, f]) => { const v = f(l); return v === false ? `<li class="no">${name}</li>` : `<li>${name}${v === true ? '' : `: <b>${v}</b>`}</li>`; }).join('');
  let action;
  if (st === 'admin') action = '<div class="status good" style="align-self:flex-start">Incluido como administrador</div>';
  else if (st === 'pro' && u.subscriptionActive) action = `<div class="status good" style="align-self:flex-start">✓ Tu plan actual</div><button class="link" id="cancelBtn" style="align-self:flex-start">Cancelar renovación automática</button>`;
  else if (b.needsVerify) action = `<button class="big" disabled>Suscribirme por ${money(pub.price, pub.currency)} al mes</button><span class="small muted">Primero confirma tu correo (${esc(u.email)}). <button class="link" onclick="resendVerify(this)">Reenviar correo de confirmación</button></span>`;
  else if (b.available) action = `<a class="btn big" id="subBtn" href="${esc(b.subscribeUrl)}">Suscribirme por ${money(pub.price, pub.currency)} al mes</a><span class="small muted">Pago seguro con dLocal Go. Tarjeta de crédito o débito. Cancela cuando quieras.</span>`;
  else action = `<button class="big" disabled>Muy pronto</button><span class="small muted">Estamos terminando de activar los pagos en línea. Si necesitas Pro hoy, escríbenos y te lo activamos.</span>`;
  $('proStatus').innerHTML = `<div class="banner">${planSummary(u)}</div>`;
  $('plansBox').innerHTML = `
    <div class="plan">
      <div class="eyebrow" style="color:var(--navy)">Básico</div>
      <div class="price">$0 <small>para siempre</small></div>
      <p class="muted" style="margin:0">Para probar y para grupos pequeños.</p>
      <ul>${li(pub.plans.free)}</ul>
      ${st === 'free' ? '<div class="status" style="align-self:flex-start;margin-top:auto">Tu plan actual</div>' : ''}
    </div>
    <div class="plan pro">
      <div class="eyebrow">Pro</div>
      <div class="price">$${fmt(pub.price)} <small>${pub.currency} al mes</small></div>
      <p class="muted" style="margin:0">Para facilitadores, capacitaciones y eventos.</p>
      <ul>${li(pub.plans.pro)}</ul>
      <div style="margin-top:auto;display:flex;flex-direction:column;gap:8px">${action}</div>
    </div>`;
  $('payBox').innerHTML = (b.payments.length ? `<h3 style="color:var(--navy)">Tus pagos</h3><div class="tblwrap"><table class="tbl"><thead><tr><th>Fecha</th><th class="num">Monto</th><th>Estado</th></tr></thead><tbody>
    ${b.payments.map(p => `<tr><td>${fmtDate(p.created_at)}</td><td class="num">${money(p.amount, p.currency)}</td><td>${payStatus(p.status)}</td></tr>`).join('')}</tbody></table></div>` : '')
    + '<p class="small muted" style="margin-top:14px">* Hasta 200 trivias guardadas por cuenta. Los precios incluyen impuestos.</p>';
  $('cancelBtn') && ($('cancelBtn').onclick = async () => {
    if (!confirm('¿Cancelar la renovación automática? Conservarás Pro hasta el final del periodo que ya pagaste.')) return;
    try { await API('/billing/cancel', { method: 'POST' }); toast('Renovación cancelada'); onView.pro(); } catch (err) { handleErr(err); }
  });
};
function payStatus(s) {
  const ok = ['COMPLETED', 'PAID'].includes(s), bad = ['DECLINED', 'REJECTED', 'CANCELLED', 'EXPIRED'].includes(s);
  const label = { COMPLETED: 'Pagado', PAID: 'Pagado', DECLINED: 'Rechazado', REJECTED: 'Rechazado', CANCELLED: 'Cancelado', EXPIRED: 'Vencido', PENDING: 'Pendiente' }[s] || s;
  return `<span class="status ${ok ? 'good' : bad ? 'bad' : ''}">${ok ? '✓ ' : bad ? '✕ ' : ''}${label}</span>`;
}

// Regreso desde el pago y bienvenida
window.afterBoot = async () => {
  const p = new URLSearchParams(location.search);
  if (p.get('verificado')) { toast('¡Listo! Tu correo quedó confirmado ✓', 4500); history.replaceState(null, '', '/host' + location.hash); }
  if (p.get('contrasena')) { toast('Tu contraseña se actualizó ✓', 4500); history.replaceState(null, '', '/host' + location.hash); }
  if (p.get('bienvenida')) {
    const u = me.user;
    toast(u.plan.status === 'trial' ? `¡Bienvenido, ${u.name.split(' ')[0]}! Tienes ${daysLeft(u.plan.until)} días de Pro gratis.` : `¡Bienvenido, ${u.name.split(' ')[0]}!`, 5000);
    if (!quizzes.length) go('templates');
  }
  const pro = p.get('pro');
  if (pro) {
    history.replaceState(null, '', '/host#pro');
    if (pro === 'ok') {
      toast('Confirmando tu pago…', 3000);
      for (let i = 0; i < 6; i++) {
        const r = await API('/billing/sync', { method: 'POST' }).catch(() => null);
        if (r?.user?.plan?.status === 'pro') { await loadMe(); toast('¡Listo! Ya tienes el plan Pro 🎉', 5000); confetti?.(); break; }
        await new Promise(res => setTimeout(res, 5000));
      }
      await loadMe();
    } else if (pro === 'error') alert('El pago no se completó. Puedes intentarlo de nuevo cuando quieras.');
    go('pro');
  }
  if (p.get('bienvenida')) history.replaceState(null, '', '/host' + location.hash);
};
