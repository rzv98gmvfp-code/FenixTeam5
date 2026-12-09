# Incognito · Dojo Evolve 🎯

Juego de preguntas en tiempo real con la identidad de Dojo Evolve: el anfitrión proyecta la pantalla, los
participantes se unen desde su celular **escaneando un código QR o abriendo una liga**, contestan preguntas de
**4 opciones** y se lleva un **marcador acumulado** hasta conocer al ganador.

Publicada en: https://incognito.dojoevolve.com/host

## Actividades en vivo (sin puntaje)

En el editor, cada elemento puede ser una **pregunta de trivia** (con puntos) o una **actividad**. Se mezclan en la
misma sesión y los participantes pueden entrar aunque ya haya empezado, mientras esté abierta una actividad.

| Actividad | Qué hace | Reglas |
|---|---|---|
| ☁️ Nube de palabras | Respuestas breves que se agrupan por frecuencia en vivo | Ignora mayúsculas y espacios sobrantes («Agile», «agile» y « agile » cuentan 3). Hasta 3 por persona. El facilitador puede ocultar entradas. |
| 🗳️ Votación | Voto de opción única | Un voto por participante. 2 a 6 opciones. |
| 🏅 Ranking | Orden de prioridades | Hay que ordenar todas las opciones; se muestra la posición promedio. |
| 💯 100 puntos | Reparto de puntos | Exactamente 100 puntos enteros no negativos (rechaza 99 o 101); suma los puntos de cada opción. |
| 💬 Respuesta abierta | Respuestas de texto | Hasta 3 por persona, sin nombre. El facilitador puede ocultarlas. |
| 🙋 Q&A | Cola de preguntas anónimas | Las pendientes solo las ve el facilitador; al aprobarlas se proyectan sin nombre y se pueden marcar como respondidas. |

**Moderación:** el botón «🛡 Moderar» de la pantalla del anfitrión abre `/moderar` en otra ventana (para la laptop o el
celular del facilitador, no para el proyector). Los resultados de cada actividad quedan en el Historial.

Pruebas: `npm test` (criterios de aceptación) y `node test/e2e-flow.js` (flujo completo por sockets; requiere
`npm install --no-save socket.io-client@4`).

## Novedades

- **Mis trivias**: crea, edita, duplica, exporta y elimina tantas trivias como quieras (se guardan en el navegador
  del anfitrión, con respaldo descargable).
- **Importar desde Excel (.xlsx) o CSV**: descarga la plantilla desde el panel, llénala y súbela.
  Columnas: Pregunta, Opción A–D, Correcta (A–D, 1–4 o el texto), Segundos (opcional), Imagen (URL opcional).
- **Imágenes** en las preguntas (se reducen automáticamente para que carguen rápido en los celulares).
- **Tiempo por pregunta** opcional y orden aleatorio.
- **Música y efectos de sonido** generados en el navegador (sala de espera, cuenta regresiva, revelación,
  aciertos/errores, fanfarria final). Botón de silencio y tecla **M**.
- **Mejor experiencia**: avatares, tiempo de lectura antes de ver las opciones, temporizador circular,
  flechas de subida/bajada en el marcador, distancia al jugador de adelante, revelación del podio con confeti,
  descarga de resultados en CSV, atajos de teclado (Espacio avanza, F pantalla completa).

## Cuentas, planes y administración

Los anfitriones crean una cuenta en `/login`; los jugadores siguen entrando sin cuenta, solo con el código o el QR.

| | Básico (gratis) | Pro ($100 MXN/mes, editable) |
|---|---|---|
| Trivias guardadas | 3 | 200 |
| Preguntas por trivia | 10 | 100 |
| Jugadores por partida | 15 | 150 |
| Plantillas prehechas | básicas | todas |
| Importar Excel/CSV, imágenes, tiempo por pregunta | — | ✓ |
| Historial | últimas 5 partidas | completo, con análisis por pregunta |
| Descargar resultados | — | ✓ |

