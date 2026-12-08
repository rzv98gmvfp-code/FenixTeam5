# Trivia en Vivo 🎯

Juego de preguntas en tiempo real: el anfitrión proyecta la pantalla, los participantes se unen
desde su celular **escaneando un código QR o abriendo una liga**, contestan preguntas de
**4 opciones** y se lleva un **marcador acumulado** hasta conocer al ganador.

## Cómo usarla

```bash
cd quiz-app
npm install
npm start
```

1. Abre `http://localhost:4000/host` en la computadora que vas a proyectar.
2. Edita las preguntas (vienen 10 de ejemplo), elige **5 o 10 preguntas** y los segundos por pregunta.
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
