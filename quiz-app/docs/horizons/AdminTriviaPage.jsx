// Página /admin/trivia para el panel de Dojo Evolve (Hostinger Horizons).
// Archivo sugerido: src/pages/admin/AdminTriviaPage.jsx
// Stack de Horizons: React + React Router + Tailwind + lucide-react.
import React, { useCallback, useEffect, useState } from 'react';
import { Gamepad2, ExternalLink, Copy, RefreshCw, LogIn } from 'lucide-react';

const TRIVIA = 'https://incognito.dojoevolve.com';

const Btn = ({ href, onClick, children, primary }) => {
  const cls = `inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition ${
    primary ? 'bg-primary text-primary-foreground hover:opacity-90' : 'border border-border bg-background hover:bg-muted'
  }`;
  return href ? (
    <a href={href} target="_blank" rel="noopener noreferrer" className={cls}>{children}</a>
  ) : (
    <button type="button" onClick={onClick} className={cls}>{children}</button>
  );
};

const Kpi = ({ label, value, sub }) => (
  <div className="rounded-xl border border-border bg-card p-4">
    <div className="text-2xl font-bold">{value}</div>
    <div className="text-sm text-muted-foreground">{label}</div>
    {sub && <div className="mt-1 text-xs text-muted-foreground">{sub}</div>}
  </div>
);

const fmtDate = (d) =>
  new Date(d + (String(d).length === 10 ? 'T12:00:00' : '')).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' });

export default function AdminTriviaPage() {
  const [state, setState] = useState({ status: 'loading', data: null });
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    setState({ status: 'loading', data: null });
    try {
      const r = await fetch(`${TRIVIA}/api/admin/stats?days=30`, { credentials: 'include' });
      if (r.status === 401 || r.status === 403) return setState({ status: 'auth', data: null });
      if (!r.ok) throw new Error(String(r.status));
      setState({ status: 'ok', data: await r.json() });
    } catch {
      setState({ status: 'error', data: null });
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const copy = async () => {
    try { await navigator.clipboard.writeText(`${TRIVIA}/`); } catch { /* sin portapapeles */ }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const d = state.data;
  const money = (n) =>
    new Intl.NumberFormat('es-MX', { style: 'currency', currency: d?.revenue?.currency || 'MXN' }).format(n || 0);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold"><Gamepad2 className="h-6 w-6" /> Trivia en Vivo</h1>
        <p className="mt-1 text-muted-foreground">
          Trivias en vivo para capacitaciones y eventos: los participantes entran con un código o QR desde su celular.
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        <Btn primary href={`${TRIVIA}/host`}><ExternalLink className="h-4 w-4" /> Abrir panel de Trivia</Btn>
        <Btn href={`${TRIVIA}/host#admin`}><ExternalLink className="h-4 w-4" /> Administración de Trivia</Btn>
        <Btn href={`${TRIVIA}/`}><ExternalLink className="h-4 w-4" /> Página para jugadores</Btn>
        <Btn onClick={copy}><Copy className="h-4 w-4" /> {copied ? 'Liga copiada' : 'Copiar liga para jugadores'}</Btn>
      </div>

      <section className="space-y-4">
        <h2 className="text-lg font-semibold">Métricas (últimos 30 días)</h2>

        {state.status === 'loading' && (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {Array.from({ length: 8 }).map((_, i) => <div key={i} className="h-24 animate-pulse rounded-xl bg-muted" />)}
          </div>
        )}

        {state.status === 'auth' && (
          <div className="rounded-xl border border-border bg-card p-5">
            <p className="mb-3">Para ver las métricas, inicia sesión en Trivia con tu cuenta de administrador.</p>
            <div className="flex flex-wrap gap-2">
              <Btn primary href={`${TRIVIA}/login?next=%2Fhost%23admin`}><LogIn className="h-4 w-4" /> Iniciar sesión en Trivia</Btn>
              <Btn onClick={load}><RefreshCw className="h-4 w-4" /> Ya inicié sesión, actualizar</Btn>
            </div>
          </div>
        )}

        {state.status === 'error' && (
          <div className="rounded-xl border border-border bg-card p-5">
            <p className="mb-3">No se pudieron cargar las métricas.</p>
            <Btn onClick={load}><RefreshCw className="h-4 w-4" /> Reintentar</Btn>
          </div>
        )}

        {state.status === 'ok' && d && (
          <>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <Kpi label="Usuarios registrados" value={d.users.total} sub={`+${d.users.newN} en 30 días`} />
              <Kpi label="Plan Básico (gratis)" value={d.users.free} />
              <Kpi label="Prueba de Pro" value={d.users.trial} />
              <Kpi label="Plan Pro" value={d.users.pro} />
              <Kpi label="Suscripciones activas" value={d.subscriptions.active} />
              <Kpi label="Nuevas suscripciones" value={d.subscriptions.newN} />
              <Kpi label="Ingresos del mes" value={money(d.revenue.month)} />
              <Kpi label="Partidas jugadas" value={d.games.n} sub={`${d.games.playersN} jugadores`} />
            </div>

            <div className="overflow-x-auto rounded-xl border border-border bg-card">
              <div className="px-4 pt-4 font-semibold">Actividad de los últimos 7 días</div>
              <table className="mt-2 w-full text-sm">
                <thead className="text-left text-muted-foreground">
                  <tr><th className="px-4 py-2">Fecha</th><th className="px-4 py-2">Registros</th><th className="px-4 py-2">Suscripciones</th><th className="px-4 py-2">Anfitriones activos</th><th className="px-4 py-2">Partidas</th></tr>
                </thead>
                <tbody>
                  {(d.series || []).slice(-7).map((r) => (
                    <tr key={r.date} className="border-t border-border">
                      <td className="px-4 py-2">{fmtDate(r.date)}</td><td className="px-4 py-2">{r.signups}</td>
                      <td className="px-4 py-2">{r.subscriptions}</td><td className="px-4 py-2">{r.logins}</td>
                      <td className="px-4 py-2">{r.games}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <a href={`${TRIVIA}/host#admin`} target="_blank" rel="noopener noreferrer" className="inline-block text-sm font-medium text-primary hover:underline">
              Ver todo en Trivia →
            </a>
          </>
        )}
      </section>
    </div>
  );
}