- Al registrarse, cada cuenta recibe **14 días de Pro de prueba** (configurable).
- Secciones del anfitrión: **Mis trivias, Plantillas, Historial, Plan Pro y Perfil**.
- **Administración** (solo para los correos en `ADMIN_EMAILS`): usuarios por plan, registros y suscripciones por día, ingresos, partidas; buscar usuarios, regalar o quitar Pro, nombrar administradores; pagos; publicar plantillas; precio y conexión con dLocal Go.
- **Cobro con dLocal Go**: suscripción mensual. El administrador crea el plan desde *Administración → Precio y dLocal Go*. Los pagos se confirman con la notificación firmada de dLocal Go y con una sincronización periódica.

### Variables de entorno

| Variable | Para qué |
|---|---|
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` | Base de datos MySQL/MariaDB (las tablas se crean solas) |
| `ADMIN_EMAILS` | Correos de administradores, separados por comas |
| `PUBLIC_URL` | URL pública del sitio (para el QR y las ligas de pago) |
| `DLOCAL_API_KEY`, `DLOCAL_SECRET_KEY` | Llaves de dLocal Go (Conexiones → API) |
| `DLOCAL_ENV` | `sandbox` para pruebas o `production` para cobros reales |
| `APP_SECRET` | Llave para cifrar las llaves de dLocal Go guardadas desde el panel |
| `MAIL_API_TOKEN`, `MAIL_MAILBOX_ID`, `MAIL_FROM_NAME` | Envío de correos con la Mail API de Hostinger (confirmación de correo, recuperar contraseña, bienvenida a Pro) |

Las llaves de dLocal Go también se pueden capturar en *Administración → Precio y dLocal Go*: se prueban contra dLocal Go y se guardan cifradas.

## Cómo usarla

```bash
cd quiz-app
npm install
npm start
```

1. Abre `http://localhost:4000/host` en la computadora que vas a proyectar.
2. En **Mis trivias** elige una (vienen 2 de ejemplo), créala desde cero o impórtala de Excel, y pulsa **Jugar**: elige 5, 10 o todas las preguntas.
3. Pulsa **Crear partida**: aparece el código QR, la liga y un código de 6 dígitos.
4. Los jugadores escanean el QR (o abren la liga, o entran a `/` y escriben el código) y ponen su nombre.
5. Pulsa **Comenzar**. Cada pregunta avanza paso a paso:
   - **Pregunta** con temporizador → se cierra sola cuando todos contestan o se acaba el tiempo
     (o con el botón *Cerrar pregunta*).
   - **Resultados**: cuántos eligieron cada opción y cuál era la correcta.
   - **Marcador** acumulado → *Siguiente pregunta*.
6. Al final se muestra el **podio** con el ganador. Cada jugador ve su lugar en su celular.

## Puntuación

- Respuesta correcta: de **1000** (inmediata) a **500** puntos (al último segundo).
- **Racha**: +50 puntos por cada acierto seguido a partir del segundo (máximo +250).
- Respuesta incorrecta o sin contestar: 0 puntos y se pierde la racha.

## Para que se unan desde otros celulares

Los celulares deben poder llegar al servidor:

- **Misma red Wi‑Fi**: abre el anfitrión con la IP de tu computadora, p. ej. `http://192.168.1.20:4000/host`
  (el QR usa la dirección con la que abriste la página).
- **Por internet**: publica la app en un servicio como Render, Railway o Fly.io (`npm start`), o usa un túnel
  (`npx localtunnel --port 4000`, ngrok, Cloudflare Tunnel). Si el QR sale con la dirección equivocada,
  define `PUBLIC_URL`, p. ej. `PUBLIC_URL=https://mi-trivia.onrender.com npm start`.

## Detalles

- Si un jugador recarga la página o pierde la señal, vuelve a entrar automáticamente con su puntaje.
- Si el anfitrión recarga, la partida continúa (misma pestaña).
- El anfitrión puede sacar jugadores en la sala de espera.
- Las preguntas editadas se guardan en el navegador del anfitrión.
- Las partidas viven en memoria del servidor (se borran tras 6 horas o al reiniciar).

Tecnología: Node.js, Express, Socket.IO y `qrcode`; el frontend es HTML/CSS/JS sin frameworks.
