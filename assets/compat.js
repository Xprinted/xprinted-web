/* assets/compat.js — ¿Este producto sirve para la impresora elegida?
   Se decide SOLO con la compatibilidad escrita en la descripción de cada publicación de Mercado Libre
   (la trae /api/ml-compat). Si una publicación no tiene ese dato, no se muestra como compatible.
   Expone: window.xpCompat = { load(), fits(id, printerName), matched(id, printerName), PRINTERS }
*/
(function () {
  'use strict';
  // Modelo normalizado (sin marca, minúsculas, sin guiones) → impresora del selector
  var RULES = {
    'Creality Ender-3 Series': /^ender 3( pro| v2| max|s| s)?$/,
    'Creality Ender 3 Neo / V2 Neo': /^ender 3 (v2 |max )?neo$/,
    'Creality Ender 3 S1 / Pro / Plus': /^ender 3 s1( pro| plus)?$/,
    'Creality Ender-3 V3 / V3 Plus / V3 SE / V3 KE': /^ender 3 v3( plus| se| ke)?$/,
    'Creality Ender-5 Series / Ender-6 / Ender-7': /^ender (5( pro| plus| s1| s)?|5s|6|7)$/,
    'Creality K1 / K2': /^(k1( max| c| se)?|k1c|k2( plus| pro)?)$/,
    'Creality Hi': /^hi( combo)?$/,
    'Creality CR-10 (todas)': /^cr 10/,
    'Creality CR-6 / CR-5 / CR-20': /^cr (6|5|20)\b/,
    'Bambu Lab A1 / A1 Mini': /^a1( mini)?( combo)?$/,
    'Bambu Lab X1 / P1 (Series)': /^(x1|x1c|x1e|p1p|p1s)( combo)?$/,
    'Bambu Lab H2D': /^h2[ds]\b/,
    'Anycubic Kobra 3 / Kobra S1': /^kobra (3|s1)\b/,
    'Artillery Sidewinder X1 / X2 / X3 / X4 / Genius / Genius Pro': /^(sidewinder x\d|genius|hornet)/,
    'Prusa i3': /^i3\b/,
    'Otras marcas': /^(anet|geeetech|tronxy|tevo|wanhao|v400|super racer|adventurer|adveture|ad5x|ad5m|creator 5|centauri|spark|i3 mega|chiron|vyper|kobra (max|plus)|4max|ender 2\b|cr x|cr m4|sermoon)/
  };
  // Herramientas y consumibles que sirven en cualquier impresora de filamento (así lo dice su descripción)
  var UNIVERSAL = /todas las impresoras|cualquier (tipo de )?(impresora|nozzle)|impresoras 3d (fdm|de filamento)|varillas lisas|\bpla\b.*\bpetg\b/i;
  var RESIN = /resina|halot|mars|photon|saturn|sonic|jupiter/i;

  var DATA = null, loading = null;
  function load() {
    if (DATA) return Promise.resolve(DATA);
    if (loading) return loading;
    loading = fetch('/api/ml-compat').then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) { DATA = (d && d.items) || {}; return DATA; })
      .catch(function () { DATA = {}; return DATA; });
    return loading;
  }
  function isUniversal(x) { return !!(x && x.c && UNIVERSAL.test(x.c) && !(x.m || []).some(function (m) { return RESIN.test(m); })); }
  // Modelos de la publicación que coinciden con la impresora elegida (texto tal cual la descripción)
  function matched(id, name) {
    var x = DATA && DATA[id], re = RULES[name];
    if (!x || !re || !x.m) return [];
    var out = [];
    for (var i = 0; i < x.m.length; i++) if (re.test(x.m[i])) out.push(x.d[i]);
    return out;
  }
  function fits(id, name) {
    var x = DATA && DATA[id];
    if (!x) return false;
    if (matched(id, name).length) return true;
    return isUniversal(x);
  }
  window.xpCompat = { load: load, fits: fits, matched: matched, isUniversal: function (id) { return isUniversal(DATA && DATA[id]); }, RULES: RULES };
})();
