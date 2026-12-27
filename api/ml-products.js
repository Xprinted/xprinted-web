// api/ml-products.js
// Trae las publicaciones activas del vendedor con precio y stock en vivo.
// Maneja la renovación automática del token (si está por vencer, lo renueva solo).

const KV_URL = process.env.KV_REST_API_URL;
const KV_TOKEN = process.env.KV_REST_API_TOKEN;
const SITE_ID = 'MLA'; // Argentina

// Lee JSON de forma segura: si ML devuelve HTML (error/bloqueo), informa qué llamado falló.
async function readJson(res, label) {
  const txt = await res.text();
  try { return JSON.parse(txt); }
  catch { throw new Error(`${label} devolvió HTTP ${res.status} sin JSON: ${txt.slice(0, 160).replace(/\s+/g, ' ')}`); }
}

async function kvGet(key) {
  const res = await fetch(`${KV_URL}/get/${encodeURIComponent(key)}`, {
    headers: { Authorization: `Bearer ${KV_TOKEN}` }
  });
  if (!res.ok) throw new Error('KV get falló: ' + res.status);
  const data = await res.json();
  // Upstash devuelve { result: "<string JSON>" }
  if (!data.result) return null;
  try { return JSON.parse(data.result); } catch { return null; }
}

async function kvSet(key, value) {
  const res = await fetch(`${KV_URL}/set/${encodeURIComponent(key)}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${KV_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(value)
  });
  if (!res.ok) throw new Error('KV set falló: ' + res.status);
  return res.json();
}

// Devuelve un access_token válido, renovándolo si está por vencer.
async function getValidToken() {
  const token = await kvGet('ml_token');
  if (!token || !token.refresh_token) {
    throw new Error('NO_TOKEN'); // nunca se autorizó
  }

  // Si le quedan más de 5 minutos de vida, lo usamos tal cual
  if (token.expires_at && Date.now() < token.expires_at - 5 * 60 * 1000) {
    return token.access_token;
  }

  // Si no, lo renovamos con el refresh_token
  const refreshRes = await fetch('https://api.mercadolibre.com/oauth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      client_id: process.env.ML_CLIENT_ID,
      client_secret: process.env.ML_CLIENT_SECRET,
      refresh_token: token.refresh_token
    })
  });

  const data = await readJson(refreshRes, 'Renovación del token');
  if (!refreshRes.ok || !data.access_token) {
    throw new Error('REFRESH_FAILED');
  }

  const newToken = {
    access_token: data.access_token,
    refresh_token: data.refresh_token || token.refresh_token,
    user_id: data.user_id || token.user_id,
    expires_at: Date.now() + (data.expires_in * 1000)
  };
  await kvSet('ml_token', newToken);
  return newToken.access_token;
}

export default async function handler(req, res) {
  // Cache de 5 minutos en el borde para no golpear ML en cada visita
  // El CDN de Vercel sirve la última copia al instante y la renueva en segundo plano (cada 10 min como máximo)
  res.setHeader('Cache-Control', 's-maxage=600, stale-while-revalidate=604800');

  try {
    if (!KV_URL || !KV_TOKEN) throw new Error('KV no configurada');

    const token = await kvGet('ml_token');
    const accessToken = await getValidToken();

    // Diagnóstico: /api/ml-products?debug_reviews=MLA123 muestra la respuesta cruda de opiniones
    if (req.query && req.query.debug_reviews) {
      const id = String(req.query.debug_reviews).replace(/[^A-Z0-9]/gi, '');
      const out = {};
      for (const [name, url, auth] of [
        ['con_token', `https://api.mercadolibre.com/reviews/item/${id}?limit=1`, true],
        ['sin_token', `https://api.mercadolibre.com/reviews/item/${id}?limit=1`, false],
      ]) {
        const r = await fetch(url, auth ? { headers: { Authorization: `Bearer ${accessToken}` } } : {});
        out[name] = { status: r.status, body: (await r.text()).slice(0, 600) };
      }
      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).json(out);
    }
    const sellerId = token.user_id;

    // 1. Traer TODOS los IDs del vendedor (paginado): las ACTIVAS y también las PAUSADAS.
    //    Cuando una publicación se queda sin stock, ML la pausa automáticamente —
    //    las necesitamos para mostrarlas como AGOTADO con el botón "Avisame cuando vuelva".
    //    (Más abajo, las pausadas que todavía tienen stock —pausa manual del vendedor— se descartan.)
    let ids = [];
    const PAGE = 100;
    const MAX_ITEMS = 500; // tope de seguridad total
    for (const status of ['active', 'paused']) {
      let offset = 0;
      while (ids.length < MAX_ITEMS) {
        const searchRes = await fetch(
          `https://api.mercadolibre.com/users/${sellerId}/items/search?status=${status}&limit=${PAGE}&offset=${offset}`,
          { headers: { Authorization: `Bearer ${accessToken}` } }
        );
        const searchData = await readJson(searchRes, `Búsqueda de items (${status})`);
        if (!searchRes.ok) {
          if (status === 'paused') break; // sin pausadas no se rompe el catálogo
          return res.status(502).json({ error: 'Error al buscar items', detail: searchData });
        }
        const page = searchData.results || [];
        ids = ids.concat(page);
        const total = (searchData.paging && searchData.paging.total) || 0;
        offset += PAGE;
        if (page.length === 0 || offset >= total) break;
      }
    }

    if (ids.length === 0) {
      return res.status(200).json({ products: [] });
    }

    // Publicaciones que NO son repuestos de impresión 3D y no queremos mostrar en la web
    // (electrónica ajena, links de pago, impresoras completas). Una sola lista para todo el sitio:
    // catálogo, contadores de la home y las recomendaciones del asistente.
    const EXCLUDE = /link de pago|soic|ch341|amplificador|bluetooth|termostato|dimmer|hdmi|vga|displayport|step-?up|elevador|pickit|programador|arduino|esp32|nodemcu|starlink|zk-?pp|ne5532|tpa3116|irs2092|w3230|volt[ií]metro|usbacab|dvp16|\bplc\b|zoket|empalme|^impresora 3d/i;

    // 2. Traer los detalles (precio, stock, foto) de cada publicación
    const attributes = 'id,title,price,available_quantity,thumbnail,thumbnail_id,secure_thumbnail,pictures,permalink,status,sold_quantity,shipping,listing_type_id,family_name,user_product_id';
    // ML dio de baja el multiget /items?ids= (410 Gone): se piden de a uno, en tandas en paralelo.
    const processItem = (it) => {
            // Imagen en la mejor calidad posible.
            let img = '';
            if (Array.isArray(it.pictures) && it.pictures.length > 0) {
              const pic = it.pictures[0];
              img = pic.max_size || pic.secure_url || pic.url || '';
              if (pic.id) {
                img = `https://http2.mlstatic.com/D_NQ_NP_2X_${pic.id}-O.webp`;
              }
            }
            if (!img && it.thumbnail_id) {
              img = `https://http2.mlstatic.com/D_NQ_NP_2X_${it.thumbnail_id}-O.webp`;
            }
            if (!img) {
              img = (it.secure_thumbnail || it.thumbnail || '').replace('http://', 'https://');
            }
            // Segunda foto (para el efecto al pasar el mouse en el catálogo)
            let img2 = '';
            if (Array.isArray(it.pictures) && it.pictures[1] && it.pictures[1].id) {
              img2 = `https://http2.mlstatic.com/D_NQ_NP_2X_${it.pictures[1].id}-O.webp`;
            }
            // Pausada pero con stock = pausa manual del vendedor: no se muestra en la web.
            if (it.status === 'paused' && it.available_quantity > 0) return;
            // Fuera lo que no es repuesto 3D
            if (EXCLUDE.test(it.title || '')) return;
            products.push({
              id: it.id,
              title: it.title,
              price: it.price,          // precio de lista (puede quedar tachado si hay promo)
              sale_price: it.price,     // se sobrescribe abajo con el precio real de venta
              list_price: null,         // precio tachado, si hay promo
              stock: it.available_quantity,
              sold: it.sold_quantity,
              free_shipping: !!(it.shipping && it.shipping.free_shipping),
              full: !!(it.shipping && it.shipping.logistic_type === 'fulfillment'),
              rating: null,
              reviews: 0,
              thumbnail: img,
              img2,
              pics: Array.isArray(it.pictures) ? it.pictures.map((p) => p.id).filter(Boolean).slice(0, 10) : [],
              url: it.permalink,
              listing_type: it.listing_type_id,
              family: it.family_name || null
            });
    };
    let products = [];
    const fetchItem = async (id) => {
      try {
        const r = await fetch(
          `https://api.mercadolibre.com/items/${id}?attributes=${attributes}`,
          { headers: { Authorization: `Bearer ${accessToken}` } }
        );
        if (!r.ok) return null;
        return await readJson(r, 'Detalle de item');
      } catch { return null; }
    };
    const ITEM_CONC = 25;
    for (let i = 0; i < ids.length; i += ITEM_CONC) {
      const items = await Promise.all(ids.slice(i, i + ITEM_CONC).map(fetchItem));
      for (const it of items) if (it) processItem(it);
    }

    // 3. Para cada producto, consultar el precio REAL de venta (con promoción aplicada)
    //    Endpoint: /items/{id}/sale_price?context=channel_marketplace
    //    amount = precio final a pagar | regular_amount = precio de lista tachado (si hay promo)
    //    Con muchos productos, lo hacemos en tandas de 30 para no saturar la API de ML.
    const fetchSalePrice = async (p) => {
      try {
        const spRes = await fetch(
          `https://api.mercadolibre.com/items/${p.id}/sale_price?context=channel_marketplace`,
          { headers: { Authorization: `Bearer ${accessToken}` } }
        );
        if (!spRes.ok) return;
        const sp = await readJson(spRes, 'Precio de venta');
        if (sp && typeof sp.amount === 'number') {
          p.sale_price = sp.amount;
          // Si hay promo, regular_amount trae el precio original (más alto)
          if (sp.regular_amount && sp.regular_amount > sp.amount) {
            p.list_price = sp.regular_amount;
          }
        }
      } catch (e) { /* si falla, queda el precio de lista */ }
    };
    const CONC = 30;
    for (let i = 0; i < products.length; i += CONC) {
      await Promise.all(products.slice(i, i + CONC).map(fetchSalePrice));
    }

    // 4. Duplicados: la misma publicación existe en Clásica y en Premium (cuotas sin interés, más cara).
    //    Se muestra una sola: la de menor precio de venta (misma clave = mismo título).
    const norm = (t) => (t || '').toLowerCase().replace(/\s+/g, ' ').trim();
    const best = new Map();
    for (const p of products) {
      const k = norm(p.title);
      const cur = best.get(k);
      if (!cur) { best.set(k, p); continue; }
      const better = p.sale_price < cur.sale_price ||
        (p.sale_price === cur.sale_price && p.listing_type !== 'gold_pro' && cur.listing_type === 'gold_pro');
      if (better) {
        // conservar las ventas acumuladas más altas para el orden "más vendidos"
        p.sold = Math.max(p.sold || 0, cur.sold || 0);
        best.set(k, p);
      } else {
        cur.sold = Math.max(p.sold || 0, cur.sold || 0);
      }
    }
    products = [...best.values()];

    // 5. Valoraciones de cada publicación (puntaje promedio y cantidad de opiniones)
    const fetchReviews = async (p) => {
      try {
        const r = await fetch(
          `https://api.mercadolibre.com/reviews/item/${p.id}?limit=1`,
          { headers: { Authorization: `Bearer ${accessToken}` } }
        );
        if (!r.ok) return;
        const d = await readJson(r, 'Opiniones');
        const total = (d.paging && d.paging.total) || 0;
        if (total > 0 && typeof d.rating_average === 'number') {
          p.reviews = total;
          p.rating = Math.round(d.rating_average * 10) / 10;
        }
      } catch { /* sin opiniones */ }
    };
    for (let i = 0; i < products.length; i += CONC) {
      await Promise.all(products.slice(i, i + CONC).map(fetchReviews));
    }

    // Copia liviana del catálogo en KV: la usa la página de cada producto para mostrar sus variantes
    try {
      await kvSet('catalog_cache', { at: Date.now(), products: products.map((p) => ({ id: p.id, title: p.title, price: p.sale_price, list: p.list_price, stock: p.stock, family: p.family, img: p.thumbnail, full: p.full, sold: p.sold })) });
      await kvSet('catalog_full', { at: Date.now(), products });
    } catch (e) { /* no es crítico */ }

    return res.status(200).json({ products, count: products.length });
  } catch (err) {
    // Si ML falla, servimos la última copia buena guardada (así el catálogo nunca queda vacío)
    try {
      const snap = await kvGet('catalog_full');
      if (snap && Array.isArray(snap.products) && snap.products.length) {
        res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate=600');
        return res.status(200).json({ products: snap.products, count: snap.products.length, snapshot: snap.at });
      }
    } catch (e) { /* sin copia */ }
    if (err.message === 'NO_TOKEN') {
      return res.status(401).json({ error: 'No conectado con ML. Andá a /api/ml-auth para autorizar.' });
    }
    if (err.message === 'REFRESH_FAILED') {
      return res.status(401).json({ error: 'El token expiró y no se pudo renovar. Reautorizá en /api/ml-auth.' });
    }
    return res.status(500).json({ error: 'Error interno', detail: err.message });
  }
}
