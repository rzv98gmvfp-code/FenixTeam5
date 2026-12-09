// Cifrado de secretos guardados en la base de datos (AES-256-GCM).
// La llave sale de APP_SECRET (variable de entorno); nunca se guarda junto a los datos.
const crypto = require('crypto');

function key() {
  const base = process.env.APP_SECRET || process.env.DB_PASSWORD || '';
  if (!base) throw new Error('Falta APP_SECRET para cifrar secretos.');
  return crypto.createHash('sha256').update('trivia-secrets:' + base).digest();
}
function encrypt(plain) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const enc = Buffer.concat([c.update(String(plain), 'utf8'), c.final()]);
  return ['v1', iv.toString('base64'), c.getAuthTag().toString('base64'), enc.toString('base64')].join(':');
}
function decrypt(stored) {
  const [v, iv, tag, enc] = String(stored || '').split(':');
  if (v !== 'v1') return '';
  const d = crypto.createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64'));
  d.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([d.update(Buffer.from(enc, 'base64')), d.final()]).toString('utf8');
}
module.exports = { encrypt, decrypt };
