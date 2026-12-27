// api/_ml.js — token de Mercado Libre compartido (renueva solo si está por vencer).
const KV_URL = process.env.KV_REST_API_URL;
const KV_TOKEN = process.env.KV_REST_API_TOKEN;

async function kvGet(key) {
  const r = await fetch(`${KV_URL}/get/${encodeURIComponent(key)}`, { headers: { Authorization: `Bearer ${KV_TOKEN}` } });
  if (!r.ok) throw new Error('KV get ' + r.status);
  const d = await r.json();
  if (!d.result) return null;
  try { return JSON.parse(d.result); } catch { return null; }
}
async function kvSet(key, value) {
  await fetch(`${KV_URL}/set/${encodeURIComponent(key)}`, {
    method: 'POST', headers: { Authorization: `Bearer ${KV_TOKEN}`, 'Content-Type': 'application/json' }, body: JSON.stringify(value)
  });
}

export async function getToken() {
  const token = await kvGet('ml_token');
  if (!token || !token.refresh_token) throw new Error('NO_TOKEN');
  if (token.expires_at && Date.now() < token.expires_at - 5 * 60 * 1000) return token.access_token;
  const r = await fetch('https://api.mercadolibre.com/oauth/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams({ grant_type: 'refresh_token', client_id: process.env.ML_CLIENT_ID, client_secret: process.env.ML_CLIENT_SECRET, refresh_token: token.refresh_token })
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.access_token) throw new Error('REFRESH_FAILED');
  await kvSet('ml_token', { access_token: d.access_token, refresh_token: d.refresh_token || token.refresh_token, user_id: d.user_id || token.user_id, expires_at: Date.now() + d.expires_in * 1000 });
  return d.access_token;
}

export async function mlGet(path, token) {
  const r = await fetch(`https://api.mercadolibre.com${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!r.ok) return null;
  try { return await r.json(); } catch { return null; }
}

export function slugify(t) {
  return String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/-\s*xprinted.*$/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
}
export const productPath = (p) => `/p/${slugify(p.title)}-${String(p.id).toLowerCase()}`;
