/* Mi plan · perfil de cada usuario y panel de admin.
   - "Mi perfil y plan": datos personales, meta y días; la app calcula calorías, proteína y agua (editables).
   - Bienvenida: la primera vez que alguien entra sin perfil, se le pide armar su plan.
   - Panel de admin: usuarios, actividad, uso de IA, roles y topes. */
(function () {
  'use strict';
  const APP = window.MiPlanApp;
  if (!APP) return;
  const Cloud = () => window.MiPlanCloud || {};
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (n) => Math.round(n).toLocaleString('es-AR');
  const fmt1 = (n) => (Math.round(n * 10) / 10).toLocaleString('es-AR');
  const DIAS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
  const ORDEN = [1, 2, 3, 4, 5, 6, 0];
  const SESIONES = ['torsoA', 'piernasA', 'torsoB', 'piernasB', 'kb', 'kb'];
  const ACT = { baja: ['Poco activo', 'Trabajo sentado, camino poco', 1.35], media: ['Activo', 'Entreno 3-4 veces y camino', 1.5], alta: ['Muy activo', 'Entreno fuerte casi todos los días o trabajo físico', 1.65] };
  const S = () => APP.S;
  const cfg = (k) => APP.cfg(k);
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());

  /* ---------- CÁLCULO DEL PLAN ---------- */
  function calcular(p) {
    const peso = +p.peso, meta = +p.metaPeso, alt = +p.altura, edad = +p.edad;
    if (!(peso > 30 && alt > 120 && edad >= 14)) return null;
    const bmr = 10 * peso + 6.25 * alt - 5 * edad + (p.sexo === 'm' ? -161 : 5);
    const tdee = bmr * (ACT[p.actividad] || ACT.media)[2];
    const semanas = Math.max(1, (new Date(p.metaFecha) - new Date()) / (7 * 864e5));
    const bajar = Math.max(0, peso - meta);
    let ritmo = bajar / semanas;                         // kg por semana
    const tope = peso * 0.01;                             // no más de 1% del peso por semana
    const rapido = ritmo > tope;
    ritmo = Math.min(ritmo, tope);
    let deficit = Math.min(1000, ritmo * 7700 / 7);
    const piso = p.sexo === 'm' ? 1300 : 1600;
    let prom = Math.max(piso, tdee - deficit);
    deficit = tdee - prom;
    const nSal = (p.salidaDias || []).length;
    const base = Math.round(prom * 7 / (7 + 0.45 * nSal) / 10) * 10;
    const salida = nSal ? Math.round(base * 1.45 / 10) * 10 : base;
    const prot = Math.round(1.8 * (meta && meta < peso ? meta : peso) / 5) * 5;
    const agua = Math.min(4000, Math.max(2000, Math.round(peso * 33 / 250) * 250));
    return { bmr: Math.round(bmr), tdee: Math.round(tdee), ritmo: deficit * 7 / 7700, rapido, base, salida, prot, agua, semanas };
  }

  /* ---------- FORMULARIO ---------- */
  let borrador = null, manual = false, bienvenida = false;
  function valoresActuales() {
    const c = S().config || {}, pf = c.perfil || {};
    const sal = cfg('salidaDias') || [5, 6];
    const sem = cfg('kcalSemana'), ks = cfg('kcalSalida'), n = sal.length;
    const entreno = c.entreno || { 1: 'torsoA', 2: 'piernasA', 4: 'torsoB', 5: 'piernasB', 6: 'kb' };
    return {
      nombre: pf.nombre || (Cloud().perfil && Cloud().perfil.nombre) || '',
      sexo: pf.sexo || 'h', edad: pf.edad || '', altura: pf.altura || '',
      peso: pf.peso || APP.lastPeso() || '', metaPeso: c.metaPeso || pf.metaPeso || '',
      metaFecha: c.metaFecha || ymd(new Date(Date.now() + 120 * 864e5)),
      actividad: pf.actividad || 'media', salidaDias: sal.slice(),
      diasEntreno: Object.keys(entreno).filter((k) => entreno[k]).map(Number),
      base: n < 7 ? Math.round((sem - n * ks) / (7 - n) / 10) * 10 : ks, salida: ks,
      prot: cfg('prot') || 160, agua: cfg('aguaMeta'),
    };
  }
  function abrir(esBienvenida) {
    bienvenida = !!esBienvenida;
    borrador = valoresActuales();
    const tieneHistoria = Object.keys(S().dias).length > 3 || (S().config || {}).perfil;
    manual = !!tieneHistoria; // si ya venía usando la app, se respetan sus números hasta que pida recalcular
    pintar();
  }
  function hoja() {
    let o = $('pfHoja');
    if (!o) { o = document.createElement('div'); o.id = 'pfHoja'; o.className = 'cx-gate cx-sheet'; document.body.appendChild(o); }
    o.hidden = false; document.documentElement.classList.add('cx-lock');
    return o;
  }
  function cerrar(id) {
    const o = $(id); if (o) o.hidden = true;
    if (!document.querySelector('.cx-gate:not([hidden])')) document.documentElement.classList.remove('cx-lock');
  }
  const chipsDias = (name, sel) => `<div class="pf-dias" role="group">${ORDEN.map((d) => `<button type="button" class="${sel.includes(d) ? 'on' : ''}" data-pfdia="${name}" data-d="${d}" aria-pressed="${sel.includes(d)}">${DIAS[d]}</button>`).join('')}</div>`;
  function pintar() {
    const b = borrador, o = hoja();
    o.innerHTML = `<div class="cx-box pf-box" role="dialog" aria-modal="true" aria-labelledby="pfT">
      <div class="cx-head"><h2 id="pfT">${bienvenida ? 'Armemos tu plan' : 'Mi perfil y plan'}</h2><button class="cx-x" data-pf="cerrar" aria-label="Cerrar">×</button></div>
      ${bienvenida ? '<p class="mut">Con estos datos la app calcula tus calorías, proteína y agua. Después podés cambiar todo desde Ajustes.</p>' : ''}
      <form id="pfForm" novalidate>
        <h3 class="cx-sub">Sobre vos</h3>
        <label>Nombre<input id="pf_nombre" value="${esc(b.nombre)}" autocomplete="given-name"></label>
        <div class="pf-grid">
          <label>Sexo<select id="pf_sexo"><option value="h"${b.sexo === 'h' ? ' selected' : ''}>Hombre</option><option value="m"${b.sexo === 'm' ? ' selected' : ''}>Mujer</option></select></label>
          <label>Edad<input id="pf_edad" type="number" inputmode="numeric" min="14" max="99" value="${esc(b.edad)}"></label>
          <label>Altura (cm)<input id="pf_altura" type="number" inputmode="numeric" min="120" max="230" value="${esc(b.altura)}"></label>
          <label>Peso hoy (kg)<input id="pf_peso" type="number" inputmode="decimal" step="0.1" min="30" max="300" value="${esc(b.peso)}"></label>
        </div>
        <label>Actividad<select id="pf_actividad">${Object.entries(ACT).map(([k, v]) => `<option value="${k}"${b.actividad === k ? ' selected' : ''}>${v[0]} · ${v[1]}</option>`).join('')}</select></label>
        <h3 class="cx-sub">Tu meta</h3>
        <div class="pf-grid">
          <label>Peso meta (kg)<input id="pf_metaPeso" type="number" inputmode="decimal" step="0.1" min="30" max="300" value="${esc(b.metaPeso)}"></label>
          <label>Para cuándo<input id="pf_metaFecha" type="date" value="${esc(b.metaFecha)}"></label>
        </div>
        <h3 class="cx-sub">Tu semana</h3>
        <p class="pf-lbl">Días que entrenás</p>${chipsDias('diasEntreno', b.diasEntreno)}
        <p class="pf-lbl">Días de salida o comida libre (más calorías)</p>${chipsDias('salidaDias', b.salidaDias)}
        <div id="pfPlan" class="pf-plan" aria-live="polite"></div>
        <p class="cx-msg" id="pfMsg" role="status"></p>
        <div class="cx-row"><button type="button" class="btn alt sm" data-pf="cerrar">${bienvenida ? 'Más tarde' : 'Cancelar'}</button><button class="btn sm" type="submit">Guardar mi plan</button></div>
      </form>
    </div>`;
    plan();
  }
  function leer() {
    const b = borrador;
    for (const k of ['nombre', 'sexo', 'edad', 'altura', 'peso', 'actividad', 'metaPeso', 'metaFecha']) { const el = $('pf_' + k); if (el) b[k] = el.value.trim(); }
    for (const k of ['base', 'salida', 'prot', 'agua']) { const el = $('pf_' + k); if (el && el.value) b[k] = +el.value; }
    if ($('pf_agua') && $('pf_agua').value) b.agua = Math.round(parseFloat(String($('pf_agua').value).replace(',', '.')) * 1000);
  }
  function plan() {
    leer();
    const b = borrador, c = calcular(b), el = $('pfPlan'); if (!el) return;
    if (c && !manual) Object.assign(b, { base: c.base, salida: c.salida, prot: c.prot, agua: c.agua });
    const nSal = b.salidaDias.length;
    el.innerHTML = `<h3 class="cx-sub">Tu plan</h3>` +
      (c ? `<p class="mut">Gastás unas <b>${fmt(c.tdee)} kcal</b> por día. ${+b.peso > +b.metaPeso ? `Para ${fmt1(b.metaPeso)} kg ${c.rapido ? 'el plazo es muy corto: te propongo bajar <b>' + fmt1(c.ritmo) + ' kg por semana</b>, que es lo saludable, así que vas a llegar un poco después.' : 'tenés que bajar unos <b>' + fmt1(Math.max(0, b.peso - b.metaPeso) / c.semanas) + ' kg por semana</b>.'}` : 'Tu meta es mantener el peso.'}</p>`
        : '<p class="mut">Completá edad, altura y peso para calcular tu plan.</p>') +
      `<div class="pf-grid">
        <label>Calorías días normales<input id="pf_base" type="number" inputmode="numeric" step="10" value="${esc(b.base)}"></label>
        ${nSal ? `<label>Calorías días de salida<input id="pf_salida" type="number" inputmode="numeric" step="10" value="${esc(b.salida)}"></label>` : ''}
        <label>Proteína (g por día)<input id="pf_prot" type="number" inputmode="numeric" step="5" value="${esc(b.prot)}"></label>
        <label>Agua (litros por día)<input id="pf_agua" type="number" inputmode="decimal" step="0.25" value="${esc(fmt1((b.agua || 3000) / 1000).replace(',', '.'))}"></label>
      </div>
      <p class="mut">Total semanal: ${fmt(b.base * (7 - nSal) + (nSal ? b.salida : 0) * nSal)} kcal.${c && manual ? ' <button type="button" class="cx-link" data-pf="recalcular">Usar lo calculado</button>' : ''}</p>`;
  }
  async function guardar() {
    leer();
    const b = borrador, m = $('pfMsg');
    if (!(+b.peso > 30) || !(+b.metaPeso > 30)) { m.textContent = 'Completá tu peso de hoy y tu peso meta.'; return; }
    if (!b.metaFecha || b.metaFecha <= ymd(new Date())) { m.textContent = 'La fecha de la meta tiene que ser más adelante.'; return; }
    if (!(b.base >= 1000 && b.base <= 5000)) { m.textContent = 'Revisá las calorías de los días normales.'; return; }
    if (!b.diasEntreno.length) { m.textContent = 'Elegí al menos un día de entreno.'; return; }
    const entreno = {}; ORDEN.filter((d) => b.diasEntreno.includes(d)).forEach((d, i) => { entreno[d] = SESIONES[Math.min(i, SESIONES.length - 1)]; });
    const nSal = b.salidaDias.length, salida = nSal ? b.salida : b.base;
    APP.setConfig({
      perfil: { nombre: b.nombre, sexo: b.sexo, edad: +b.edad || null, altura: +b.altura || null, peso: +b.peso, actividad: b.actividad, actualizado: ymd(new Date()) },
      metaPeso: +b.metaPeso, metaFecha: b.metaFecha, salidaDias: b.salidaDias.slice().sort(), entreno,
      kcalSemana: b.base * (7 - nSal) + salida * nSal, kcalSalida: salida, prot: b.prot, aguaMeta: b.agua || 3000,
    });
    if (!APP.lastPeso() && APP.setMedida) APP.setMedida(ymd(new Date()), { fecha: ymd(new Date()), peso: +b.peso });
    const c = Cloud();
    if (c.ready && b.nombre && c.sb) { c.sb.from('perfiles').update({ nombre: b.nombre }).eq('id', c.user.id).then(() => {}); if (c.perfil) c.perfil.nombre = b.nombre; }
    cerrar('pfHoja'); APP.toast('Listo, tu plan quedó guardado'); pintarSlots();
  }

  /* ---------- PANEL DE ADMIN ---------- */
  let usuarios = [], filtro = '';
  const hace = (t) => {
    if (!t) return 'nunca';
    const m = (Date.now() - new Date(t)) / 60000;
    return m < 60 ? 'hace ' + Math.max(1, Math.round(m)) + ' min' : m < 1440 ? 'hace ' + Math.round(m / 60) + ' h' : 'hace ' + Math.round(m / 1440) + ' d';
  };
  async function admin() {
    const o = $('pfAdmin') || (() => { const x = document.createElement('div'); x.id = 'pfAdmin'; x.className = 'cx-gate'; document.body.appendChild(x); return x; })();
    o.hidden = false; document.documentElement.classList.add('cx-lock');
    o.innerHTML = `<div class="cx-box pf-admin" role="dialog" aria-modal="true" aria-labelledby="paT">
      <div class="cx-head"><h2 id="paT">Panel de admin</h2><button class="cx-x" data-pf="cerrar-admin" aria-label="Cerrar">×</button></div>
      <div id="paStats" class="pf-stats"></div>
      <input id="paQ" type="search" placeholder="Buscar por email o nombre" aria-label="Buscar usuario" value="${esc(filtro)}">
      <div id="paList" class="mut">Cargando…</div>
      <p class="mut pf-nota">Para borrar una cuenta o cambiar un email: <a href="https://supabase.com/dashboard/project/${esc((window.MIPLAN_CONFIG || {}).supabaseUrl?.match(/\/\/([^.]+)/)?.[1] || '')}/auth/users" target="_blank" rel="noopener">Supabase → Authentication → Users</a>.</p>
    </div>`;
    const { data, error } = await Cloud().sb.rpc('admin_resumen');
    if (error) {
      $('paList').innerHTML = /admin_resumen|function/i.test(error.message) && !/Solo un admin/.test(error.message)
        ? 'Falta correr el último script en Supabase (admin-resumen). Pedímelo y te lo paso.' : esc(error.message);
      return;
    }
    usuarios = data || []; lista();
  }
  function lista() {
    const st = $('paStats'), el = $('paList'); if (!el) return;
    const sem = Date.now() - 7 * 864e5;
    const activos = usuarios.filter((u) => u.ultimo_registro && new Date(u.ultimo_registro) > sem).length;
    const ia = usuarios.reduce((a, u) => a + (+u.ia_24h || 0), 0);
    st.innerHTML = `<div><b>${usuarios.length}</b><span>usuarios</span></div><div><b>${activos}</b><span>activos 7 días</span></div><div><b>${ia}</b><span>consultas IA 24 h</span></div>`;
    const q = filtro.toLowerCase(), me = Cloud().user && Cloud().user.id;
    const vis = usuarios.filter((u) => !q || (u.email || '').toLowerCase().includes(q) || (u.nombre || '').toLowerCase().includes(q));
    el.innerHTML = vis.length ? vis.map((u) => `<div class="pf-user">
        <div class="pf-uhead"><b>${esc(u.nombre || u.email || 'Sin nombre')}</b>${u.rol === 'admin' ? '<span class="pf-badge">admin</span>' : ''}${u.id === me ? '<span class="pf-badge alt">vos</span>' : ''}</div>
        <small>${esc(u.email || '')}</small>
        <div class="pf-umeta"><span>Último ingreso: ${hace(u.ultimo_ingreso)}</span><span>Último registro: ${hace(u.ultimo_registro)}</span><span>${fmt(u.dias_registrados || 0)} días con datos</span><span>IA: ${u.ia_24h || 0}/${u.ia_por_dia} hoy</span><span>${u.tiene_perfil ? 'Plan armado' : 'Sin plan todavía'}</span><span>Alta: ${esc(String(u.creado).slice(0, 10))}</span></div>
        ${u.id === me ? '' : `<div class="cx-ctl"><label class="pf-mini">Rol<select data-parol="${esc(u.id)}"><option value="usuario"${u.rol === 'usuario' ? ' selected' : ''}>Usuario</option><option value="admin"${u.rol === 'admin' ? ' selected' : ''}>Admin</option></select></label><label class="pf-mini">IA por día<input type="number" inputmode="numeric" min="0" max="1000" value="${esc(u.ia_por_dia)}" data-patope="${esc(u.id)}"></label><button class="btn alt sm" data-pf="guardar-user" data-id="${esc(u.id)}">Guardar</button></div>`}
      </div>`).join('') : '<p class="mut">No hay usuarios que coincidan.</p>';
  }
  async function guardarUsuario(btn) {
    const id = btn.dataset.id, rol = document.querySelector(`[data-parol="${id}"]`).value, tope = parseInt(document.querySelector(`[data-patope="${id}"]`).value, 10);
    btn.disabled = true;
    const { error } = await Cloud().sb.rpc('admin_actualizar', { usuario: id, nuevo_rol: rol, nuevo_tope: isNaN(tope) ? 30 : tope });
    btn.disabled = false;
    if (error) { APP.toast(error.message); return; }
    const u = usuarios.find((x) => x.id === id); if (u) { u.rol = rol; u.ia_por_dia = isNaN(tope) ? 30 : tope; }
    APP.toast('Usuario actualizado'); lista();
  }

  /* ---------- LUGARES EN LA INTERFAZ ---------- */
  function pintarSlots() {
    const c = S().config || {}, pf = c.perfil;
    const ps = $('perfilSlot');
    if (ps) {
      const n = (cfg('salidaDias') || []).length, sem = cfg('kcalSemana'), base = n < 7 ? Math.round((sem - n * cfg('kcalSalida')) / (7 - n) / 10) * 10 : cfg('kcalSalida');
      ps.innerHTML = `<div class="card pf-card"><div class="cx-head"><h3>Mi perfil y plan</h3><button class="btn sm" data-pf="abrir">${pf ? 'Editar' : 'Armar mi plan'}</button></div>
        <p class="mut">${pf ? `${esc(pf.nombre || '')}${pf.nombre ? ' · ' : ''}meta ${fmt1(+c.metaPeso || 0)} kg para el ${esc(String(c.metaFecha || '').split('-').reverse().join('/'))} · ${fmt(base)} kcal por día · ${fmt(cfg('prot') || 160)} g de proteína` : 'Cargá tu peso, tu meta y tus días para que la app arme tus calorías.'}</p></div>`;
    }
    const as = $('adminSlot'), esAdmin = Cloud().perfil && Cloud().perfil.rol === 'admin';
    if (as) as.innerHTML = esAdmin ? `<div class="card pf-card"><div class="cx-head"><h3>Administración</h3><button class="btn sm" data-pf="admin">Abrir panel</button></div><p class="mut">Usuarios, actividad, uso de la IA y permisos.</p></div>` : '';
  }

  /* ---------- EVENTOS ---------- */
  document.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-pf],[data-pfdia]'); if (!b) return;
    if (b.dataset.pfdia) {
      leer();
      const arr = borrador[b.dataset.pfdia], d = +b.dataset.d, i = arr.indexOf(d);
      if (i >= 0) arr.splice(i, 1); else arr.push(d);
      b.classList.toggle('on', i < 0); b.setAttribute('aria-pressed', String(i < 0));
      if (b.dataset.pfdia === 'salidaDias') plan();
      return;
    }
    const a = b.dataset.pf;
    if (a === 'abrir') { const p = $('cxPanel'); if (p) p.hidden = true; abrir(false); }
    else if (a === 'cerrar') cerrar('pfHoja');
    else if (a === 'recalcular') { manual = false; plan(); }
    else if (a === 'admin') { const p = $('cxPanel'); if (p) p.hidden = true; admin(); }
    else if (a === 'cerrar-admin') cerrar('pfAdmin');
    else if (a === 'guardar-user') guardarUsuario(b);
  });
  document.addEventListener('input', (ev) => {
    const id = ev.target.id || '';
    if (id === 'paQ') { filtro = ev.target.value; lista(); return; }
    if (!id.startsWith('pf_')) return;
    if (['pf_base', 'pf_salida', 'pf_prot', 'pf_agua'].includes(id)) { manual = true; return; }
    clearTimeout(plan.t); plan.t = setTimeout(() => { const f = document.activeElement && document.activeElement.id; plan(); if (f && $(f)) $(f).focus(); }, 400);
  });
  document.addEventListener('change', (ev) => { if (['pf_sexo', 'pf_actividad', 'pf_metaFecha'].includes(ev.target.id)) plan(); });
  document.addEventListener('submit', (ev) => { if (ev.target.id === 'pfForm') { ev.preventDefault(); guardar(); } });
  document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') { cerrar('pfHoja'); cerrar('pfAdmin'); } });

  // Bienvenida: usuario con cuenta (o sin cuenta) que todavía no armó su plan.
  function quizasBienvenida() {
    pintarSlots();
    if ((S().config || {}).perfil || sessionStorage.getItem('miplan-pf-luego')) return;
    if (document.querySelector('.cx-gate:not([hidden])')) return;
    abrir(true);
  }
  document.addEventListener('miplan:sync', quizasBienvenida);
  document.addEventListener('click', (ev) => { if (ev.target.closest('[data-pf="cerrar"]') && bienvenida) sessionStorage.setItem('miplan-pf-luego', '1'); }, true);
  setTimeout(() => {
    pintarSlots();
    const c = Cloud();
    if (!c.on || localStorage.getItem('miplan-sincuenta')) quizasBienvenida();
  }, 800);
  new MutationObserver(() => { if ($('perfilSlot') && !$('perfilSlot').firstChild) pintarSlots(); }).observe(document.body, { childList: true, subtree: true });
  window.MiPlanPerfil = { abrir, admin, calcular, pintarSlots };
})();
