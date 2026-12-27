// api/ml-compat.js — Compatibilidad de cada publicación, sacada de SU PROPIA descripción en Mercado Libre.
// Es el dato que XPRINTED ya verificó al publicar: la línea "- Compatibilidad: ..." (o el bloque "Compatible con:").
// Devuelve { at, items: { MLA…: { c: "texto de compatibilidad", no: "texto de NO compatibles" } } }
import { getToken, mlGet } from './_ml.js';

const KV_URL = process.env.KV_REST_API_URL;
const KV_TOKEN = process.env.KV_REST_API_TOKEN;
async function kvGet(key) {
  try {
    const r = await fetch(`${KV_URL}/get/${encodeURIComponent(key)}`, { headers: { Authorization: `Bearer ${KV_TOKEN}` } });
    const d = await r.json();
    return d.result ? JSON.parse(d.result) : null;
  } catch { return null; }
}
async function kvSet(key, value) {
  try {
    await fetch(`${KV_URL}/set/${encodeURIComponent(key)}`, { method: 'POST', headers: { Authorization: `Bearer ${KV_TOKEN}`, 'Content-Type': 'application/json' }, body: JSON.stringify(value) });
  } catch {}
}

// Extrae el texto de compatibilidad (y el de NO compatibles) de una descripción
export function extractCompat(txt) {
  if (!txt) return { c: '', no: '' };
  const t = txt.replace(/\r/g, '');
  const lines = t.split('\n').map((l) => l.trim());
  let c = [], no = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (!l) continue;
    // NO compatibles: "(NO COMPATIBLE CON ...)", "No es compatible con: ...", "No sirve para ..."
    const mNo = l.match(/no\s+(es\s+)?compatible[s]?\s*(con)?\s*:?\s*(.*)$/i) || l.match(/no\s+sirve\s+(para|con)\s*:?\s*(.*)$/i);
    if (mNo) {
      let rest = (mNo[3] !== undefined ? mNo[3] : mNo[2] || '').replace(/[()¡!]/g, '').trim();
      if (!rest) { // el listado viene en las líneas siguientes
        for (let j = i + 1; j < lines.length && lines[j] && !/^-{5,}$/.test(lines[j]); j++) rest += ' / ' + lines[j];
      }
      if (rest) no.push(rest);
      continue;
    }
    // Línea "- Compatibilidad: ..." / "Compatible con: ..."
    const m = l.match(/^-?\s*(compatibilidad|compatible\s+con|compatible\s+para|compatibles?|apto\s+para)\s*:?\s*(.*)$/i);
    if (m) {
      let rest = (m[2] || '').trim();
      if (!rest) { // título de bloque: el listado está en las líneas siguientes, hasta el separador o línea vacía
        for (let j = i + 1; j < lines.length; j++) {
          const n = lines[j];
          if (!n || /^-{5,}$/.test(n)) break;
          if (/^\(.*\)$/.test(n)) continue; // notas entre paréntesis
          if (/^[^:]{2,40}:\s*\S/.test(n.replace(/^-\s*/, '')) && !/\//.test(n.split(':')[0])) break; // empieza otro dato
          rest += (rest ? ' / ' : '') + n.replace(/^-\s*/, '');
        }
      }
      if (rest) c.push(rest);
    }
  }
  return { c: c.join(' / ').slice(0, 1500), no: no.join(' / ').slice(0, 800) };
}

async function getIds() {
  const cache = await kvGet('catalog_cache');
  if (cache && Array.isArray(cache.products) && cache.products.length) return cache.products.map((p) => ({ id: p.id, title: p.title }));
  return [];
}

export default async function handler(req, res) {
  try {
    const debug = req.query && req.query.debug;
    if (!debug) {
      const cached = await kvGet('compat_cache');
      if (cached && cached.at && Date.now() - cached.at < 6 * 3600 * 1000 && !(req.query && req.query.refresh)) {
        res.setHeader('Cache-Control', 's-maxage=3600, stale-while-revalidate=604800');
        return res.status(200).json(cached);
      }
    }
    const token = await getToken();
    const list = await getIds();
    const items = {}, raw = {};
    let i = 0;
    async function worker() {
      while (i < list.length) {
        const { id } = list[i++];
        const d = await mlGet(`/items/${id}/description`, token);
        const txt = d && (d.plain_text || d.text) || '';
        items[id] = extractCompat(txt);
        if (debug) raw[id] = txt.slice(0, 1800);
      }
    }
    await Promise.all(Array.from({ length: 20 }, worker));
    const out = { at: Date.now(), n: list.length, items };
    if (debug) {
      const titles = Object.fromEntries(list.map((p) => [p.id, p.title]));
      const rows = Object.keys(items).map((id) => ({ id, title: titles[id], ...items[id], raw: debug === 'raw' ? raw[id] : undefined }));
      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).json({ n: list.length, withCompat: rows.filter((r) => r.c).length, rows });
    }
    if (Object.values(items).some((x) => x.c)) await kvSet('compat_cache', out);
    res.setHeader('Cache-Control', 's-maxage=3600, stale-while-revalidate=604800');
    return res.status(200).json(out);
  } catch (e) {
    const cached = await kvGet('compat_cache');
    if (cached) return res.status(200).json(cached);
    return res.status(500).json({ error: String(e.message || e) });
  }
}
