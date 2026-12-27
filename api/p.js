// api/p.js — Página propia de cada producto (/p/<slug>-mla123…), generada en el servidor para que Google la indexe.
// Trae de Mercado Libre: título, precio real, stock, fotos, ficha técnica y descripción. El botón lleva a la publicación.
import { getToken, mlGet, productPath } from './_ml.js';

async function catalogCache() {
  try {
    const r = await fetch(`${process.env.KV_REST_API_URL}/get/catalog_cache`, { headers: { Authorization: `Bearer ${process.env.KV_REST_API_TOKEN}` } });
    const d = await r.json();
    return d.result ? JSON.parse(d.result).products || [] : [];
  } catch { return []; }
}

// Descripción de ML → bloques ordenados (título, lista, chips de compatibilidad, avisos y datos técnicos)
function renderDesc(txt) {
  if (!txt) return '';
  const blocks = txt.replace(/\r/g, '').split(/^\s*-{10,}\s*$/m).map((b) => b.trim()).filter(Boolean);
  const out = [];
  for (const b of blocks) {
    if (/^somos xprinted/i.test(b)) continue; // bloque de marca: ya está en las ventajas
    const ls = b.split('\n').map((l) => l.trim()).filter(Boolean);
    let title = '', body = [];
    const t0 = ls[0].replace(/^-\s*/, '');
    if (/:$/.test(t0) && t0.length < 40) { title = t0.replace(/:$/, ''); body = ls.slice(1); }
    else body = ls;
    let html = '';
    const notes = [], specs = [], items = [], paras = [];
    for (const l of body) {
      const clean = l.replace(/^-\s*/, '');
      if (/^\(.*\)$/.test(l)) { notes.push(clean.replace(/^\(|\)$/g, '')); continue; }
      const kv = clean.match(/^([^:]{2,40}):\s*(.+)$/);
      if (kv && !/\//.test(kv[1])) { specs.push([kv[1], kv[2]]); continue; }
      if (/^-\s+/.test(l)) { items.push(clean); continue; }
      paras.push(clean);
    }
    // Compatibilidad: modelos separados por "/" → chips
    const isCompat = /compatib/i.test(title);
    if (isCompat) {
      const toks = paras.join(' / ').split(/\s*\/\s*/).map((m) => m.trim()).filter(Boolean);
      // "Ender-3 / PRO / V2" → un solo chip: las variantes cortas se pegan al modelo anterior
      const models = [];
      for (const t of toks) {
        const MODW = /^(pro|plus|max|neo|mini|smart|se|ke|combo|v\d+|s\d+)(\s+(pro|plus|max|neo|mini|smart|se|ke|combo|v\d+|s\d+))*$/i;
        const mod = models.length && !/^(etc|otros?)$/i.test(t) && (MODW.test(t) || (t.length <= 6 && !/-/.test(t) && !/\s/.test(t)));
        if (mod) models[models.length - 1] += ' / ' + t; else models.push(t);
      }
      html += `<div class="chips">${models.map((m) => `<span class="chip${/^(etc|otros?)$/i.test(m) ? ' more' : ''}">${esc(m)}</span>`).join('')}</div>`;
    } else if (paras.length) html += paras.map((p) => `<p>${esc(p)}</p>`).join('');
    if (items.length) html += `<div class="chips">${items.map((m) => `<span class="chip">${esc(m)}</span>`).join('')}</div>`;
    if (specs.length) html += `<div class="specs">${specs.map(([a, v]) => `<div><span>${esc(fixTxt(a.replace(/^-/, '')))}</span><b>${esc(v)}</b></div>`).join('')}</div>`;
    for (const n of notes) {
      const neg = /no compatible|no sirve|no es compatible/i.test(n);
      html += `<div class="note ${neg ? 'neg' : 'warn'}"><span>${neg ? '✕' : '!'}</span>${esc(n.replace(/^¡|!$/g, '').replace(/^\¡/, ''))}</div>`;
    }
    if (!html) continue;
    const icon = isCompat ? 'compat' : specs.length && !items.length ? 'spec' : 'list';
    out.push({ compat: isCompat, html: `<div class="dblock${isCompat ? ' wide' : ''}"><div class="dh"><span class="di di-${icon}"></span>${esc(fixTxt(title) || (specs.length ? 'Especificaciones' : 'Detalles'))}</div>${html}</div>` });
  }
  // Compatibilidad al final, a lo ancho
  return out.filter((o) => !o.compat).map((o) => o.html).join('') + out.filter((o) => o.compat).map((o) => o.html).join('');
}
const fixTxt = (t) => String(t || '').replace(/\bdiametro/gi, (m) => m[0] === 'D' ? 'Diámetro' : 'diámetro');
const baseKey = (t) => String(t || '').toLowerCase().replace(/\s*-\s*xprinted.*$/, '').replace(/\s+/g, ' ').trim();
const suffix = (t) => { const m = String(t || '').match(/-\s*xprinted\s*(.*)$/i); return m ? m[1].trim() : ''; };


// "También te puede servir": productos de la misma impresora, priorizando otras categorías (complementos)
const PRINTER_TOK = /\b(ender[ -]?\d|mk8|cr-?10|cr-?6|k1c?|k2|a1|x1|p1[sp]?|h2d|kobra|artillery|sidewinder|genius|prusa|neo|s1|v3|v2|sprite|hi|flashforge|ad5x|elegoo|sparkx)\b/gi;
const CAT_OF = (t) => /hotend/i.test(t) ? 'hotend' : /nozzle|boquilla|pico/i.test(t) ? 'nozzle' : /cama|base magn/i.test(t) ? 'cama'
  : /termistor|resistencia|calefactor|calentador/i.test(t) ? 'termo' : /cooler|ventilador|fan/i.test(t) ? 'cooler'
  : /tefl|ptfe|acople|racor/i.test(t) ? 'acople' : /extrusor|engranaje/i.test(t) ? 'extrusor' : 'otro';
function related(it, cat) {
  const toks = (t) => new Set((String(t).toLowerCase().match(PRINTER_TOK) || []).map((x) => x.replace(/[ -]/g, '')));
  const mine = toks(it.title), myCat = CAT_OF(it.title), myBase = baseKey(it.title);
  const seen = new Set();
  return cat.filter((p) => p.id !== it.id && p.stock > 0 && baseKey(p.title) !== myBase && p.img)
    .map((p) => {
      const t = toks(p.title); let share = 0; t.forEach((x) => { if (mine.has(x)) share++; });
      const score = share * 10 + (CAT_OF(p.title) !== myCat ? 4 : 0) + Math.log10((p.sold || 0) + 1);
      return { p, score, share };
    })
    .filter((x) => x.share > 0 || mine.size === 0)
    .sort((a, b) => b.score - a.score)
    .filter((x) => { const k = baseKey(x.p.title); if (seen.has(k)) return false; seen.add(k); return true; })
    .slice(0, 4).map((x) => x.p);
}

// Variantes: 1) variaciones dentro de la misma publicación, 2) publicaciones hermanas (misma familia o mismo título base)
function buildVariants(it, cat) {
  if (Array.isArray(it.variations) && it.variations.length > 1) {
    const opts = it.variations.map((v) => ({
      id: v.id, label: (v.attribute_combinations || []).map((a) => a.value_name).filter(Boolean).join(' · '),
      stock: v.available_quantity || 0, price: v.price, current: false, href: null,
      pics: (v.picture_ids || []).map((pid) => `https://http2.mlstatic.com/D_NQ_NP_2X_${pid}-O.webp`)
    })).filter((o) => o.label);
    const n = (l) => { if (/mix|surtid|varios/i.test(l)) return 98; const m = l.match(/(\d+[.,]\d+|\d+)\s*mm/i); return m ? parseFloat(m[1].replace(',', '.')) : 99; };
    opts.sort((a, b) => n(a.label) - n(b.label));
    const first = opts.find((o) => o.stock > 0) || opts[0];
    if (first) first.current = true;
    return opts.length > 1 ? { type: 'inner', opts } : null;
  }
  let sib = [];
  if (it.family_name) sib = cat.filter((p) => p.family && p.family === it.family_name);
  if (sib.length < 2) sib = cat.filter((p) => baseKey(p.title) === baseKey(it.title));
  if (!sib.some((p) => p.id === it.id)) sib.push({ id: it.id, title: it.title, price: it.price, stock: it.available_quantity });
  if (sib.length < 2) return null;
  // Etiqueta = lo que cambia entre variantes (ej. "0.4mm"); se sacan las partes iguales en todas (ej. "24v")
  const parts = sib.map((p) => suffix(p.title).split(/\s+-\s+/).map((x) => x.trim()).filter(Boolean));
  const common = parts[0].filter((x) => parts.every((ps) => ps.includes(x)));
  const opts = sib.map((p, k) => {
    let label = parts[k].filter((x) => !common.includes(x)).join(' · ');
    if (!label) label = suffix(p.title) || p.title;
    return { label, stock: p.stock || 0, current: p.id === it.id, href: productPath(p), price: p.price };
  });
  const num = (l) => { const m = l.match(/(\d+[.,]?\d*)/); return m ? parseFloat(m[1].replace(',', '.')) : 0; };
  opts.sort((a, b) => num(a.label) - num(b.label) || a.label.localeCompare(b.label));
  // si dos variantes quedan con la misma etiqueta, no se puede distinguir: no se muestra selector
  if (new Set(opts.map((o) => o.label)).size !== opts.length) return null;
  return { type: 'family', opts };
}

const SITE = 'https://xprinted.com.ar';
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const money = (n) => '$' + Number(n).toLocaleString('es-AR', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 });
const SKIP_ATTR = /GTIN|SKU|PACKAGE|SHIPMENT|HAZMAT|EXCLUSIVE|^IS_|_REASON|SALE_FORMAT|ITEM_CONDITION|LINE$|^MODEL_FAMILY|ADDITIONAL_INFO_REQUIRED|PRODUCT_DATA_SOURCE/;

