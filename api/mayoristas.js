// api/mayoristas.js — Formulario de mayoristas / talleres.
// POST {nombre, empresa, rubro, provincia, volumen, productos, whatsapp, email}
// Guarda cada consulta en KV (lista "may:leads") y responde ok. La web después abre WhatsApp con el resumen.
import { kv, kvReady, EMAIL_RE, clean } from './_kv.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  if (!kvReady()) return res.status(500).json({ error: 'KV no configurado' });
  try {
    const b = req.body || {};
    const lead = {
      at: new Date().toISOString(),
      nombre: clean(b.nombre, 80), empresa: clean(b.empresa, 100), rubro: clean(b.rubro, 60),
      provincia: clean(b.provincia, 60), volumen: clean(b.volumen, 60),
      productos: clean(b.productos, 800), whatsapp: clean(b.whatsapp, 40), email: clean(b.email, 120)
    };
    if (!lead.nombre || !lead.whatsapp) return res.status(400).json({ error: 'Faltan nombre o WhatsApp' });
    if (lead.email && !EMAIL_RE.test(lead.email)) return res.status(400).json({ error: 'Email inválido' });
    await kv(['LPUSH', 'may:leads', JSON.stringify(lead)]);
    await kv(['LTRIM', 'may:leads', '0', '999']);
    return res.status(200).json({ ok: true });
  } catch (e) {
    return res.status(500).json({ error: 'No se pudo guardar' });
  }
}
