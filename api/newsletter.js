// api/newsletter.js — Suscripción a ofertas y novedades de XPRINTED.
// POST {email}  → guarda el email en KV (set "nl:emails" + datos en hash "nl:meta").
// GET  ?unsub=1&email= → da de baja.
// Los suscriptos se ven en la consola de Upstash (clave nl:emails).
import { kv, kvReady, EMAIL_RE, clean } from './_kv.js';

export default async function handler(req, res) {
  if (!kvReady()) return res.status(500).json({ error: 'KV no configurado' });

  if (req.method === 'GET' && req.query.unsub === '1') {
    const email = clean(req.query.email, 120).toLowerCase();
    if (EMAIL_RE.test(email)) { await kv(['SREM', 'nl:emails', email]); await kv(['HDEL', 'nl:meta', email]); }
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.status(200).send('<body style="background:#0A0A0A;color:#F0F0EE;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;"><div style="text-align:center;"><h2>Listo ✔</h2><p style="color:#9a9a9c;">Te dimos de baja de las novedades de XPRINTED.<br><a href="/" style="color:#E0A94A;">Volver a XPRINTED</a></p></div></body>');
  }

  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  try {
    const email = clean((req.body || {}).email, 120).toLowerCase();
    const page = clean((req.body || {}).page, 80);
    if (!EMAIL_RE.test(email)) return res.status(400).json({ error: 'Email inválido' });
    const added = await kv(['SADD', 'nl:emails', email]);
    if (added) await kv(['HSET', 'nl:meta', email, JSON.stringify({ at: new Date().toISOString(), page })]);
    return res.status(200).json({ ok: true, nuevo: !!added });
  } catch (e) {
    return res.status(500).json({ error: 'No se pudo guardar' });
  }
}
