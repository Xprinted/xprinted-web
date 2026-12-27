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
  const lines = txt.replace(/\r/g, '').replace(/\u00a0/g, ' ').split('\n').map((l) => l.trim());
  const c = [], no = [];
  const isSep = (l) => /^-{5,}$/.test(l);
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (!l || isSep(l)) continue;
    // NO compatibles: "(NO COMPATIBLE con ...)", "No es compatible con: ...", "No sirve para ..."
    const mNo = l.match(/no\s+(?:es\s+)?compatibles?\s*(?:con)?\s*:?\s*(.*)$/i) || l.match(/no\s+sirve\s+(?:para|con)\s*:?\s*(.*)$/i);
    if (mNo) {
      let rest = (mNo[1] || '').replace(/[()¡!]/g, '').trim();
      if (!rest) for (let j = i + 1; j < lines.length && lines[j] && !isSep(lines[j]); j++) rest += (rest ? ' / ' : '') + lines[j].replace(/^-\s*/, '');
      if (rest) no.push(rest);
      continue;
    }
    const m = l.match(/^-?\s*(compatibilidad|compatible\s+con|compatible\s+para|compatibles?|apto\s+para)\s*:?\s*(.*)$/i);
    if (!m) continue;
    let rest = (m[2] || '').trim();
    const notes = [];
    if (!rest) {
      let j = i + 1, started = false;
      for (; j < lines.length; j++) {
        const n = lines[j];
        if (isSep(n)) break;
        if (!n) { if (started) break; continue; } // salta las líneas vacías antes del listado
        if (/^\(.*\)$/.test(n)) { notes.push(n.replace(/^\(|\)$/g, '')); continue; }
        const body = n.replace(/^-\s*/, '');
        if (started && /^[^:/]{2,40}:\s*\S/.test(body)) break; // empieza otro dato
        rest += (rest ? ' / ' : '') + body; started = true;
      }
    }
    if (!rest && notes.length) rest = notes.join(' / ');
    if (rest) c.push(rest);
  }
  // Datos técnicos de la descripción (temperatura máxima, voltaje, material, rosca, medidas…)
  const specs = [];
  for (const l of lines) {
    const mm = l.replace(/^-\s*/, '').match(/^([^:/]{3,40}):\s*(.{1,90})$/);
    if (!mm) continue;
    const k = mm[1].trim();
    if (/compatib|somos|xprinted|incluye el env|garant/i.test(k)) continue;
    if (!/temperatura|voltaje|tensi[oó]n|material|rosca|di[aá]metro|medida|largo|ancho|potencia|resistencia|termistor|corriente|tipo|superficie|espesor|peso|rpm|conector|cable/i.test(k)) continue;
    specs.push(k + ': ' + mm[2].trim());
  }
  return { c: c.join(' / ').slice(0, 1500), no: no.join(' / ').slice(0, 800), s: specs.join('; ').slice(0, 320) };
}

// "Creality Ender-3 / PRO / V2" → ["Creality Ender-3", "Creality Ender-3 PRO", "Creality Ender-3 V2"]
const MODW = /^(pro|plus|max|neo|mini|smart|se|ke|combo|carbon|v\d+|s\d*)(\s+(pro|plus|max|neo|mini|smart|se|ke|combo|carbon|v\d+|s\d*))*$/i;
export function splitModels(txt) {
  const toks = String(txt || '').split(/\s*\/\s*|,\s*|\s+ni\s+|\s+y\s+/i).map((t) => t.replace(/^[-:\s]+|[\s.:]+$/g, '').trim()).filter(Boolean);
  const out = []; let base = '';
  for (const t of toks) {
    if (/^(etc|otros?|otras)$/i.test(t)) continue;
    if (base && MODW.test(t)) { out.push(base + ' ' + t); continue; }
    out.push(t);
    base = t.replace(/\s+(pro|plus|max|neo|mini|smart|se|ke|combo|v\d+|s\d*)(\s.*)?$/i, ''); // modelo base para las variantes cortas
  }
  return out;
}
// Forma normalizada para comparar: sin marca, sin acentos, sin paréntesis
export function normModel(t) {
  let s = String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  s = s.replace(/\(.*?\)/g, ' ').replace(/[-_]/g, ' ');
  s = s.replace(/\b(creality|bambu\s*lab|bambulab|bambu|anycubic|artillery|flashforge|prusa|elegoo|flsun)\b/g, ' ');
  s = s.replace(/\bender\s+(k\d)/g, '$1').replace(/\bcr\s*(\d)/g, 'cr $1').replace(/\bx1\s+carbon\b/g, 'x1c').replace(/\bender\s+3\s+s\b/g, 'ender 3s');
  return s.replace(/\s+/g, ' ').trim();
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
        const ex = extractCompat(txt);
        const m = splitModels(ex.c), nm = splitModels(ex.no);
        items[id] = { c: ex.c, no: ex.no, s: ex.s, d: m, m: m.map(normModel), nom: nm.map(normModel), desc: !!txt };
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
