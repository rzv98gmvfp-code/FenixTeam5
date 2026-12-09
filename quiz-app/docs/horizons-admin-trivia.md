# Instrucción para Hostinger Horizons: sección "Trivia en Vivo" en el panel de Dojo Evolve

Pega este texto en el editor de Hostinger Horizons de dojoevolve.com (o pídeme que lo envíe cuando la cuenta tenga créditos de IA).

---

Agrega una nueva sección de administración llamada "Trivia en Vivo" en el panel /admin. No cambies nada más del sitio.

1. Menú lateral del admin: dentro del grupo "Contenido y comunidad" agrega el elemento { path: '/admin/trivia', label: 'Trivia en Vivo', icon: Gamepad2 (lucide-react) } después de "Comunidad". Agrega también '/admin/trivia' a la lista nav_order de la configuración, justo después de '/admin/comunidad'.

2. Ruta nueva /admin/trivia, protegida igual que las demás páginas /admin (solo administradores), usando el mismo layout, tipografía y estilo de tarjetas del resto del panel.

Contenido de la página:
- Título "Trivia en Vivo" y texto: "Trivias en vivo para capacitaciones y eventos: los participantes entran con un código o QR desde su celular."
- Fila de botones (enlaces que abren en pestaña nueva, target _blank, rel noopener):
  • "Abrir panel de Trivia" → https://incognito.dojoevolve.com/host
  • "Administración de Trivia" → https://incognito.dojoevolve.com/host#admin
  • "Página para jugadores" → https://incognito.dojoevolve.com/
  • Un botón "Copiar liga para jugadores" que copia https://incognito.dojoevolve.com/ al portapapeles y muestra un aviso "Liga copiada".

- Sección "Métricas (últimos 30 días)": al cargar la página haz
  fetch('https://incognito.dojoevolve.com/api/admin/stats?days=30', { credentials: 'include' })
  Esta API es externa (no uses el backend de Horizons para esto). Si responde 401 o 403, muestra una tarjeta: "Para ver las métricas, inicia sesión en Trivia con tu cuenta de administrador" con un botón "Iniciar sesión en Trivia" que abre https://incognito.dojoevolve.com/login?next=%2Fhost%23admin en pestaña nueva, y un botón "Ya inicié sesión, actualizar" que vuelve a consultar. Si hay otro error, muestra "No se pudieron cargar las métricas" con botón para reintentar. Mientras carga, muestra esqueletos.
  Si responde bien, el JSON tiene esta forma: { users: { total, free, trial, pro, admins, newN, active7 }, subscriptions: { active, newN, cancelledN }, logins: { uniqueN }, games: { n, playersN, total, playersTotal }, revenue: { month, total, currency }, series: [{ date, signups, subscriptions, logins, games }] }.
  Muestra tarjetas de indicadores (número grande y etiqueta): "Usuarios registrados" (users.total, con subtítulo "+{users.newN} en 30 días"), "Plan Básico (gratis)" (users.free), "Prueba de Pro" (users.trial), "Plan Pro" (users.pro), "Suscripciones activas" (subscriptions.active), "Nuevas suscripciones" (subscriptions.newN), "Ingresos del mes" (revenue.month con formato $ y revenue.currency), "Partidas jugadas" (games.n, subtítulo "{games.playersN} jugadores").
  Debajo, una tabla compacta "Actividad de los últimos 7 días" con las últimas 7 filas de series (Fecha en formato corto en español, Registros, Suscripciones, Anfitriones activos = logins, Partidas).
  Y un enlace "Ver todo en Trivia →" a https://incognito.dojoevolve.com/host#admin.

Textos en español de México. Usa los colores de marca ya existentes del sitio.

---

## Opción sin asistente (editar el código a mano en Horizons)

1. Crea el archivo `src/pages/admin/AdminTriviaPage.jsx` con el contenido de `docs/horizons/AdminTriviaPage.jsx`.
2. En el archivo de rutas (normalmente `src/App.jsx`), junto a las demás rutas `/admin/...` y dentro de la misma protección de administrador:
   ```jsx
   import AdminTriviaPage from '@/pages/admin/AdminTriviaPage';
   // ...
   <Route path="/admin/trivia" element={<AdminTriviaPage />} />
   ```
   (Si las rutas de admin están anidadas bajo `/admin`, usa `path="trivia"`.)
3. En el menú del admin (el archivo que define los grupos "Contenido y comunidad", etc.), después de Comunidad:
   ```jsx
   import { Gamepad2 } from 'lucide-react';
   { path: '/admin/trivia', label: 'Trivia en Vivo', icon: Gamepad2 },
   ```
   y agrega `'/admin/trivia'` a `nav_order` después de `'/admin/comunidad'`.
4. Guarda **sin publicar**: así queda como borrador.
