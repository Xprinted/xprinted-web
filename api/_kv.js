// api/_kv.js — helpers compartidos para la base Upstash KV (los archivos con "_" no son endpoints).
const KV_URL = process.env.KV_REST_API_URL;
const KV_TOKEN = process.env.KV_REST_API_TOKEN;

export const kvReady = () => !!(KV_URL && KV_TOKEN);

// Ejecuta un comando Redis: kv(['LPUSH','clave','valor'])
export async function kv(cmd) {
  const r = await fetch(KV_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${KV_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(cmd)
  });
  if (!r.ok) throw new Error('KV ' + r.status);
  const d = await r.json();
  return d.result;
}

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function clean(v, max = 300) {
  return String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
}
