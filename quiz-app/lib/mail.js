// Envío de correos con la Mail API de Hostinger (https://docs.hostinger.com/emails/mail-api).
// Variables: MAIL_API_TOKEN, MAIL_MAILBOX_ID (resourceId del buzón) y MAIL_FROM_NAME.
const TOKEN = process.env.MAIL_API_TOKEN || '';
const MAILBOX = process.env.MAIL_MAILBOX_ID || '';
// El nombre anterior de la app se reemplaza aunque siga en la variable de entorno
const FROM_NAME = (process.env.MAIL_FROM_NAME || 'Incognito · Dojo Evolve').replace(/Incognito/gi, 'Incognito');
const configured = () => !!(TOKEN && MAILBOX);

async function send({ to, subject, html, text }) {
  if (!configured()) {
    console.warn(`[mail] sin configurar; no se envió "${subject}" a ${to}`);
    return { ok: false, reason: 'not_configured' };
  }
  const res = await fetch(`https://api.mail.hostinger.com/api/v1/mailboxes/${encodeURIComponent(MAILBOX)}/send`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ to: [to], displayName: FROM_NAME, subject, html, text }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    console.error(`[mail] error ${res.status} al enviar "${subject}": ${body.slice(0, 200)}`);
    return { ok: false, status: res.status };
  }
  return { ok: true };
}

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Plantilla con la marca: logo, título, texto, botón y pie
function layout({ base, title, intro, button, url, outro }) {
  const html = `<!DOCTYPE html><html lang="es"><body style="margin:0;padding:0;background:#F4F4F4;font-family:Plus Jakarta Sans,Arial,Helvetica,sans-serif;color:#404040">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F4F4F4;padding:28px 12px"><tr><td align="center">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:16px;overflow:hidden">
      <tr><td style="background:#0B1628;padding:22px 28px">
        <img src="${base}/img/logo_dojo_blanco.png" alt="Dojo Evolve" height="44" style="display:block;height:44px">
      </td></tr>
      <tr><td style="height:5px;background:#F57400;font-size:0;line-height:0">&nbsp;</td></tr>
      <tr><td style="padding:30px 28px 8px">
        <h1 style="margin:0 0 14px;font-size:24px;line-height:1.25;color:#0B1628">${esc(title)}</h1>
        <p style="margin:0 0 22px;font-size:16px;line-height:1.55">${intro}</p>
        ${button ? `<table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="background:#F57400;border-radius:10px">
          <a href="${esc(url)}" style="display:inline-block;padding:14px 26px;color:#ffffff;font-weight:700;font-size:16px;text-decoration:none">${esc(button)}</a>
        </td></tr></table>
        <p style="margin:18px 0 0;font-size:13px;color:#6E7480;line-height:1.5">Si el botón no funciona, copia esta liga en tu navegador:<br><a href="${esc(url)}" style="color:#D9581C;word-break:break-all">${esc(url)}</a></p>` : ''}
        ${outro ? `<p style="margin:22px 0 0;font-size:14px;line-height:1.55;color:#6E7480">${outro}</p>` : ''}
      </td></tr>
      <tr><td style="padding:26px 28px 28px;font-size:12px;color:#6E7480;border-top:1px solid #E3E5EA">
        Incognito · Dojo Evolve<br><a href="${base}" style="color:#D9581C">${esc(base.replace(/^https?:\/\//, ''))}</a>
      </td></tr>
    </table>
  </td></tr></table></body></html>`;
  const text = `${title}\n\n${intro.replace(/<[^>]+>/g, '')}\n\n${url ? `${button}: ${url}\n\n` : ''}${outro ? outro.replace(/<[^>]+>/g, '') + '\n\n' : ''}Incognito · Dojo Evolve\n${base}`;
  return { html, text };
}

const templates = {
  verify: (base, user, url, trialDays) => ({
    subject: 'Confirma tu correo · Incognito',
    ...layout({
      base, title: `¡Bienvenido, ${user.name.split(' ')[0]}!`,
      intro: `Gracias por crear tu cuenta en Incognito. Confirma tu correo para proteger tu cuenta y poder recuperar tu contraseña cuando lo necesites.${trialDays > 0 ? ` Además, tienes <b>${trialDays} días de Pro gratis</b> para probar todo.` : ''}`,
      button: 'Confirmar mi correo', url,
      outro: 'Si tú no creaste esta cuenta, ignora este mensaje.',
    }),
  }),
  reset: (base, user, url) => ({
    subject: 'Restablece tu contraseña · Incognito',
    ...layout({
      base, title: 'Restablece tu contraseña',
      intro: `Hola ${esc(user.name.split(' ')[0])}, recibimos una solicitud para cambiar la contraseña de tu cuenta. La liga funciona durante <b>1 hora</b> y solo una vez.`,
      button: 'Crear nueva contraseña', url,
      outro: 'Si tú no lo pediste, ignora este mensaje: tu contraseña no cambiará.',
    }),
  }),
  proWelcome: (base, user, until) => ({
    subject: '¡Ya tienes el plan Pro! · Incognito',
    ...layout({
      base, title: '¡Bienvenido a Pro! 🎉',
      intro: `Hola ${esc(user.name.split(' ')[0])}, recibimos tu pago y tu plan Pro ya está activo${until ? ` hasta el <b>${new Date(until).toLocaleDateString('es-MX', { day: 'numeric', month: 'long', year: 'numeric' })}</b>` : ''}. Se renovará automáticamente cada mes; puedes cancelar cuando quieras desde tu panel.`,
      button: 'Ir a mis trivias', url: `${base}/host`,
      outro: 'Ahora puedes importar desde Excel, usar imágenes, jugar con hasta 150 personas y ver el análisis de cada partida.',
    }),
  }),
};

module.exports = { send, templates, configured };
