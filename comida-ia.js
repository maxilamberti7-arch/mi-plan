/* Mi plan · cargar comidas con la cámara.
   - Foto del plato → la IA estima alimentos, gramos, calorías y macros.
   - Foto de la etiqueta → la IA lee la tabla nutricional.
   - Código de barras → se busca el producto en Open Food Facts (gratis, sin cuenta). */
(function () {
  'use strict';
  const APP = window.MiPlanApp;
  if (!APP) return;
  const Cloud = () => window.MiPlanCloud || {};
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const r0 = (n) => Math.round(+n || 0);
  const r1 = (n) => Math.round((+n || 0) * 10) / 10;

  /* ---------- BOTONES EN COMIDAS ---------- */
  const ICON = {
    foto: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>',
    etiqueta: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/></svg>',
    codigo: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6v12M7 6v12M10 6v12M14 6v12M16 6v12M20 6v12"/></svg>',
  };
  function montar() {
    if ($('cxFood')) return;
    let slot = $('comidaFotoSlot');
    if (!slot) {
      const ta = $('foodIn'); if (!ta) return;
      slot = document.createElement('div'); ta.insertAdjacentElement('afterend', slot);
    }
    const w = document.createElement('div'); w.id = 'cxFood'; w.className = 'cx-food';
    w.innerHTML = `<button type="button" class="btn alt sm" data-cf="foto">${ICON.foto}Foto del plato</button>` +
      `<button type="button" class="btn alt sm" data-cf="etiqueta">${ICON.etiqueta}Etiqueta</button>` +
      `<button type="button" class="btn alt sm" data-cf="codigo">${ICON.codigo}Código de barras</button>` +
      `<input type="file" accept="image/*" capture="environment" id="cfFile" hidden>`;
    slot.appendChild(w);
  }
  montar();

  /* ---------- FOTO → IA ---------- */
  let fotoModo = 'foto';
  async function achicar(file, max = 1280) {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((ok, mal) => { const i = new Image(); i.onload = () => ok(i); i.onerror = mal; i.src = url; });
      const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', 0.82).split(',')[1];
    } finally { URL.revokeObjectURL(url); }
  }
  function pedirCuenta() {
    const c = Cloud();
    if (c.ready) return false;
    APP.toast(c.on ? 'Para analizar fotos con IA, entrá a tu cuenta' : 'La IA con fotos se activa cuando la app tenga cuentas');
    if (c.on) { const b = $('cxBtn'); if (b) b.click(); }
    return true;
  }
  async function analizarFoto(file) {
    const msg = $('estMsg'), btns = document.querySelectorAll('#cxFood button');
    btns.forEach((b) => (b.disabled = true));
    msg.textContent = fotoModo === 'etiqueta' ? 'Leyendo la etiqueta…' : 'Mirando tu plato…';
    try {
      const imagen = await achicar(file);
      const aclaracion = ($('foodIn').value || '').trim();
      const r = await Cloud().invoke({ modo: fotoModo, imagen, mime: 'image/jpeg', texto: aclaracion });
      if (fotoModo === 'etiqueta') {
        msg.textContent = '';
        ficha({ nombre: r.producto || 'Producto', porcion: r.porcion_g, k: r.kcal_100, p: r.prot_100, c: r.carb_100, g: r.grasa_100, nota: r.nota, fuente: 'Leído de la etiqueta con IA' });
      } else {
        const items = (r.items || []).map(APP.cloudItem);
        if (!items.length) { msg.textContent = r.nota || 'No reconocí comida en la foto.'; return; }
        const txt = aclaracion || items.map((i) => i.nombre.replace(/\s*\(\d+ g\)$/, '')).join(', ');
        APP.setPending(txt, items, 'Estimado con IA desde la foto. Revisá y ajustá. ' + (r.nota || ''));
      }
    } catch (e) {
      msg.textContent = e.message || 'No se pudo analizar la foto';
    } finally { btns.forEach((b) => (b.disabled = false)); }
  }

  /* ---------- FICHA DE PRODUCTO (etiqueta o código) ---------- */
  let prod = null;
  function ficha(p) {
    prod = p;
    const g0 = p.porcion > 0 ? r0(p.porcion) : 100;
    const o = hoja('cfFicha');
    o.innerHTML = `<div class="cx-box" role="dialog" aria-modal="true" aria-labelledby="cfT">
      <div class="cx-head"><h2 id="cfT">${esc(p.nombre)}</h2><button class="cx-x" data-cf="cerrar" aria-label="Cerrar">×</button></div>
      <p class="mut">${esc(p.fuente)}${p.marca ? ' · ' + esc(p.marca) : ''}</p>
      <table class="cx-tabla"><tr><th></th><th>100 g</th><th id="cfCol">${g0} g</th></tr>
        ${[['Calorías', 'k', 'kcal'], ['Proteína', 'p', 'g'], ['Carbohidratos', 'c', 'g'], ['Grasas', 'g', 'g']].map(([n, k, u]) => `<tr><td>${n}</td><td>${p[k] == null ? '—' : r1(p[k]) + ' ' + u}</td><td data-cv="${k}"></td></tr>`).join('')}
      </table>
      <label class="cx-gramos">¿Cuánto comiste?<span><input type="number" inputmode="decimal" id="cfG" value="${g0}" min="1" max="3000"> g</span></label>
      ${p.porcion > 0 ? `<div class="chips cx-porc"><button data-cf="porc" data-g="${r0(p.porcion)}">1 porción (${r0(p.porcion)} g)</button><button data-cf="porc" data-g="${r0(p.porcion * 2)}">2 porciones</button><button data-cf="porc" data-g="100">100 g</button></div>` : ''}
      ${p.nota ? `<p class="mut">${esc(p.nota)}</p>` : ''}
      ${p.k == null ? '<p class="cx-msg">Este producto no tiene las calorías cargadas. Probá con una foto de la etiqueta.</p>' : ''}
      <div class="cx-row"><button class="btn alt sm" data-cf="cerrar">Cancelar</button><button class="btn sm" data-cf="sumar" ${p.k == null ? 'disabled' : ''}>Sumar al día</button></div>
    </div>`;
    recalcular();
  }
  function recalcular() {
    if (!prod) return;
    const g = Math.max(0, parseFloat(($('cfG') || {}).value) || 0), f = g / 100;
    const col = $('cfCol'); if (col) col.textContent = r0(g) + ' g';
    document.querySelectorAll('[data-cv]').forEach((td) => {
      const k = td.dataset.cv, v = prod[k];
      td.textContent = v == null ? '—' : (k === 'k' ? r0(v * f) + ' kcal' : r1(v * f) + ' g');
    });
  }
  function sumar() {
    const g = Math.max(0, parseFloat($('cfG').value) || 0), f = g / 100;
    APP.addMeal(`${prod.nombre} (${r0(g)} g)`, r0(prod.k * f), r0((prod.p || 0) * f), { carb: r0((prod.c || 0) * f), grasa: r0((prod.g || 0) * f) });
    cerrar('cfFicha');
  }

  /* ---------- CÓDIGO DE BARRAS ---------- */
  let stream = null, lector = null, loop = 0, buscando = false;
  async function escanear() {
    const o = hoja('cfScan');
    o.innerHTML = `<div class="cx-box" role="dialog" aria-modal="true" aria-labelledby="csT">
      <div class="cx-head"><h2 id="csT">Escaneá el código</h2><button class="cx-x" data-cf="cerrar" aria-label="Cerrar">×</button></div>
      <div class="cx-video"><video id="csV" playsinline muted autoplay></video><span class="cx-mira" aria-hidden="true"></span></div>
      <p class="cx-msg" id="csMsg" role="status">Apuntá la cámara al código de barras del envase.</p>
      <form id="csForm" class="cx-row"><input id="csCode" inputmode="numeric" pattern="[0-9]*" placeholder="O escribí el número" aria-label="Número del código de barras"><button class="btn sm" type="submit">Buscar</button></form>
    </div>`;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } }, audio: false });
      const v = $('csV'); v.srcObject = stream; await v.play();
      if ('BarcodeDetector' in window) {
        const fmts = await BarcodeDetector.getSupportedFormats().catch(() => []);
        const det = new BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e'].filter((f) => !fmts.length || fmts.includes(f)) });
        const tick = async () => {
          if (!stream) return;
          try { const r = await det.detect(v); if (r.length) return encontrado(r[0].rawValue); } catch (e) {}
          loop = setTimeout(tick, 250);
        };
        tick();
      } else {
        await cargarZXing();
        const Z = window.ZXing;
        const hints = new Map([[Z.DecodeHintType.POSSIBLE_FORMATS, [Z.BarcodeFormat.EAN_13, Z.BarcodeFormat.EAN_8, Z.BarcodeFormat.UPC_A, Z.BarcodeFormat.UPC_E]]]);
        lector = new Z.BrowserMultiFormatReader(hints, 250);
        lector.decodeFromStream(stream, v, (res) => { if (res && stream) encontrado(res.getText()); }).catch(() => {});
      }
    } catch (e) {
      const m = $('csMsg'); if (m) m.textContent = 'No pude abrir la cámara. Dale permiso o escribí el número que está abajo del código.';
    }
  }
  function cargarZXing() {
    if (window.ZXing) return Promise.resolve();
    return new Promise((ok, mal) => { const s = document.createElement('script'); s.src = 'vendor/zxing.min.js'; s.onload = ok; s.onerror = mal; document.head.appendChild(s); });
  }
  function pararCamara() {
    clearTimeout(loop);
    if (lector) { try { lector.reset(); } catch (e) {} lector = null; }
    if (stream) { stream.getTracks().forEach((t) => t.stop()); stream = null; }
  }
  async function encontrado(code) {
    code = String(code).replace(/\D/g, '');
    if (!code || buscando) return;
    buscando = true; pararCamara();
    if (navigator.vibrate) navigator.vibrate(60);
    const m = $('csMsg'); if (m) m.textContent = `Código ${code}: buscando el producto…`;
    try {
      const r = await fetch(`https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(code)}.json?fields=product_name,product_name_es,brands,serving_quantity,nutriments`);
      const j = r.ok ? await r.json() : null;
      if (!j || j.status !== 1 || !j.product) throw new Error('no');
      const p = j.product, n = p.nutriments || {};
      const kcal = n['energy-kcal_100g'] ?? (n.energy_100g != null ? n.energy_100g / 4.184 : null);
      cerrar('cfScan');
      ficha({ nombre: p.product_name_es || p.product_name || `Producto ${code}`, marca: p.brands, porcion: +p.serving_quantity || 0,
        k: kcal, p: n.proteins_100g, c: n.carbohydrates_100g, g: n.fat_100g, fuente: 'Open Food Facts' });
    } catch (e) {
      if (m) m.innerHTML = `No encontré el código ${esc(code)} en la base de productos. <button class="cx-link" data-cf="etiqueta">Sacale una foto a la etiqueta</button> o <button class="cx-link" data-cf="codigo">probá de nuevo</button>.`;
    } finally { buscando = false; }
  }

  /* ---------- HOJAS (overlays) ---------- */
  function hoja(id) {
    let o = $(id);
    if (!o) { o = document.createElement('div'); o.id = id; o.className = 'cx-gate cx-sheet'; document.body.appendChild(o); }
    o.hidden = false; document.documentElement.classList.add('cx-lock');
    return o;
  }
  function cerrar(id) {
    const o = $(id); if (o) o.hidden = true;
    if (id === 'cfScan') pararCamara();
    if (id === 'cfFicha') prod = null;
    if (!document.querySelector('.cx-gate:not([hidden])')) document.documentElement.classList.remove('cx-lock');
  }

  document.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-cf]'); if (!b) return;
    const a = b.dataset.cf;
    if (a === 'foto' || a === 'etiqueta') {
      if (b.closest('#cfScan')) cerrar('cfScan');
      if (pedirCuenta()) return;
      fotoModo = a; const f = $('cfFile'); f.value = ''; f.click();
    } else if (a === 'codigo') { escanear(); }
    else if (a === 'cerrar') { cerrar(b.closest('.cx-gate').id); }
    else if (a === 'porc') { $('cfG').value = b.dataset.g; recalcular(); }
    else if (a === 'sumar') { sumar(); }
  });
  document.addEventListener('change', (ev) => { if (ev.target.id === 'cfFile' && ev.target.files[0]) analizarFoto(ev.target.files[0]); });
  document.addEventListener('input', (ev) => { if (ev.target.id === 'cfG') recalcular(); });
  document.addEventListener('submit', (ev) => {
    if (ev.target.id !== 'csForm') return;
    ev.preventDefault(); const c = $('csCode').value.replace(/\D/g, '');
    if (c.length >= 8) encontrado(c); else { const m = $('csMsg'); if (m) m.textContent = 'El número tiene que tener 8 a 13 dígitos.'; }
  });
  document.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Escape') return;
    ['cfScan', 'cfFicha'].forEach((id) => { const o = $(id); if (o && !o.hidden) cerrar(id); });
  });
})();
