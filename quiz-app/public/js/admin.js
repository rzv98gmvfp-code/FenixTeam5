// Panel de administración: métricas, usuarios, pagos, plantillas y configuración.
const C = { free: '#3A6FC4', trial: '#1E9E8A', pro: '#E8650A', grid: '#E3E5EA', axis: '#6E7480' };
let admTab = 'summary';
const compact = n => n >= 10000 ? (n / 1000).toFixed(n >= 100000 ? 0 : 1).replace('.0', '') + 'K' : fmt(n);

onView.admin = () => renderAdmin();
$('admTabs').addEventListener('click', e => {
  const t = e.target.closest('[data-t]')?.dataset.t; if (!t) return;
  admTab = t;
  $('admTabs').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.t === t));
  renderAdmin();
});
$('admDays').onchange = () => renderAdmin();

async function renderAdmin() {
  if (me?.user?.role !== 'admin') return;
  $('admDays').classList.toggle('hidden', admTab !== 'summary');
  $('admBody').innerHTML = '<p class="muted">Cargando…</p>';
  try { await ({ summary: admSummary, users: admUsers, payments: admPayments, templates: admTemplates, settings: admSettings })[admTab](); }
  catch (err) { $('admBody').innerHTML = `<div class="empty">${esc(err.message)}</div>`; }
}

// ---------- Tooltip compartido ----------
const tip = document.createElement('div');
tip.className = 'viz-tip hidden'; document.body.appendChild(tip);
function showTip(html, x, y) {
  tip.innerHTML = html; tip.classList.remove('hidden');
  const r = tip.getBoundingClientRect();
  tip.style.left = Math.min(innerWidth - r.width - 8, x + 14) + 'px';
  tip.style.top = Math.max(8, y - r.height - 10) + 'px';
}
const hideTip = () => tip.classList.add('hidden');

