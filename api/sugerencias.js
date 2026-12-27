// api/sugerencias.js — "¿Qué producto no encontraste?" y "¿Qué te gustaría que tenga la web?"
// POST {tipo:'producto'|'web', texto, contacto, busqueda, page}
// Se guardan en KV: lista "sug:productos" y lista "sug:web" (se ven en la consola de Upstash).
import { kv, kvReady, clean } from './_kv.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  if (!kvReady()) return res.status(500).json({ error: 'KV no configurado' });
  try {
    const b = req.body || {};
    const tipo = b.tipo === 'web' ? 'web' : 'producto';
    const texto = clean(b.texto, 600);
    if (texto.length < 3) return res.status(400).json({ error: 'Escribí un poco más' });
    const item = { at: new Date().toISOString(), texto, contacto: clean(b.contacto, 120), busqueda: clean(b.busqueda, 120), page: clean(b.page, 120) };
    const key = tipo === 'web' ? 'sug:web' : 'sug:productos';
    await kv(['LPUSH', key, JSON.stringify(item)]);
    await kv(['LTRIM', key, '0', '1999']);
    return res.status(200).json({ ok: true });
  } catch (e) {
    return res.status(500).json({ error: 'No se pudo guardar' });
  }
}
