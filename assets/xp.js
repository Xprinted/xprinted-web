/* xp.js — sello de confianza (reputación ML en vivo), newsletter y productos en vivo en las guías */
(function () {
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); };
  var money = function (n) { return '$' + Number(n).toLocaleString('es-AR', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 }); };
  var ICON = {
    medal: '<svg viewBox="0 0 24 24" fill="none" stroke="#E0A94A" stroke-width="2"><circle cx="12" cy="9" r="6"/><path d="M8.5 14 7 22l5-3 5 3-1.5-8"/></svg>',
    star: '<svg viewBox="0 0 24 24" fill="#E0A94A"><path d="m12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z"/></svg>',
    box: '<svg viewBox="0 0 24 24" fill="none" stroke="#9a9a9c" stroke-width="2"><path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="m3 8 9 5 9-5M12 13v8"/></svg>',
    bolt: '<svg viewBox="0 0 24 24" fill="#00a650"><path d="M13 2 4 14h7l-1 8 9-12h-7z"/></svg>',
    shield: '<svg viewBox="0 0 24 24" fill="none" stroke="#4ec87a" stroke-width="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/></svg>'
  };

  // ── 1. Sello de confianza arriba de todo ──
  function trustBar() {
    var header = document.querySelector('header');
    if (!header || document.querySelector('.xp-trust')) return;
    var bar = document.createElement('div');
    bar.className = 'xp-trust';
    var base = [
      '<span class="xp-trust-it">' + ICON.box + '<b>+100.000 ventas</b> en 8 años</span>',
      '<span class="xp-trust-sep xp-trust-hide-m"></span><span class="xp-trust-it xp-trust-hide-m">' + ICON.bolt + 'Envíos <b>Full</b> a todo el país</span>',
      '<span class="xp-trust-sep xp-trust-hide-m"></span><span class="xp-trust-it xp-trust-hide-m">' + ICON.shield + '<b>Tienda oficial</b> en Mercado Libre</span>'
    ];
    var render = function (pre) { bar.innerHTML = '<div class="xp-trust-in">' + pre.concat(base).join('') + '</div>'; };
    render([]);
    header.parentNode.insertBefore(bar, header);
    fetch('/api/ml-reputation').then(function (r) { return r.json(); }).then(function (d) {
      var pre = [];
      if (d && d.medal) pre.push('<span class="xp-trust-it xp-trust-medal">' + ICON.medal + '<b>' + esc(d.medal) + '</b></span><span class="xp-trust-sep"></span>');
      if (pre.length) render(pre);
    }).catch(function () {});
  }

  // ── 2. Newsletter antes del footer ──
  function newsletter() {
    var footer = document.querySelector('footer');
    if (!footer || document.querySelector('.xp-news')) return;
    var sec = document.createElement('section');
    sec.className = 'xp-news';
    sec.innerHTML = '<div class="xp-news-in"><div><div class="xp-news-k">NOVEDADES Y OFERTAS</div>' +
      '<h3>Enterate primero<br><em>de lo que llega.</em></h3>' +
      '<p>Ofertas, ingresos de stock y productos nuevos para tu impresora, directo a tu mail. Sin spam: solo cuando hay algo que vale la pena.</p></div>' +
      '<div><form class="xp-news-form" novalidate><input type="email" name="email" placeholder="Tu email" autocomplete="email" aria-label="Tu email" required>' +
      '<button type="submit">Suscribirme</button></form>' +
      '<div class="xp-news-msg" aria-live="polite"></div><div class="xp-news-legal">Podés darte de baja cuando quieras desde el link de cada mail.</div></div></div>';
    footer.parentNode.insertBefore(sec, footer);
    var form = sec.querySelector('form'), msg = sec.querySelector('.xp-news-msg'), btn = form.querySelector('button');
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var email = form.email.value.trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { msg.textContent = 'Revisá el email.'; msg.className = 'xp-news-msg err'; return; }
      btn.disabled = true;
      fetch('/api/newsletter', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: email, page: location.pathname }) })
        .then(function (r) { if (!r.ok) throw 0; return r.json(); })
        .then(function () { msg.textContent = '¡Listo! Ya estás suscripto.'; msg.className = 'xp-news-msg ok'; form.reset(); if (window.gtag) gtag('event', 'newsletter_signup'); })
        .catch(function () { msg.textContent = 'No pudimos anotarte. Probá de nuevo en un rato.'; msg.className = 'xp-news-msg err'; })
        .then(function () { btn.disabled = false; });
    });
  }

  // ── 3. Productos en vivo dentro de las guías ──
  var GUIDES = {
    '/guias/hotends.html':     { re: /hotend/i, q: 'hotend' },
    '/guias/nozzles.html':     { re: /nozzle|boquilla/i, q: 'nozzle' },
    '/guias/camas.html':       { re: /\bcama\b|base magn|plataforma de vidrio/i, q: 'cama' },
    '/guias/termistores.html': { re: /termistor|resistencia|calefactor|calentador/i, q: 'termistor' },
    '/guias/acoples.html':     { re: /acople|teflon|tefl[oó]n|ptfe|racor|capricorn/i, q: 'acople' },
    '/guias/coolers.html':     { re: /cooler|ventilador|\bfan\b/i, q: 'cooler' }
  };
  function prodPath(p) {
    var slug = String(p.title || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/-\s*xprinted.*$/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
    return '/p/' + slug + '-' + String(p.id).toLowerCase();
  }
  function card(p) {
    var inStock = p.stock > 0;
    var price = typeof p.sale_price === 'number' ? p.sale_price : p.price;
    var hasOff = p.list_price && p.list_price > price;
    var off = hasOff ? Math.round((1 - price / p.list_price) * 100) : 0;
    var sold = p.sold > 0 ? '<span class="xg-sold">' + Number(p.sold).toLocaleString('es-AR') + ' vendidos</span>' : '';
    return '<a class="xg-card" href="' + esc(prodPath(p)) + '">' +
      '<div class="xg-img"><img src="' + esc(p.thumbnail) + '" alt="' + esc(p.title) + '" loading="lazy" onerror="this.style.opacity=0.15;this.onerror=null;">' +
      '<span class="xg-stock ' + (inStock ? 'in' : 'out') + '">' + (inStock ? 'STOCK' : 'AGOTADO') + '</span>' +
      (hasOff ? '<span class="xg-off">' + off + '% OFF</span>' : '') + '</div>' +
      '<div class="xg-body"><h4>' + esc(p.title) + '</h4>' + sold +
      '<div class="xg-price">' + (hasOff ? '<span class="xg-old">' + money(p.list_price) + '</span>' : '') + '<b>' + money(price) + '</b></div>' +
      (p.full ? '<div class="xg-full"><span><svg viewBox="0 0 24 24"><path d="M13 2 4 14h7l-1 8 9-12h-7z"/></svg>FULL</span>Envío rápido</div>' : '') +
      '<div class="xg-go">Ver producto <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M5 12h14M13 6l6 6-6 6"/></svg></div></div></a>';
  }
  function liveGuides() {
    var cfg = GUIDES[location.pathname.replace(/\/$/, '')];
    var grid = document.getElementById('prod-grid');
    if (!cfg || !grid) return;
    grid.innerHTML = '<div class="xp-live-empty">Cargando productos en vivo…</div>';
    var allLink = document.querySelector('#productos .link-all');
    if (allLink) { allLink.href = '/catalogo.html?q=' + encodeURIComponent(cfg.q); allLink.removeAttribute('target'); allLink.firstChild.textContent = 'Ver todos en el catálogo '; }
    fetch('/api/ml-products').then(function (r) { return r.json(); }).then(function (d) {
      var list = (d.products || []).filter(function (p) { return cfg.re.test(p.title || ''); });
      list.sort(function (a, b) { return ((b.stock > 0) - (a.stock > 0)) || ((b.sold || 0) - (a.sold || 0)); });
      // Una sola tarjeta por producto: las variantes (0.2 / 0.4 / 0.6 mm…) se agrupan
      var seen = {};
      list = list.filter(function (p) {
        var k = String(p.title || '').toLowerCase().replace(/\s*-\s*xprinted.*$/, '').replace(/\s+/g, ' ').trim();
        if (seen[k]) return false; seen[k] = 1; return true;
      });
      var shown = list.slice(0, 8);
      if (!shown.length) { grid.innerHTML = '<div class="xp-live-empty">Mirá todos los productos en el <a href="/catalogo.html" style="color:#E0A94A">catálogo</a>.</div>'; return; }
      grid.classList.add('xg-grid');
      grid.innerHTML = shown.map(card).join('');
      if (list.length > shown.length) {
        var more = document.createElement('div'); more.className = 'xp-live-more';
        more.innerHTML = '<a href="/catalogo.html?q=' + encodeURIComponent(cfg.q) + '">Ver los ' + list.length + ' productos en el catálogo →</a>';
        grid.parentNode.insertBefore(more, grid.nextSibling);
      }
    }).catch(function () { grid.innerHTML = '<div class="xp-live-empty">Mirá todos los productos en el <a href="/catalogo.html" style="color:#E0A94A">catálogo</a>.</div>'; });
  }


  // ── 4. Botón flotante de sugerencias para la web ──
  function suggest() {
    if (document.querySelector('.xp-sug-btn')) return;
    var btn = document.createElement('button');
    btn.className = 'xp-sug-btn'; btn.type = 'button'; btn.setAttribute('aria-label', 'Dejar una sugerencia');
    btn.innerHTML = '<span>💡</span>Sugerencias';
    var ov = document.createElement('div');
    ov.className = 'xp-sug-ov'; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-label', 'Sugerencias para la web');
    ov.innerHTML = '<form class="xp-sug-box" novalidate><button type="button" class="xp-sug-x" aria-label="Cerrar">✕</button>' +
      '<div class="xp-sug-k">TU OPINIÓN NOS SIRVE</div><h4>¿Qué te gustaría que tenga la web?</h4>' +
      '<p>Una herramienta, una guía, algo que te costó encontrar… Lo leemos todo.</p>' +
      '<textarea name="texto" rows="4" maxlength="600" placeholder="Ej: un comparador de hotends, guía para calibrar la cama…" required></textarea>' +
      '<input name="contacto" maxlength="120" placeholder="Tu email o WhatsApp (opcional)">' +
      '<button type="submit" class="xp-sug-send">Enviar sugerencia</button><div class="xp-sug-msg" aria-live="polite"></div></form>';
    document.body.appendChild(btn); document.body.appendChild(ov);
    var form = ov.querySelector('form'), msg = ov.querySelector('.xp-sug-msg'), send = ov.querySelector('.xp-sug-send');
    var open = function () { ov.classList.add('on'); setTimeout(function () { form.texto.focus(); }, 50); };
    var close = function () { ov.classList.remove('on'); };
    btn.addEventListener('click', open);
    ov.querySelector('.xp-sug-x').addEventListener('click', close);
    ov.addEventListener('click', function (e) { if (e.target === ov) close(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var t = form.texto.value.trim();
      if (t.length < 3) { msg.textContent = 'Contanos un poco más.'; msg.className = 'xp-sug-msg err'; return; }
      send.disabled = true;
      fetch('/api/sugerencias', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tipo: 'web', texto: t, contacto: form.contacto.value.trim(), page: location.pathname }) })
        .then(function (r) { if (!r.ok) throw 0; msg.textContent = '¡Gracias! Ya nos llegó.'; msg.className = 'xp-sug-msg ok'; form.reset(); if (window.gtag) gtag('event', 'sugerencia_web'); setTimeout(close, 1600); })
        .catch(function () { msg.textContent = 'No pudimos enviarla. Probá de nuevo en un rato.'; msg.className = 'xp-sug-msg err'; })
        .then(function () { send.disabled = false; });
    });
  }

  // ── 5. Max flotante con globito (abajo a la izquierda) ──
  function maxFab() {
    if (/asistente/.test(location.pathname) || document.querySelector('.xp-max')) return;
    var onProduct = /^\/p\//.test(location.pathname);
    var txt = onProduct ? '¿No sabés si este repuesto le va a tu impresora? <b>Preguntale a Max.</b>'
                        : '¿No sabés qué repuesto lleva tu impresora? <b>Te ayudo a elegir.</b>';
    var w = document.createElement('div'); w.className = 'xp-max';
    w.innerHTML = '<div class="xp-max-bub" role="status"><button type="button" class="xp-max-x" aria-label="Cerrar mensaje">✕</button>' +
      '<a href="/asistente.html"><span class="xp-max-k">Max · Asistente 3D</span>' + txt + '</a></div>' +
      '<a class="xp-max-btn" href="/asistente.html" aria-label="Hablar con Max, el asistente de XPRINTED">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M12 3l1.9 5.8L20 10.7l-5.1 1.9L12 18l-1.9-5.4L5 10.7l6.1-1.9L12 3z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8L19 15z"/></svg><span class="xp-max-dot"></span></a>';
    document.body.appendChild(w);
    var closed = false; try { closed = sessionStorage.getItem('xp_max_x') === '1'; } catch (e) {}
    if (!closed) setTimeout(function () { w.classList.add('on'); if (window.innerWidth <= 600) setTimeout(function () { w.classList.remove('on'); }, 9000); }, 3500);
    w.querySelector('.xp-max-x').addEventListener('click', function () {
      w.classList.remove('on'); try { sessionStorage.setItem('xp_max_x', '1'); } catch (e) {}
    });
    w.addEventListener('click', function (e) { if (e.target.closest('a') && window.gtag) gtag('event', 'max_fab_click'); });
  }
  function init() { trustBar(); newsletter(); liveGuides(); suggest(); maxFab(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
