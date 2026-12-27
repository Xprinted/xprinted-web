// api/sitemap.js — sitemap.xml dinámico: páginas fijas + guías + una página por producto (desde el catálogo en vivo).
import { productPath } from './_ml.js';
const SITE = 'https://xprinted.com.ar';
const STATIC = ['/', '/catalogo.html', '/mejoras.html', '/guias.html', '/asistente.html', '/calculadora.html', '/comunidad.html', '/mayoristas.html', '/contacto.html', '/faq.html',
  '/guias/hotends.html', '/guias/nozzles.html', '/guias/camas.html', '/guias/termistores.html', '/guias/acoples.html', '/guias/coolers.html', '/guias/filamentos.html'];

export default async function handler(req, res) {
  let products = [];
  try {
    const r = await fetch(`https://${req.headers.host}/api/ml-products`);
    if (r.ok) products = (await r.json()).products || [];
  } catch (e) { /* solo páginas fijas */ }
  const today = new Date().toISOString().slice(0, 10);
  const urls = STATIC.map((p) => `<url><loc>${SITE}${p}</loc><lastmod>${today}</lastmod><priority>${p === '/' ? '1.0' : '0.8'}</priority></url>`)
    .concat(products.map((p) => `<url><loc>${SITE}${productPath(p)}</loc><lastmod>${today}</lastmod><priority>${p.stock > 0 ? '0.7' : '0.4'}</priority></url>`));
  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Cache-Control', 's-maxage=21600, stale-while-revalidate=86400');
  res.status(200).send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>`);
}