function notFound(res) {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 's-maxage=300');
  return res.status(404).send(`<!DOCTYPE html><html lang="es"><meta charset="utf-8"><meta name="robots" content="noindex"><title>Producto no encontrado — XPRINTED</title><body style="background:#0A0A0A;color:#F0F0EE;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;text-align:center"><div><h2>No encontramos este producto</h2><p style="color:#9a9a9c">Puede que ya no esté publicado.</p><a href="/catalogo.html" style="color:#E0A94A">Ver el catálogo completo →</a></div></body></html>`);
}

export default async function handler(req, res) {
  const slug = String(req.query.slug || '');
  const m = slug.match(/mla-?(\d{6,})$/i);
  if (!m) return notFound(res);
  const id = 'MLA' + m[1];

  let token = null;
  try { token = await getToken(); } catch (e) { /* sigue sin token */ }
  const it = await mlGet(`/items/${id}`, token);
  if (!it || !it.id || it.status === 'closed' || it.status === 'inactive') return notFound(res);

  // Redirige a la URL canónica si el slug no coincide (evita duplicados en Google)
  const canonPath = productPath({ title: it.title, id: it.id });
  if (`/p/${slug}` !== canonPath) { res.setHeader('Location', canonPath); return res.status(301).end(); }

  const [desc, sp, cat] = await Promise.all([
    mlGet(`/items/${id}/description`, token),
    mlGet(`/items/${id}/sale_price?context=channel_marketplace`, token),
    catalogCache()
  ]);
  const variants = buildVariants(it, cat);
  const rel = related(it, cat);
  const price = sp && typeof sp.amount === 'number' ? sp.amount : it.price;
  const listPrice = sp && sp.regular_amount > price ? sp.regular_amount : null;
  const stock = it.available_quantity || 0;
  const inStock = it.status === 'active' && stock > 0;
  const full = it.shipping && it.shipping.logistic_type === 'fulfillment';
  const pics = (it.pictures || []).map((p) => p.id ? `https://http2.mlstatic.com/D_NQ_NP_2X_${p.id}-O.webp` : (p.secure_url || p.url)).filter(Boolean).slice(0, 10);
  if (!pics.length && it.thumbnail) pics.push(it.thumbnail.replace('http://', 'https://'));
  const attrs = (it.attributes || []).filter((a) => a.value_name && !SKIP_ATTR.test(a.id || '') && !/\bIVA\b|impuesto|tax|caracter[ií]sticas del producto/i.test((a.name || '') + ' ' + (a.id || ''))).slice(0, 24);
  const brand = ((it.attributes || []).find((a) => a.id === 'BRAND') || {}).value_name || 'XPRINTED';
  const descTxt = (desc && desc.plain_text) ? desc.plain_text.trim() : '';
  const descHtml = renderDesc(descTxt);
  const shortDesc = (descTxt.replace(/-{5,}/g, ' ').replace(/\s+/g, ' ').trim() || it.title).slice(0, 155);
  const url = SITE + canonPath;
  const off = listPrice ? Math.round((1 - price / listPrice) * 100) : 0;
  const wa = 'https://wa.me/5491171585143?text=' + encodeURIComponent(`Hola XPRINTED, tengo una consulta sobre: ${it.title} (${it.id})`);

  const ld = {
    '@context': 'https://schema.org', '@type': 'Product', name: it.title, sku: it.id, image: pics, description: shortDesc,
    brand: { '@type': 'Brand', name: brand },
    offers: { '@type': 'Offer', url, priceCurrency: 'ARS', price: Number(price).toFixed(2), itemCondition: 'https://schema.org/NewCondition',
      availability: inStock ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock', seller: { '@type': 'Organization', name: 'XPRINTED' } }
  };
  const crumbs = { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
    { '@type': 'ListItem', position: 1, name: 'Inicio', item: SITE + '/' },
    { '@type': 'ListItem', position: 2, name: 'Catálogo', item: SITE + '/catalogo.html' },
    { '@type': 'ListItem', position: 3, name: it.title, item: url } ] };

  const html = `<!DOCTYPE html>
<html lang="es"><head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(it.title)} | XPRINTED</title>
<meta name="description" content="${esc(shortDesc)}">
<link rel="canonical" href="${url}">
<link rel="icon" type="image/png" href="/assets/logo_icon.png">
<meta property="og:type" content="product"><meta property="og:title" content="${esc(it.title)}"><meta property="og:description" content="${esc(shortDesc)}">
<meta property="og:url" content="${url}"><meta property="og:image" content="${esc(pics[0] || SITE + '/assets/og-home.png')}"><meta property="og:site_name" content="XPRINTED"><meta property="og:locale" content="es_AR">
<meta name="twitter:card" content="summary_large_image">
<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>
<script type="application/ld+json">${JSON.stringify(crumbs).replace(/</g, '\\u003c')}</script>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@700;900&family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@500;600&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/assets/xp.css?v=4"><script src="/assets/xp.js?v=4" defer></script>
<script async src="https://www.googletagmanager.com/gtag/js?id=G-ZS864LCLVT"></script>
<script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}try{if(localStorage.getItem('xp_noga')!=='1'){gtag('js',new Date());gtag('config','G-ZS864LCLVT');}}catch(e){}</script>
<style>
*{box-sizing:border-box;margin:0;padding:0}
:root{--bg:#0A0A0A;--bg2:#111113;--line:#222224;--white:#F0F0EE;--muted:#8A8A8C;--gold:#E0A94A;--fd:'Barlow Condensed',sans-serif;--fb:'Inter',sans-serif;--fm:'JetBrains Mono',monospace}
body{background:var(--bg);color:var(--white);font-family:var(--fb);-webkit-font-smoothing:antialiased}
a{color:inherit;text-decoration:none}
header{position:sticky;top:0;z-index:100;background:rgba(10,10,10,.85);backdrop-filter:blur(16px);border-bottom:1px solid var(--line)}
nav{max-width:1200px;margin:0 auto;padding:0 40px;height:68px;display:flex;align-items:center;justify-content:space-between;gap:20px}
.logo{display:flex;align-items:center;gap:9px;font-family:var(--fd);font-weight:900;font-size:1.35rem;letter-spacing:.02em}.logo img{height:22px}
.nav-links{display:flex;gap:26px;font-size:.9rem;color:#c8c8ca}.nav-links a:hover{color:#fff}
.nav-cta{background:#FFE600;color:#2D3277;font-weight:700;font-size:.85rem;padding:10px 16px;border-radius:6px;display:flex;align-items:center;gap:7px}.nav-cta img{height:16px}
.burger{display:none;background:none;border:1px solid var(--line);border-radius:8px;padding:9px 10px;cursor:pointer;line-height:0}
.burger span{display:block;width:18px;height:2px;background:var(--white);border-radius:2px}.burger span+span{margin-top:4px}
.mmenu{display:none;flex-direction:column;padding:8px 20px 18px;border-top:1px solid var(--line);background:#0a0a0a}
.mmenu.open{display:flex}.mmenu a{padding:13px 4px;border-bottom:1px solid #1a1a1c;font-size:1rem;color:#d8d8da}
.mmenu .mm-wa{margin-top:12px;border:none;background:#25D366;color:#06260f;font-weight:700;text-align:center;border-radius:9px}
.nav-links{gap:24px}
@media(max-width:1180px){.nav-links{display:none}.burger{display:block}}
@media(max-width:620px){.nav-cta{display:none}}
.wrap{max-width:1200px;margin:0 auto;padding:0 40px}
.crumbs{font-family:var(--fm);font-size:.68rem;color:var(--muted);letter-spacing:.06em;padding:26px 0 18px;text-transform:uppercase}.crumbs a:hover{color:var(--white)}
.pp{display:grid;grid-template-columns:1.05fr 1fr;gap:48px;padding-bottom:60px}
.gal-main{background:#fff;border-radius:14px;aspect-ratio:1/1;display:flex;align-items:center;justify-content:center;overflow:hidden}
.gal-main img{max-width:92%;max-height:92%;object-fit:contain}
.gal-main{position:relative;cursor:zoom-in}
.gal-zoom{position:absolute;right:12px;bottom:12px;background:rgba(10,10,10,.75);color:#fff;font-size:.72rem;font-family:var(--fm);padding:6px 10px;border-radius:100px;pointer-events:none}
.gal-arr{position:absolute;top:50%;transform:translateY(-50%);width:40px;height:40px;border-radius:50%;border:none;background:rgba(10,10,10,.65);color:#fff;font-size:1.3rem;cursor:pointer;display:flex;align-items:center;justify-content:center;opacity:0;transition:opacity .2s}
.gal-main:hover .gal-arr{opacity:1}.gal-arr.l{left:12px}.gal-arr.r{right:12px}
.lb{position:fixed;inset:0;z-index:999;background:rgba(5,5,6,.94);display:none;align-items:center;justify-content:center}
.lb.on{display:flex}
.lb-img{width:min(86vw,84vh);height:min(86vw,84vh);background:#fff;border-radius:12px;padding:2vh;object-fit:contain;user-select:none}
.lb-btn{position:absolute;background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.15);color:#fff;width:52px;height:52px;border-radius:50%;font-size:1.6rem;cursor:pointer;display:flex;align-items:center;justify-content:center}
.lb-btn:hover{background:rgba(224,169,74,.25);border-color:#E0A94A}
.lb-prev{left:24px;top:50%;transform:translateY(-50%)}.lb-next{right:24px;top:50%;transform:translateY(-50%)}
.lb-close{top:20px;right:24px;width:44px;height:44px;font-size:1.3rem}
.lb-count{position:absolute;bottom:22px;left:50%;transform:translateX(-50%);color:#c8c8ca;font-family:var(--fm);font-size:.8rem}
@media(max-width:700px){.lb-prev{left:8px}.lb-next{right:8px}.lb-btn{width:42px;height:42px}.gal-arr{opacity:1}}
.gal-th{display:flex;gap:10px;margin-top:12px;flex-wrap:wrap}
.gal-th button{width:66px;height:66px;background:#fff;border:2px solid transparent;border-radius:8px;cursor:pointer;padding:4px}
.gal-th button.on{border-color:var(--gold)}.gal-th img{width:100%;height:100%;object-fit:contain}
.badges{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px}
.bd{font-family:var(--fm);font-size:.62rem;font-weight:600;letter-spacing:.06em;padding:5px 10px;border-radius:100px;background:#17171a;border:1px solid #2a2a2c}
.bd.in{color:#5fe08c}.bd.out{color:#ff8080}.bd.brand{color:var(--gold)}
h1{font-family:var(--fb);font-weight:700;font-size:clamp(1.5rem,2.6vw,2.1rem);line-height:1.2}
.price-box{margin:22px 0 6px}
.old{color:#6a6a6c;text-decoration:line-through;font-size:1rem;margin-right:8px}.offp{background:#00a650;color:#fff;font-weight:700;font-size:.78rem;padding:3px 8px;border-radius:5px}
.price{font-family:var(--fb);font-weight:700;font-size:2.6rem;letter-spacing:-.02em;margin-top:4px}
.stockline{color:var(--muted);font-size:.88rem;margin-bottom:18px}
.gar{display:flex;justify-content:center;gap:8px;flex-wrap:wrap;margin-top:12px;font-size:.84rem;color:#c8c8ca}.gar span{color:var(--gold)}
.rel{display:grid;grid-template-columns:repeat(4,1fr);gap:14px}
.rc{background:#121214;border:1px solid #232326;border-radius:14px;overflow:hidden;display:flex;flex-direction:column;transition:transform .2s,border-color .2s}
.rc:hover{transform:translateY(-4px);border-color:rgba(224,169,74,.55)}
.rc-img{position:relative;aspect-ratio:1/1;background:#fff;overflow:hidden}
.rc-img img{position:absolute;top:6%;left:6%;width:88%;height:88%;object-fit:contain}
.rc-b{padding:14px;display:flex;flex-direction:column;gap:4px;flex:1}
.rc-b h4{font-size:.86rem;font-weight:600;line-height:1.35;flex:1;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;margin-bottom:6px}
.rc-old{color:#6a6a6c;text-decoration:line-through;font-size:.76rem}.rc-b b{font-size:1.2rem}
.rc-full{font-size:.7rem;font-weight:900;font-style:italic;color:#00a650}
.rc-go{margin-top:8px;font-family:var(--fm);font-size:.7rem;color:#c8c8ca}.rc:hover .rc-go{color:var(--gold)}
@media(max-width:900px){.rel{grid-template-columns:1fr 1fr}}
.var{margin:4px 0 20px}.var-t{font-family:var(--fm);font-size:.68rem;letter-spacing:.1em;text-transform:uppercase;color:var(--muted);margin-bottom:10px}
.var-opts{display:flex;flex-wrap:wrap;gap:8px}
.vo{display:inline-flex;flex-direction:column;align-items:center;justify-content:center;min-width:72px;padding:10px 14px;border-radius:10px;border:1px solid #2e2e31;background:var(--bg2);font-weight:600;font-size:.92rem;color:var(--white);transition:border-color .15s,background .15s}
a.vo:hover,button.vo:hover{border-color:var(--gold)}
button.vo{cursor:pointer;font-family:var(--fb)}
.vo.on{border:2px solid var(--gold);background:rgba(224,169,74,.1);color:#fff}
.vo.no{color:#77777a;border-style:dashed;cursor:not-allowed;pointer-events:none}.vo small{font-size:.6rem;font-weight:500;color:#ff8080;margin-top:2px}
.full{display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:10px;background:linear-gradient(90deg,rgba(0,166,80,.16),rgba(0,166,80,.04));border:1px solid rgba(0,166,80,.32);margin-bottom:20px}
.full-tag{display:inline-flex;align-items:center;gap:3px;background:#00a650;color:#fff;font-weight:900;font-style:italic;font-size:.8rem;padding:4px 9px 4px 7px;border-radius:5px}.full-tag svg{width:12px;height:12px;fill:#fff}
.full b{color:#5fe08c;font-size:.85rem}.full span.s{color:var(--muted);font-size:.78rem;display:block}
.btn-ml{display:flex;align-items:center;justify-content:center;gap:9px;background:#FFE600;color:#2D3277;font-weight:800;font-size:1.02rem;padding:17px;border-radius:10px}.btn-ml img{height:20px}
.btn-wa{display:flex;align-items:center;justify-content:center;gap:9px;border:1px solid #2a2a2c;color:var(--white);font-weight:600;font-size:.92rem;padding:14px;border-radius:10px;margin-top:10px}.btn-wa:hover{border-color:#25D366;color:#25D366}
.trust{display:grid;grid-template-columns:repeat(2,1fr);gap:10px;margin:4px 0 18px}
.tr{display:flex;align-items:center;gap:11px;padding:13px 12px;border-radius:12px;background:linear-gradient(145deg,#17171a,#101012);border:1px solid #26262a;transition:border-color .2s,transform .2s}
.tr:hover{border-color:rgba(224,169,74,.55);transform:translateY(-2px)}
.tr-i{width:38px;height:38px;border-radius:10px;flex-shrink:0;display:flex;align-items:center;justify-content:center;background:rgba(224,169,74,.12);border:1px solid rgba(224,169,74,.35);box-shadow:0 0 18px rgba(224,169,74,.12)}
.tr-i svg{width:19px;height:19px;fill:none;stroke:#E0A94A;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.tr-t{display:flex;flex-direction:column;font-size:.74rem;color:var(--muted);line-height:1.35}
.tr-t b{color:var(--white);font-size:.84rem;font-weight:700;margin-bottom:1px}
.sec{border-top:1px solid var(--line);padding:48px 0}
.sec h2{font-family:var(--fd);font-weight:900;font-size:2rem;text-transform:uppercase;margin-bottom:20px}
.ficha{display:grid;grid-template-columns:repeat(4,1fr);gap:10px}
.ficha div{background:linear-gradient(145deg,#17171a,#101012);border:1px solid #26262a;border-radius:12px;padding:14px 16px;display:flex;flex-direction:column;gap:5px}
.ficha span{font-family:var(--fm);font-size:.64rem;letter-spacing:.08em;text-transform:uppercase;color:var(--muted)}
.ficha b{font-size:1rem;font-weight:700;color:var(--white)}
.desc{display:grid;grid-template-columns:1fr 1fr;gap:14px}
.dblock{background:var(--bg2);border:1px solid var(--line);border-radius:14px;padding:20px 22px}
.dblock.wide{grid-column:1/-1}
.dh{display:flex;align-items:center;gap:10px;font-family:var(--fd);font-weight:900;font-size:1.25rem;text-transform:uppercase;letter-spacing:.02em;margin-bottom:14px}
.di{width:30px;height:30px;border-radius:8px;background:rgba(224,169,74,.12);border:1px solid rgba(224,169,74,.35);position:relative;flex-shrink:0}
.di::after{content:'';position:absolute;inset:0;margin:auto;width:14px;height:14px;background:#E0A94A;-webkit-mask:var(--m) center/contain no-repeat;mask:var(--m) center/contain no-repeat}
.di-compat{--m:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='3'%3E%3Cpath d='M20 6 9 17l-5-5'/%3E%3C/svg%3E")}
.di-list{--m:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='3'%3E%3Cpath d='M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01'/%3E%3C/svg%3E")}
.di-spec{--m:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='3'%3E%3Ccircle cx='12' cy='12' r='3'/%3E%3Cpath d='M12 1v4M12 19v4M4.2 4.2l2.8 2.8M17 17l2.8 2.8M1 12h4M19 12h4M4.2 19.8 7 17M17 7l2.8-2.8'/%3E%3C/svg%3E")}
.dblock p{color:#c4c4c6;font-size:.93rem;line-height:1.7;margin-bottom:8px}
.chips{display:flex;flex-wrap:wrap;gap:7px}
.chip{background:#19191c;border:1px solid #2c2c30;border-radius:8px;padding:7px 11px;font-size:.84rem;font-weight:500;color:#e6e6e4}
.chip.more{color:var(--muted);border-style:dashed}
.specs div{display:flex;justify-content:space-between;gap:14px;padding:11px 0;border-bottom:1px solid var(--line);font-size:.9rem}
.specs div:last-child{border-bottom:none}.specs span{color:var(--muted)}.specs b{font-weight:600;text-align:right}
.note{display:flex;align-items:flex-start;gap:10px;margin-top:14px;padding:12px 14px;border-radius:10px;font-size:.86rem;line-height:1.5}
.note span{width:20px;height:20px;border-radius:50%;flex-shrink:0;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:.72rem}
.note.neg{background:rgba(255,90,90,.08);border:1px solid rgba(255,90,90,.3);color:#ffb3b3}.note.neg span{background:#ff6b6b;color:#1a0505}
.note.warn{background:rgba(224,169,74,.08);border:1px solid rgba(224,169,74,.3);color:#f0d9a8}.note.warn span{background:#E0A94A;color:#1a1205}
footer{border-top:1px solid var(--line);padding:30px 0;color:#555;font-family:var(--fm);font-size:.68rem}
footer .wrap{display:flex;justify-content:space-between;flex-wrap:wrap;gap:10px}footer a:hover{color:var(--white)}
@media(max-width:900px){nav{padding:0 20px}.nav-links{display:none}.wrap{padding:0 20px}.pp{grid-template-columns:1fr;gap:26px}.ficha{grid-template-columns:1fr 1fr}.desc{grid-template-columns:1fr}.trust{grid-template-columns:1fr 1fr}}
</style></head>
<body>
<header><nav>
  <a href="/" class="logo"><img src="/assets/logo_icon.png" alt="">XPRINTED</a>
  <div class="nav-links"><a href="/catalogo.html">Catálogo</a><a href="/mejoras.html">Mejoras</a><a href="/guias.html">Guías</a><a href="/asistente.html">Asistente 3D</a><a href="/comunidad.html">Comunidad</a><a href="/calculadora.html">Calculadora</a><a href="/mayoristas.html">Mayoristas</a><a href="/contacto.html">Contacto</a></div>
  <a class="nav-cta" href="https://www.mercadolibre.com.ar/tienda/xprinted" target="_blank" rel="noopener"><img src="/assets/ml-logo.png" alt="">Ver en Mercado Libre</a>
  <button class="burger" id="burger" aria-label="Abrir menú" aria-expanded="false"><span></span><span></span><span></span></button>
</nav>
<div class="mmenu" id="mmenu"><a href="/catalogo.html">Catálogo</a><a href="/mejoras.html">Mejoras</a><a href="/guias.html">Guías</a><a href="/asistente.html">Asistente 3D</a><a href="/comunidad.html">Comunidad</a><a href="/calculadora.html">Calculadora</a><a href="/mayoristas.html">Mayoristas</a><a href="/contacto.html">Contacto</a><a class="mm-wa" href="https://wa.me/5491171585143" target="_blank" rel="noopener">Escribinos por WhatsApp</a></div></header>
<main class="wrap">
  <div class="crumbs"><a href="/">Inicio</a> / <a href="/catalogo.html">Catálogo</a> / ${esc(it.id)}</div>
  <div class="pp">
    <div>
      <div class="gal-main" id="gal-main" title="Tocá para ver en grande"><img id="gal-img" src="${esc(pics[0] || '')}" alt="${esc(it.title)}"></div>
      ${pics.length > 1 ? `<div class="gal-th">${pics.map((p, i) => `<button class="${i ? '' : 'on'}" data-src="${esc(p)}" aria-label="Foto ${i + 1}"><img src="${esc(p)}" alt="" loading="lazy"></button>`).join('')}</div>` : ''}
    </div>
    <div>
      <div class="badges"><span class="bd ${inStock ? 'in' : 'out'}">● ${inStock ? 'EN STOCK' : 'SIN STOCK'}</span><span class="bd brand">${esc(brand.toUpperCase())}</span></div>
      <h1>${esc(it.title)}</h1>
      <div class="price-box">${listPrice ? `<span class="old">${money(listPrice)}</span><span class="offp">${off}% OFF</span>` : ''}<div class="price" id="pp-price">${money(price)}</div></div>
      <div class="stockline" id="pp-stock">${inStock ? (stock > 1 ? `${stock} unidades disponibles` : 'Última unidad disponible') : 'Sin stock por el momento'}</div>
      ${variants ? `<div class="var"><div class="var-t">Elegí la variante</div><div class="var-opts">${variants.opts.map((o) => o.href && !o.current && o.stock > 0
        ? `<a class="vo${o.stock > 0 ? '' : ' no'}" href="${esc(o.href)}">${esc(o.label)}${o.stock > 0 ? '' : '<small>Sin stock</small>'}</a>`
        : variants.type === 'inner'
          ? `<button type="button" class="vo${o.current ? ' on' : ''}${o.stock > 0 ? '' : ' no'}" data-vid="${esc(o.id)}"${o.stock > 0 ? '' : ' disabled aria-disabled="true"'}>${esc(o.label)}${o.stock > 0 ? '' : '<small>Sin stock</small>'}</button>`
          : `<span class="vo${o.current ? ' on' : ''}${o.stock > 0 ? '' : ' no'}">${esc(o.label)}${o.stock > 0 ? '' : '<small>Sin stock</small>'}</span>`).join('')}</div></div>` : ''}
      ${full ? `<div class="full"><span class="full-tag"><svg viewBox="0 0 24 24"><path d="M13 2 4 14h7l-1 8 9-12h-7z"/></svg>FULL</span><span><b>Envío rápido</b><span class="s">Lo envía Mercado Libre</span></span></div>` : ''}
      <div class="trust"><div class="tr"><span class="tr-i"><svg viewBox="0 0 24 24"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/></svg></span><span class="tr-t"><b>Compra protegida</b>Por Mercado Libre</span></div><div class="tr"><span class="tr-i"><svg viewBox="0 0 24 24"><path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="m3 8 9 5 9-5M12 13v8"/></svg></span><span class="tr-t"><b>+100.000 ventas</b>8 años vendiendo</span></div><div class="tr"><span class="tr-i"><svg viewBox="0 0 24 24"><circle cx="12" cy="9" r="6"/><path d="M8.5 14 7 22l5-3 5 3-1.5-8"/></svg></span><span class="tr-t"><b>MercadoLíder</b>Platinum en Mercado Libre</span></div><div class="tr"><span class="tr-i"><svg viewBox="0 0 24 24"><path d="M3 9l1.5-5h15L21 9"/><path d="M4 9v11h16V9"/><path d="M3 9a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0"/></svg></span><span class="tr-t"><b>Tienda oficial</b>En Mercado Libre</span></div><div class="tr"><span class="tr-i"><svg viewBox="0 0 24 24"><path d="M13 2 4 14h7l-1 8 9-12h-7z"/></svg></span><span class="tr-t"><b>Envíos Full</b>A todo el país</span></div><div class="tr"><span class="tr-i"><svg viewBox="0 0 24 24"><path d="M21 11.5a8.4 8.4 0 0 1-12.4 7.4L3 21l2.1-5.6A8.5 8.5 0 1 1 21 11.5z"/></svg></span><span class="tr-t"><b>Asesoramiento gratis</b>Por WhatsApp, antes de comprar</span></div></div>
      <a class="btn-ml" id="pp-ml" href="${esc(it.permalink)}" target="_blank" rel="noopener" onclick="window.gtag&&gtag('event','click_ml',{item_id:'${esc(it.id)}'})"><img src="/assets/ml-logo.png" alt="">Ver en Mercado Libre</a>
      <a class="btn-wa" href="${esc(wa)}" target="_blank" rel="noopener">¿Dudas de compatibilidad? Consultanos por WhatsApp</a>
      <a class="gar" href="/garantia.html">🛡️ 30 días de garantía · Devoluciones gratis <span>Ver garantía →</span></a>
    </div>
  </div>
  ${attrs.length ? `<section class="sec"><h2>Ficha técnica</h2><div class="ficha">${attrs.map((a) => `<div><span>${esc(a.name)}</span><b>${esc(a.value_name)}</b></div>`).join('')}</div></section>` : ''}
  ${descHtml ? `<section class="sec"><h2>Descripción</h2><div class="desc">${descHtml}</div></section>` : ''}
  ${rel.length ? `<section class="sec"><h2>También te puede servir</h2><div class="rel">${rel.map((p) => `<a class="rc" href="${esc(productPath(p))}"><div class="rc-img"><img src="${esc(p.img)}" alt="${esc(p.title)}" loading="lazy"></div><div class="rc-b"><h4>${esc(p.title)}</h4>${p.list && p.list > p.price ? `<span class="rc-old">${money(p.list)}</span>` : ''}<b>${money(p.price)}</b>${p.full ? '<span class="rc-full">⚡ FULL</span>' : ''}<span class="rc-go">Ver producto →</span></div></a>`).join('')}</div></section>` : ''}
</main>
<footer><div class="wrap"><span>© XPRINTED ${new Date().getFullYear()} · Repuestos para impresoras 3D</span><span><a href="/catalogo.html">Catálogo</a> · <a href="/faq.html">Preguntas frecuentes</a> · <a href="/garantia.html">Garantía y cambios</a> · <a href="/nosotros.html">Quiénes somos</a> · <a href="/mayoristas.html">Mayoristas</a> · <a href="/contacto.html">Contacto</a></span></div></footer>
<div class="lb" id="lb" role="dialog" aria-label="Fotos del producto"><button class="lb-btn lb-close" id="lb-close" aria-label="Cerrar">✕</button><button class="lb-btn lb-prev" id="lb-prev" aria-label="Foto anterior">‹</button><img class="lb-img" id="lb-img" alt=""><button class="lb-btn lb-next" id="lb-next" aria-label="Foto siguiente">›</button><div class="lb-count" id="lb-count"></div></div>
<script>
(function(){var b=document.getElementById('burger'),m=document.getElementById('mmenu');if(b)b.addEventListener('click',function(){var o=m.classList.toggle('open');b.setAttribute('aria-expanded',o?'true':'false');});})();
(function(){
  var pics=${JSON.stringify(pics).replace(/</g,'\\u003c')}, i=0;
  var VARS=${JSON.stringify(variants && variants.type === 'inner' ? variants.opts.map((o) => ({ id: o.id, price: o.price, stock: o.stock, pics: o.pics })) : []).replace(/</g,'\\u003c')};
  var PERMA=${JSON.stringify(it.permalink || '')}, ITEMP=${Number(it.price) || 0}, SALE=${Number(price) || 0};
  function fmt(n){ return '$'+Number(n).toLocaleString('es-AR',{minimumFractionDigits:n%1?2:0,maximumFractionDigits:2}); }
  var main=document.getElementById('gal-main'), mimg=document.getElementById('gal-img'), th=document.querySelectorAll('.gal-th button');
  var lb=document.getElementById('lb'), limg=document.getElementById('lb-img'), cnt=document.getElementById('lb-count');
  function show(n){ if(!pics.length) return; i=(n+pics.length)%pics.length; mimg.src=pics[i]; th.forEach(function(b,k){b.classList.toggle('on',k===i)}); if(lb.classList.contains('on')){limg.src=pics[i]; cnt.textContent=(i+1)+' / '+pics.length;} }
  function open(){ lb.classList.add('on'); document.body.style.overflow='hidden'; show(i); }
  function close(){ lb.classList.remove('on'); document.body.style.overflow=''; }
  th.forEach(function(b,k){ b.addEventListener('click',function(){ show(k); }); });
  if(pics.length>1){ ['l','r'].forEach(function(d){ var a=document.createElement('button'); a.className='gal-arr '+d; a.setAttribute('aria-label',d==='l'?'Foto anterior':'Foto siguiente'); a.textContent=d==='l'?'‹':'›'; a.addEventListener('click',function(e){ e.stopPropagation(); show(i+(d==='l'?-1:1)); }); main.appendChild(a); }); }
  var z=document.createElement('span'); z.className='gal-zoom'; z.textContent='🔍 Ver en grande'; main.appendChild(z);
  main.addEventListener('click',open);
  document.getElementById('lb-close').addEventListener('click',close);
  document.getElementById('lb-prev').addEventListener('click',function(e){e.stopPropagation();show(i-1)});
  document.getElementById('lb-next').addEventListener('click',function(e){e.stopPropagation();show(i+1)});
  lb.addEventListener('click',function(e){ if(e.target===lb) close(); });
  document.addEventListener('keydown',function(e){ if(!lb.classList.contains('on')) return; if(e.key==='Escape') close(); if(e.key==='ArrowLeft') show(i-1); if(e.key==='ArrowRight') show(i+1); });
  var x0=null; lb.addEventListener('touchstart',function(e){x0=e.touches[0].clientX},{passive:true});
  lb.addEventListener('touchend',function(e){ if(x0===null) return; var dx=e.changedTouches[0].clientX-x0; if(Math.abs(dx)>40) show(i+(dx<0?1:-1)); x0=null; });
  function pickVar(v){
    if(!v) return;
    document.querySelectorAll('button.vo').forEach(function(b){ b.classList.toggle('on', b.dataset.vid==String(v.id)); });
    if(typeof v.price==='number'){ document.getElementById('pp-price').textContent=fmt(v.price===ITEMP ? SALE : v.price); document.querySelectorAll('.old,.offp').forEach(function(e){ e.style.display = v.price===ITEMP ? '' : 'none'; }); }
    var st=document.getElementById('pp-stock'); st.textContent = v.stock>0 ? (v.stock>1 ? v.stock+' unidades disponibles' : 'Última unidad disponible') : 'Sin stock en esta variante';
    var ml=document.getElementById('pp-ml'); if(PERMA) ml.href = PERMA + (PERMA.indexOf('?')<0?'?':'&') + 'variation=' + v.id;
    if(v.pics && v.pics.length){ var k=pics.indexOf(v.pics[0]); if(k>=0) show(k); }
  }
  document.querySelectorAll('button.vo').forEach(function(b){ b.addEventListener('click',function(){ if(b.disabled||b.classList.contains('no')) return; pickVar(VARS.filter(function(v){return String(v.id)===b.dataset.vid})[0]); }); });
  var cur=document.querySelector('button.vo.on'); if(cur) pickVar(VARS.filter(function(v){return String(v.id)===cur.dataset.vid})[0]);
  if(pics.length<2){ document.getElementById('lb-prev').style.display='none'; document.getElementById('lb-next').style.display='none'; }
})();
</script>
</body></html>`;

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 's-maxage=1800, stale-while-revalidate=86400');
  return res.status(200).send(html);
}