// ---------- Resumen ----------
async function admSummary() {
  const days = $('admDays').value;
  const s = await API('/admin/stats?days=' + days);
  const u = s.users;
  const kpi = (l, v, d = '') => `<div class="kpi"><div class="l">${l}</div><div class="v">${v}</div>${d ? `<div class="d">${d}</div>` : ''}</div>`;
  const paying = u.pro;
  $('admBody').innerHTML = `
    <div class="kpis">
      ${kpi('Usuarios registrados', fmt(u.total), `+${fmt(u.newN)} en los últimos ${days} días`)}
      ${kpi('Plan Básico (gratis)', fmt(u.free), pct(u.free, u.total - u.admins) + ' de los usuarios')}
      ${kpi('Prueba de Pro', fmt(u.trial), 'Pro gratis por tiempo limitado')}
      ${kpi('Pro', fmt(paying), `${fmt(s.subscriptions.active)} con renovación automática`)}
      ${kpi('Nuevas suscripciones', fmt(s.subscriptions.newN), `${fmt(s.subscriptions.cancelledN)} cancelaciones · ${days} días`)}
      ${kpi('Ingresos del mes', money(s.revenue.month, s.revenue.currency), 'Total histórico ' + money(s.revenue.total, s.revenue.currency))}
      ${kpi('Anfitriones activos', fmt(s.logins.uniqueN), `Entraron en los últimos ${days} días`)}
      ${kpi('Partidas jugadas', fmt(s.games.n), `${fmt(s.games.playersN)} jugadores en ${days} días`)}
    </div>
    <div class="chartcard">
      <h3>Usuarios por plan</h3><div class="sub">Cuántas personas hay hoy en cada plan (sin administradores)</div>
      <div class="legend">${[['free', 'Básico', u.free], ['trial', 'Prueba Pro', u.trial], ['pro', 'Pro', u.pro]].map(([k, n, v]) => `<span><i style="background:${C[k]}"></i>${n} <b>${fmt(v)}</b></span>`).join('')}</div>
      <div class="seg" id="segPlans"></div>
    </div>
    <div class="chartcard">
      <div class="row"><div><h3>Registros y suscripciones por día</h3><div class="sub">Personas que crearon cuenta y que se suscribieron a Pro</div></div><div class="spacer"></div><button class="link" data-table="tblDaily">Ver tabla</button></div>
      <div class="legend"><span><i class="ln" style="background:${C.free}"></i>Registros</span><span><i class="ln" style="background:${C.pro}"></i>Suscripciones</span></div>
      <div id="chDaily"></div>
      <div id="tblDaily" class="hidden"></div>
    </div>
    <div class="chartcard">
      <div class="row"><div><h3>Partidas por día</h3><div class="sub">Trivias jugadas en vivo por todos los anfitriones</div></div><div class="spacer"></div><button class="link" data-table="tblGames">Ver tabla</button></div>
      <div id="chGames"></div>
      <div id="tblGames" class="hidden"></div>
    </div>`;
  // Barra segmentada por plan
  const parts = [['free', 'Básico', u.free], ['trial', 'Prueba Pro', u.trial], ['pro', 'Pro', u.pro]];
  const tot = parts.reduce((a, p) => a + p[2], 0);
  $('segPlans').innerHTML = tot ? parts.filter(p => p[2]).map(([k, n, v]) => `<div style="flex:${v};background:${C[k]}" data-tip="<b>${n}</b>: ${fmt(v)} (${pct(v, tot)})"></div>`).join('') : '';
  $('segPlans').querySelectorAll('[data-tip]').forEach(el => {
    el.onmousemove = e => showTip(el.dataset.tip, e.clientX, e.clientY); el.onmouseleave = hideTip;
  });
  lineChart($('chDaily'), s.series, [{ key: 'signups', name: 'Registros', color: C.free }, { key: 'subscriptions', name: 'Suscripciones', color: C.pro }]);
  columnChart($('chGames'), s.series, { key: 'games', name: 'Partidas', color: C.free });
  $('tblDaily').innerHTML = dailyTable(s.series, [['signups', 'Registros'], ['subscriptions', 'Suscripciones'], ['logins', 'Anfitriones activos']]);
  $('tblGames').innerHTML = dailyTable(s.series, [['games', 'Partidas']]);
  $('admBody').querySelectorAll('[data-table]').forEach(b => b.onclick = () => {
    const t = $(b.dataset.table); t.classList.toggle('hidden'); b.textContent = t.classList.contains('hidden') ? 'Ver tabla' : 'Ocultar tabla';
  });
}
const pct = (a, b) => b ? Math.round(100 * a / b) + '%' : '0%';
const dayLabel = d => new Date(d + 'T12:00:00Z').toLocaleDateString('es-MX', { day: 'numeric', month: 'short' });
function dailyTable(series, cols) {
  return `<div class="tblwrap" style="margin-top:12px;max-height:280px;overflow:auto"><table class="tbl"><thead><tr><th>Día</th>${cols.map(c => `<th class="num">${c[1]}</th>`).join('')}</tr></thead>
    <tbody>${[...series].reverse().map(r => `<tr><td>${dayLabel(r.date)}</td>${cols.map(c => `<td class="num">${fmt(r[c[0]])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}
function niceMax(v) { if (v <= 4) return 4; const p = Math.pow(10, Math.floor(Math.log10(v))); const m = v / p; return (m <= 2 ? 2 : m <= 5 ? 5 : 10) * p; }
function frame(el, series, maxV) {
  const W = Math.max(320, el.clientWidth || 800), H = 220, L = 36, R = 12, T = 10, B = 26;
  const pw = W - L - R, ph = H - T - B;
  const ticks = [0, .25, .5, .75, 1].map(f => Math.round(maxV * f)).filter((v, i, a) => a.indexOf(v) === i);
  const step = Math.ceil(series.length / Math.max(2, Math.floor(pw / 70)));
  const xLabels = series.map((r, i) => (i % step === 0 || i === series.length - 1) ? i : -1).filter(i => i >= 0);
  return { W, H, L, R, T, B, pw, ph, ticks, xLabels };
}
function axes(f, series, x, y) {
  return f.ticks.map(t => `<line x1="${f.L}" x2="${f.W - f.R}" y1="${y(t)}" y2="${y(t)}" stroke="${C.grid}" stroke-width="1"/>
      <text x="${f.L - 8}" y="${y(t) + 4}" text-anchor="end" font-size="11" fill="${C.axis}">${compact(t)}</text>`).join('')
    + f.xLabels.map(i => `<text x="${x(i)}" y="${f.H - 6}" text-anchor="middle" font-size="11" fill="${C.axis}">${dayLabel(series[i].date)}</text>`).join('');
}
function lineChart(el, series, lines) {
  const maxV = niceMax(Math.max(1, ...series.flatMap(r => lines.map(l => r[l.key]))));
  const f = frame(el, series, maxV);
  const x = i => f.L + (series.length === 1 ? f.pw / 2 : (i / (series.length - 1)) * f.pw);
  const y = v => f.T + f.ph - (v / maxV) * f.ph;
  const paths = lines.map(l => `<path d="${series.map((r, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(r[l.key]).toFixed(1)}`).join('')}" fill="none" stroke="${l.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`).join('');
  const last = series.length - 1;
  const ends = lines.map(l => `<circle cx="${x(last)}" cy="${y(series[last][l.key])}" r="4" fill="${l.color}" stroke="#fff" stroke-width="2"/>`).join('');
  el.innerHTML = `<svg width="100%" viewBox="0 0 ${f.W} ${f.H}" role="img" aria-label="Gráfica de ${lines.map(l => l.name).join(' y ')} por día" style="display:block">
    ${axes(f, series, x, y)}${paths}${ends}
    <line class="xh" x1="0" x2="0" y1="${f.T}" y2="${f.T + f.ph}" stroke="${C.axis}" stroke-width="1" visibility="hidden"/>
    ${lines.map(l => `<circle class="hd" data-k="${l.key}" r="4" fill="${l.color}" stroke="#fff" stroke-width="2" visibility="hidden"/>`).join('')}
    <rect x="${f.L}" y="${f.T}" width="${f.pw}" height="${f.ph}" fill="transparent" class="hit"/></svg>`;
  const svg = el.querySelector('svg'), xh = svg.querySelector('.xh');
  svg.querySelector('.hit').onmousemove = e => {
    const pt = svg.getBoundingClientRect(); const sx = (e.clientX - pt.left) * (f.W / pt.width);
    const i = Math.max(0, Math.min(last, Math.round(((sx - f.L) / f.pw) * last)));
    xh.setAttribute('x1', x(i)); xh.setAttribute('x2', x(i)); xh.setAttribute('visibility', 'visible');
    svg.querySelectorAll('.hd').forEach(c => { c.setAttribute('cx', x(i)); c.setAttribute('cy', y(series[i][c.dataset.k])); c.setAttribute('visibility', 'visible'); });
    showTip(`<b>${dayLabel(series[i].date)}</b><br>${lines.map(l => `<span style="display:inline-block;width:10px;height:3px;background:${l.color};vertical-align:middle;margin-right:6px"></span>${l.name}: <b>${fmt(series[i][l.key])}</b>`).join('<br>')}`, e.clientX, e.clientY);
  };
  svg.querySelector('.hit').onmouseleave = () => { hideTip(); xh.setAttribute('visibility', 'hidden'); svg.querySelectorAll('.hd').forEach(c => c.setAttribute('visibility', 'hidden')); };
}
function columnChart(el, series, s) {
  const maxV = niceMax(Math.max(1, ...series.map(r => r[s.key])));
  const f = frame(el, series, maxV);
  const band = f.pw / series.length, bw = Math.min(24, Math.max(2, band - 2));
  const x = i => f.L + band * i + band / 2;
  const y = v => f.T + f.ph - (v / maxV) * f.ph;
  const bars = series.map((r, i) => {
    const v = r[s.key]; if (!v) return '';
    const h = f.T + f.ph - y(v), rr = Math.min(4, bw / 2, h);
    const x0 = x(i) - bw / 2, y0 = y(v), yb = f.T + f.ph;
    return `<path d="M${x0},${yb}V${y0 + rr}Q${x0},${y0} ${x0 + rr},${y0}H${x0 + bw - rr}Q${x0 + bw},${y0} ${x0 + bw},${y0 + rr}V${yb}Z" fill="${s.color}"/>`;
  }).join('');
  const hits = series.map((r, i) => `<rect x="${f.L + band * i}" y="${f.T}" width="${band}" height="${f.ph}" fill="transparent" data-i="${i}"/>`).join('');
  el.innerHTML = `<svg width="100%" viewBox="0 0 ${f.W} ${f.H}" role="img" aria-label="Gráfica de ${s.name} por día" style="display:block">${axes(f, series, x, y)}${bars}${hits}</svg>`;
  el.querySelectorAll('[data-i]').forEach(h => {
    h.onmousemove = e => { const r = series[+h.dataset.i]; showTip(`<b>${dayLabel(r.date)}</b><br>${s.name}: <b>${fmt(r[s.key])}</b>`, e.clientX, e.clientY); };
    h.onmouseleave = hideTip;
  });
}

// ---------- Usuarios ----------
let admUserSearch = '', admUserPlan = '';
async function admUsers() {
  $('admBody').innerHTML = `
    <div class="row" style="margin-bottom:14px">
      <input id="auSearch" placeholder="Buscar por nombre, correo u organización" style="max-width:360px" value="${esc(admUserSearch)}">
      <select id="auPlan" style="width:auto">
        ${[['', 'Todos los planes'], ['free', 'Básico'], ['trial', 'Prueba Pro'], ['pro', 'Pro'], ['admin', 'Administradores']].map(([v, n]) => `<option value="${v}" ${v === admUserPlan ? 'selected' : ''}>${n}</option>`).join('')}
      </select>
      <div class="spacer"></div><button class="secondary" id="auCsv">⬇ Exportar CSV</button>
    </div>
    <div id="auList"><p class="muted">Cargando…</p></div>`;
  let t;
  $('auSearch').oninput = () => { clearTimeout(t); t = setTimeout(() => { admUserSearch = $('auSearch').value; loadUsers(); }, 300); };
  $('auPlan').onchange = () => { admUserPlan = $('auPlan').value; loadUsers(); };
  $('auCsv').onclick = () => {
    const rows = [['Nombre', 'Correo', 'Organización', 'Plan', 'Pro hasta', 'Renovación automática', 'Registro', 'Último acceso', 'Trivias', 'Partidas', 'Jugadores'],
      ...admUsersCache.map(u => [u.name, u.email, u.organization || '', planName(u), u.proUntil ? fmtDate(u.proUntil) : '', u.subscriptionActive ? 'Sí' : 'No', fmtDate(u.createdAt), fmtDate(u.lastLoginAt), u.quizzes, u.games, u.players])];
    downloadFile(`usuarios-${new Date().toISOString().slice(0, 10)}.csv`, '﻿' + rows.map(r => r.map(csvCell).join(',')).join('\r\n'), 'text/csv');
  };
  await loadUsers();
}
let admUsersCache = [];
const planName = u => ({ admin: 'Admin', pro: 'Pro', trial: 'Prueba Pro', free: 'Básico' }[u.plan.status]);
async function loadUsers() {
  const r = await API(`/admin/users?search=${encodeURIComponent(admUserSearch)}&plan=${admUserPlan}`);
  admUsersCache = r.users;
  if (!r.users.length) { $('auList').innerHTML = '<div class="empty">No hay usuarios con ese filtro.</div>'; return; }
  $('auList').innerHTML = `<p class="small muted">${r.users.length} usuario${r.users.length === 1 ? '' : 's'}</p><div class="tblwrap"><table class="tbl">
    <thead><tr><th>Usuario</th><th>Plan</th><th>Registro</th><th>Último acceso</th><th class="num">Trivias</th><th class="num">Partidas</th><th class="num">Jugadores</th><th></th></tr></thead>
    <tbody>${r.users.map(u => `<tr>
      <td><b>${esc(u.avatar)} ${esc(u.name)}</b><br><span class="small muted">${esc(u.email)}${u.organization ? ' · ' + esc(u.organization) : ''}</span>
        <br>${u.emailVerified ? '<span class="small" style="color:var(--ok);font-weight:700">✓ Correo confirmado</span>' : '<span class="small muted">Correo sin confirmar</span>'}</td>
      <td><span class="planbadge ${u.plan.status}">${planName(u)}</span>${u.plan.until && u.plan.status !== 'admin' ? `<br><span class="small muted">hasta ${fmtDate(u.plan.until)}${u.subscriptionActive ? ' · ↻' : ''}</span>` : ''}</td>
      <td>${fmtDate(u.createdAt)}</td><td>${fmtDate(u.lastLoginAt)}</td>
      <td class="num">${fmt(u.quizzes)}</td><td class="num">${fmt(u.games)}</td><td class="num">${fmt(u.players)}</td>
      <td style="white-space:nowrap">
        ${u.role === 'admin' ? '' : `<button class="secondary" data-act="grant" data-id="${u.id}" style="padding:6px 10px;font-size:12px">＋30 días Pro</button>
        ${u.plan.status === 'pro' || u.plan.status === 'trial' ? `<button class="link" data-act="revoke" data-id="${u.id}" style="font-size:12px">Quitar Pro</button>` : ''}`}
        <button class="link" data-act="reset" data-id="${u.id}" style="font-size:12px">Enviar liga de contraseña</button>
        ${u.emailVerified ? '' : `<button class="link" data-act="verify" data-id="${u.id}" style="font-size:12px">Marcar confirmado</button>`}
        ${u.id === me.user.id ? '' : `<button class="link" data-act="role" data-role="${u.role === 'admin' ? 'user' : 'admin'}" data-id="${u.id}" style="font-size:12px">${u.role === 'admin' ? 'Quitar admin' : 'Hacer admin'}</button>`}
      </td></tr>`).join('')}</tbody></table></div>`;
}
$('admBody').addEventListener('click', async e => {
  const b = e.target.closest('[data-act]'); if (!b || !$('auList')) return;
  const u = admUsersCache.find(x => String(x.id) === b.dataset.id); if (!u) return;
  let body;
  if (b.dataset.act === 'grant') {
    const d = prompt(`¿Cuántos días de Pro le regalas a ${u.name}?`, '30'); if (!d) return;
    body = { grantProDays: Number(d) };
  } else if (b.dataset.act === 'revoke') {
    if (!confirm(`¿Quitar Pro a ${u.name}? Pasará al plan Básico.`)) return;
    body = { revokePro: true };
  } else if (b.dataset.act === 'reset') {
    if (!confirm(`¿Enviar a ${u.email} un correo para crear una nueva contraseña?`)) return;
    body = { sendReset: true };
  } else if (b.dataset.act === 'verify') {
    body = { markVerified: true };
  } else if (b.dataset.act === 'role') {
    if (!confirm(b.dataset.role === 'admin' ? `¿Hacer administrador a ${u.name}? Verá todos los datos del sitio.` : `¿Quitar el rol de administrador a ${u.name}?`)) return;
    body = { role: b.dataset.role };
  } else return;
  try { await API('/admin/users/' + u.id, { method: 'PATCH', body }); toast(body.sendReset ? 'Correo enviado' : 'Usuario actualizado'); loadUsers(); } catch (err) { handleErr(err); }
});

// ---------- Pagos ----------
async function admPayments() {
  const { payments } = await API('/admin/payments');
  $('admBody').innerHTML = payments.length ? `<div class="tblwrap"><table class="tbl">
    <thead><tr><th>Fecha</th><th>Usuario</th><th class="num">Monto</th><th>Estado</th><th>Referencia</th></tr></thead>
    <tbody>${payments.map(p => `<tr><td>${fmtDateTime(p.created_at)}</td>
      <td>${p.email ? `<b>${esc(p.name)}</b><br><span class="small muted">${esc(p.email)}</span>` : `<span class="muted">Sin vincular</span><br><span class="small muted">${esc(p.payer_email || '')}</span>`}</td>
      <td class="num">${money(p.amount, p.currency)}</td><td>${payStatus(p.status)}</td><td class="small muted">${esc(p.order_id || p.execution_id || '')}</td></tr>`).join('')}</tbody></table></div>`
    : '<div class="empty">Todavía no hay pagos. Aparecerán aquí en cuanto alguien se suscriba con dLocal Go.</div>';
}

// ---------- Plantillas ----------
async function admTemplates() {
  const [{ templates: tpls }, mine] = await Promise.all([API('/admin/templates'), Store.all()]);
  $('admBody').innerHTML = `
    <div class="card" style="margin-bottom:18px">
      <h3 style="margin-top:0;color:var(--navy)">Publicar una de tus trivias como plantilla</h3>
      <p class="small muted" style="margin-top:0">Se publica una copia; tu trivia original sigue siendo tuya y la puedes seguir editando.</p>
      <div class="row">
        <select id="atQuiz" style="max-width:340px">${mine.map(q => `<option value="${q.id}">${esc(q.title)} (${q.completeCount} preguntas)</option>`).join('') || '<option value="">No tienes trivias</option>'}</select>
        <input id="atCat" placeholder="Categoría (ej. Agilidad)" style="max-width:200px" maxlength="60">
        <select id="atTier" style="width:auto"><option value="free">Para todos (Básico)</option><option value="pro">Solo Pro</option></select>
        <button id="atPub" ${mine.length ? '' : 'disabled'}>Publicar</button>
      </div>
    </div>
    <div class="tblwrap"><table class="tbl"><thead><tr><th>Plantilla</th><th>Categoría</th><th>Plan</th><th class="num">Preguntas</th><th></th></tr></thead>
    <tbody>${tpls.map(t => `<tr><td><b>${esc(t.title)}</b><br><span class="small muted">${esc(t.description || '')}</span></td><td>${esc(t.templateCategory || '')}</td>
      <td><span class="planbadge ${t.templateTier === 'pro' ? 'pro' : ''}">${t.templateTier === 'pro' ? 'Pro' : 'Básico'}</span></td><td class="num">${t.completeCount}</td>
      <td style="white-space:nowrap"><button class="link" data-tier="${t.templateTier === 'pro' ? 'free' : 'pro'}" data-tid="${t.id}" style="font-size:12px">${t.templateTier === 'pro' ? 'Abrir a todos' : 'Hacer solo Pro'}</button>
      <button class="link" data-unpub="${t.id}" style="font-size:12px;color:var(--bad)">Retirar</button></td></tr>`).join('')}</tbody></table></div>`;
  $('atPub').onclick = async () => {
    try { await API(`/admin/quizzes/${$('atQuiz').value}/publish`, { method: 'POST', body: { tier: $('atTier').value, category: $('atCat').value || 'General' } }); toast('Plantilla publicada'); admTemplates(); }
    catch (err) { handleErr(err); }
  };
  $('admBody').querySelectorAll('[data-tid]').forEach(b => b.onclick = async () => {
    await API(`/admin/quizzes/${b.dataset.tid}/publish`, { method: 'POST', body: { tier: b.dataset.tier } }); admTemplates();
  });
  $('admBody').querySelectorAll('[data-unpub]').forEach(b => b.onclick = async () => {
    if (!confirm('¿Retirar esta plantilla? Las copias que ya hicieron los usuarios no se borran.')) return;
    await API(`/admin/quizzes/${b.dataset.unpub}/publish`, { method: 'POST', body: { publish: false } }); admTemplates();
  });
}

// ---------- Precio y dLocal Go ----------
async function admSettings() {
  const r = await API('/admin/settings');
  const s = r.settings, d = r.dlocal;
  const planOk = s.dlocal_plan_id && s.dlocal_plan_env === d.env;
  $('admBody').innerHTML = `<div class="twocol">
    <div class="card">
      <h3 style="margin-top:0;color:var(--navy)">Precio del plan Pro</h3>
      <div class="row"><div style="flex:1"><label for="asPrice">Precio mensual (${s.currency})</label><input id="asPrice" type="number" min="10" step="1" value="${s.pro_price}"></div>
      <div style="flex:1"><label for="asTrial">Días de prueba Pro al registrarse</label><input id="asTrial" type="number" min="0" max="90" value="${s.trial_days}"></div></div>
      <p class="small muted">El nuevo precio aplica a las suscripciones nuevas. Si ya está creado el plan en dLocal Go, también se actualiza allá.</p>
      <div class="row"><div class="spacer"></div><button id="asSave">Guardar</button></div>
    </div>
    <div class="card">
      <h3 style="margin-top:0;color:var(--navy)">Cobros con dLocal Go</h3>
      <div class="kv"><span>Llaves de API</span>${d.configured ? (d.ok ? '<span class="status good">✓ Conectado</span>' : `<span class="status bad">✕ Error</span>`) : '<span class="status bad">Faltan</span>'}</div>
      <div class="kv"><span>Ambiente</span><b>${d.env === 'production' ? 'Producción (cobros reales)' : 'Sandbox (pruebas)'}</b></div>
      ${d.account ? `<div class="kv"><span>Cuenta</span><b>${esc(d.account)}</b></div>` : ''}
      <div class="kv"><span>Plan de suscripción</span>${planOk ? `<b>Creado (#${esc(s.dlocal_plan_id)})</b>` : '<span class="status">Sin crear</span>'}</div>
      ${d.error ? `<p class="small" style="color:var(--bad)">${esc(d.error)}</p>` : ''}
      ${d.source === 'env' ? '<p class="small muted">Las llaves vienen de las variables de entorno del servidor.</p>' : `
      <details ${d.configured ? '' : 'open'} style="margin-top:12px">
        <summary style="cursor:pointer;font-weight:700;color:var(--navy)">${d.configured ? 'Cambiar llaves' : 'Conectar mi cuenta de dLocal Go'}</summary>
        <p class="small muted">En dLocal Go entra a <b>Integraciones → Credenciales de API</b> (o <i>Connections → API</i>) y copia la <b>API Key</b> y la <b>Secret Key</b>. Se guardan cifradas y nunca se vuelven a mostrar.</p>
        <label for="dkEnv">Ambiente</label>
        <select id="dkEnv"><option value="sandbox" ${d.env !== 'production' ? 'selected' : ''}>Pruebas (sandbox) · dashboard-sbx.dlocalgo.com</option><option value="production" ${d.env === 'production' ? 'selected' : ''}>Producción (cobros reales) · dashboard.dlocalgo.com</option></select>
        <div style="margin-top:10px"><label for="dkKey">API Key</label><input id="dkKey" autocomplete="off" spellcheck="false"></div>
        <div style="margin-top:10px"><label for="dkSecret">Secret Key</label><input id="dkSecret" type="password" autocomplete="new-password" spellcheck="false"></div>
        <div class="row" style="margin-top:12px"><div class="spacer"></div><button id="dkSave">Probar y guardar llaves</button></div>
      </details>`}
      <div class="row" style="margin-top:12px">
        <button class="secondary" id="asPlan" ${d.configured ? '' : 'disabled'}>${planOk ? 'Actualizar plan en dLocal Go' : 'Crear plan en dLocal Go'}</button>
        <button class="secondary" id="asSync" ${planOk ? '' : 'disabled'}>Sincronizar pagos ahora</button>
      </div>
      <p class="small muted" style="margin-bottom:0">URL de notificaciones: <code>${esc(r.publicUrl)}/api/billing/dlocal/notify</code></p>
    </div></div>
    <div class="card" style="margin-top:18px">
      <h3 style="margin-top:0;color:var(--navy)">Correos de la app</h3>
      <div class="kv"><span>Envío de correos (confirmación, contraseña, bienvenida a Pro)</span>${r.mail.configured ? '<span class="status good">✓ Activo</span>' : '<span class="status bad">Sin configurar</span>'}</div>
    </div>`;
  $('dkSave') && ($('dkSave').onclick = async () => {
    $('dkSave').disabled = true; $('dkSave').textContent = 'Probando…';
    try {
      await API('/admin/dlocal/keys', { method: 'PUT', body: { apiKey: $('dkKey').value, secretKey: $('dkSecret').value, env: $('dkEnv').value } });
      toast('¡Conectado con dLocal Go! Ahora crea el plan.', 4500); admSettings();
    } catch (err) { handleErr(err); $('dkSave').disabled = false; $('dkSave').textContent = 'Probar y guardar llaves'; }
  });
  $('asSave').onclick = async () => {
    try {
      const res = await API('/admin/settings', { method: 'PUT', body: { pro_price: Number($('asPrice').value), trial_days: Number($('asTrial').value) } });
      toast('Configuración guardada'); if (res.warning) alert(res.warning); await loadMe();
    } catch (err) { handleErr(err); }
  };
  $('asPlan').onclick = async () => {
    $('asPlan').disabled = true;
    try { await API('/admin/dlocal/plan', { method: 'POST' }); toast('Plan listo en dLocal Go'); admSettings(); }
    catch (err) { handleErr(err); $('asPlan').disabled = false; }
  };
  $('asSync').onclick = async () => {
    const res = await API('/admin/dlocal/sync', { method: 'POST' });
    toast(res.ok ? `Sincronizado: ${res.subscriptions} suscripciones, ${res.newPayments} pagos nuevos` : 'No se pudo sincronizar: ' + (res.error || res.reason), 4500);
  };
}
