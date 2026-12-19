/* Mi plan · cuentas y nube (Supabase).
   - Inicio de sesión con email y contraseña o con Google.
   - Copia los datos del celu a la nube y los trae en otros dispositivos.
   - Panel de admin para ver usuarios y cambiar permisos.
   Si config.js está vacío, no hace nada y la app sigue funcionando solo en el celu. */
(function () {
  'use strict';
  const CFG = window.MIPLAN_CONFIG || {};
  const APP = window.MiPlanApp;
  const ON = !!(CFG.supabaseUrl && CFG.supabaseKey && window.supabase && APP);
  const LOCAL_ONLY = ['apiKey', 'gistId', 'ghToken', 'pushOk'];
  const KEY = 'miplan-cuenta', SIN = 'miplan-sincuenta';
  const appUrl = () => location.origin + location.pathname;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const meta = (() => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { return {}; } })();
  meta.pend = meta.pend || {};
  const saveMeta = () => { try { localStorage.setItem(KEY, JSON.stringify(meta)); } catch (e) {} };

  const Cloud = {
    on: ON, user: null, perfil: null,
    get ready() { return !!(ON && this.user); },
    queue, pull, invoke, signOut,
  };
  window.MiPlanCloud = Cloud;
  if (!ON) return;

  const sb = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseKey, {
    auth: { flowType: 'implicit', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  });
  Cloud.sb = sb;

  /* ---------- SUBIR CAMBIOS ---------- */
  let flushT = null, flushing = false;
  function queue(path, _val) {
    // path llega como "<base>/dias/2026-12-19", "<base>/medidas/…" o "config"
    const parts = String(path).split('/');
    const k = parts[0] === 'config' ? 'config' : parts.slice(-2).join('/');
    meta.pend[k] = 1; saveMeta();
    clearTimeout(flushT); flushT = setTimeout(flush, 900);
  }
  async function flush() {
    if (!Cloud.user || flushing) return;
    flushing = true;
    const S = APP.S, uid = Cloud.user.id;
    try {
      for (const k of Object.keys(meta.pend)) {
        let r;
        if (k === 'config') {
          r = await sb.from('perfiles').update({ config: cloudCfg(S.config) }).eq('id', uid);
        } else {
          const [tabla, fecha] = k.split('/');
          if (!['dias', 'medidas'].includes(tabla)) { delete meta.pend[k]; continue; }
          const val = S[tabla][fecha];
          r = val
            ? await sb.from(tabla).upsert({ user_id: uid, fecha, data: val, actualizado: new Date().toISOString() })
            : await sb.from(tabla).delete().eq('user_id', uid).eq('fecha', fecha);
        }
        if (r.error) throw r.error;
        delete meta.pend[k]; saveMeta();
      }
      meta.ok = Date.now(); saveMeta(); Cloud.error = null; avisado = false; estado();
      if (!Object.keys(meta.pend).length) localStorage.removeItem(RESP(uid));
    } catch (e) {
      console.warn('No se pudo subir', e);
      fallo(e, 'guardar en la nube');
    } finally { flushing = false; }
    if (Object.keys(meta.pend).length) { clearTimeout(flushT); flushT = setTimeout(flush, 20000); }
  }
  // Copia de seguridad local por cuenta: nada se borra del celu sin dejar una copia.
  const RESP = (uid) => 'miplan-respaldo-' + uid;
  function respaldar(uid) {
    const S = APP.S;
    if (!uid || (!Object.keys(S.dias).length && !Object.keys(S.medidas).length)) return;
    try { localStorage.setItem(RESP(uid), JSON.stringify({ dias: S.dias, medidas: S.medidas, config: cloudCfg(S.config), cuando: Date.now() })); } catch (e) {}
  }
  function leerRespaldo(uid) { try { return JSON.parse(localStorage.getItem(RESP(uid)) || 'null'); } catch (e) { return null; } }
  let avisado = false;
  function fallo(e, donde) {
    const t = (e && (e.message || e.code)) || '';
    const txt = /permission denied|42501|row-level security/i.test(t) ? 'La nube rechazó el guardado (permisos de la base).'
      : /fetch|network|Failed/i.test(t) ? 'Sin conexión: se sube cuando vuelva internet.'
      : 'No se pudo ' + donde + ': ' + t;
    Cloud.error = txt; estado(txt);
    if (!avisado) { avisado = true; APP.toast(txt); }
  }
  const cloudCfg = (c) => { const o = { ...(c || {}) }; LOCAL_ONLY.forEach((k) => delete o[k]); return o; };
  addEventListener('online', () => flush());

  /* ---------- TRAER DE LA NUBE ---------- */
  async function todo(tabla) {
    const out = []; let desde = 0;
    for (;;) {
      const { data, error } = await sb.from(tabla).select('fecha,data').eq('user_id', Cloud.user.id).order('fecha').range(desde, desde + 999);
      if (error) throw error;
      out.push(...data); if (data.length < 1000) return out; desde += 1000;
    }
  }
  function unirDia(c, d) {
    // mismo criterio que "Restaurar desde texto": suma, no pisa
    const ids = new Set((c.comidas || []).map((x) => x.id));
    c.comidas = [...(c.comidas || []), ...(d.comidas || []).filter((x) => !ids.has(x.id))];
    c.agua = Math.max(c.agua || 0, d.agua || 0);
    if (c.pasos == null) c.pasos = d.pasos;
    c.hechos = [...new Set([...(c.hechos || []), ...(d.hechos || [])])];
    c.movilidad = c.movilidad || d.movilidad;
    if (d.tipo === 'salida') c.tipo = 'salida';
    return c;
  }
  let pulling = null, lastPull = 0;
  function pull() { if (!pulling) pulling = doPull().finally(() => { pulling = null; }); return pulling; }
  async function doPull() {
    if (!Cloud.user) return;
    const S = APP.S, uid = Cloud.user.id;
    estado('Sincronizando…');
    try {
      const [dias, medidas, perf] = await Promise.all([
        todo('dias'), todo('medidas'),
        sb.from('perfiles').select('email,nombre,rol,ia_por_dia,config').eq('id', uid).maybeSingle(),
      ]);
      if (perf.error) throw perf.error;
      Cloud.perfil = perf.data || null;
      const primera = meta.uid !== uid;
      if (primera && meta.uid) {
        // Este celu tenía datos de otra cuenta: no se mezclan (quedan en su copia de seguridad).
        respaldar(meta.uid);
        S.dias = {}; S.medidas = {}; S.config = Object.fromEntries(Object.entries(S.config || {}).filter(([k]) => LOCAL_ONLY.includes(k)));
        meta.pend = {};
      }
      for (const [tabla, filas] of [['dias', dias], ['medidas', medidas]]) {
        const nube = new Set();
        for (const f of filas) {
          nube.add(f.fecha);
          const k = tabla + '/' + f.fecha, local = S[tabla][f.fecha];
          if (meta.pend[k] && local) {
            if (primera && tabla === 'dias') S.dias[f.fecha] = unirDia(structuredClone(local), f.data);
            continue;
          }
          S[tabla][f.fecha] = f.data;
        }
        for (const fecha of Object.keys(S[tabla])) {
          if (nube.has(fecha) || meta.pend[tabla + '/' + fecha]) continue;
          if (primera) meta.pend[tabla + '/' + fecha] = 1; // datos de antes de tener cuenta: se suben
          else delete S[tabla][fecha];                     // se borró desde otro dispositivo
        }
      }
      const resp = primera && leerRespaldo(uid);
      if (resp) {
        // Datos de esta cuenta que quedaron en el celu al cerrar sesión: se suman y se suben.
        for (const [f, d] of Object.entries(resp.dias || {})) { S.dias[f] = S.dias[f] ? unirDia(structuredClone(S.dias[f]), d) : d; meta.pend['dias/' + f] = 1; }
        for (const [f, m] of Object.entries(resp.medidas || {})) { if (!S.medidas[f]) { S.medidas[f] = m; meta.pend['medidas/' + f] = 1; } }
      }
      const nubeCfg = (perf.data && perf.data.config) || {};
      if (primera && !Object.keys(nubeCfg).length && Object.keys(cloudCfg(S.config)).length) meta.pend.config = 1;
      if (!meta.pend.config) {
        const loc = Object.fromEntries(Object.entries(S.config || {}).filter(([k]) => LOCAL_ONLY.includes(k)));
        S.config = { ...nubeCfg, ...loc };
      }
      meta.uid = uid; saveMeta();
      APP.lsSave(); APP.render();
      lastPull = Date.now();
      await flush();
      estado();
    } catch (e) {
      console.warn('No se pudo sincronizar', e);
      fallo(e, 'traer tus datos de la nube');
    }
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Cloud.user && Date.now() - lastPull > 30000) pull();
  });

  /* ---------- FUNCIÓN DE IA EN EL SERVIDOR ---------- */
  async function invoke(body) {
    const { data, error } = await sb.functions.invoke('comida-ia', { body });
    if (error) {
      let msg = 'No se pudo usar la IA';
      try { const j = await error.context.json(); if (j && j.error) msg = j.error; } catch (e) {}
      throw new Error(msg);
    }
    return data;
  }

  /* ---------- PANTALLA DE INGRESO ---------- */
  let modo = 'entrar';
  function gate(msg) {
    let o = $('cxGate');
    if (!o) { o = document.createElement('div'); o.id = 'cxGate'; o.className = 'cx-gate'; document.body.appendChild(o); }
    const crear = modo === 'crear', nueva = modo === 'nueva', olvido = modo === 'olvido';
    o.innerHTML = `<div class="cx-box" role="dialog" aria-modal="true" aria-labelledby="cxT">
      <div class="cx-brand">${logo()}<div><b>Cuestión de peso</b><small>Comé, entrená y medí tu progreso</small></div></div>
      <h2 id="cxT">${nueva ? 'Elegí una contraseña nueva' : olvido ? 'Recuperar contraseña' : crear ? 'Crear cuenta' : 'Entrar'}</h2>
      ${nueva || olvido ? '' : `<div class="cx-tabs" role="tablist"><button role="tab" aria-selected="${!crear}" data-cx="entrar">Entrar</button><button role="tab" aria-selected="${crear}" data-cx="crear">Crear cuenta</button></div>`}
      <form id="cxForm" novalidate>
        ${nueva ? '' : `<label>Email<input id="cxEmail" type="email" autocomplete="email" inputmode="email" required></label>`}
        ${olvido ? '' : `<label>Contraseña<input id="cxPass" type="password" autocomplete="${crear || nueva ? 'new-password' : 'current-password'}" minlength="8" required></label>`}
        ${crear ? '<p class="mut cx-hint">Mínimo 8 caracteres.</p>' : ''}
        <p class="cx-msg" id="cxMsg" role="status">${esc(msg || '')}</p>
        <button class="btn cx-full" type="submit" id="cxGo">${nueva ? 'Guardar contraseña' : olvido ? 'Mandarme el link' : crear ? 'Crear cuenta' : 'Entrar'}</button>
      </form>
      ${nueva || olvido ? `<button class="cx-link" data-cx="entrar">Volver</button>` : `
      <div class="cx-or"><span>o</span></div>
      <button class="btn alt cx-full cx-google" data-cx="google"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M22.6 12.3c0-.8-.1-1.5-.2-2.2H12v4.2h5.9a5 5 0 0 1-2.2 3.3v2.7h3.6c2.1-1.9 3.3-4.8 3.3-8z"/><path fill="#34A853" d="M12 23c3 0 5.5-1 7.3-2.7l-3.6-2.7c-1 .7-2.2 1.1-3.7 1.1-2.9 0-5.3-1.9-6.2-4.5H2.1v2.8A11 11 0 0 0 12 23z"/><path fill="#FBBC05" d="M5.8 14.2a6.6 6.6 0 0 1 0-4.3V7.1H2.1a11 11 0 0 0 0 9.9z"/><path fill="#EA4335" d="M12 5.4c1.6 0 3.1.6 4.2 1.7l3.2-3.2A11 11 0 0 0 2.1 7.1l3.7 2.8C6.7 7.3 9.1 5.4 12 5.4z"/></svg>Continuar con Google</button>
      ${crear ? '' : '<button class="cx-link" data-cx="olvido">Me olvidé la contraseña</button>'}
      <button class="cx-link cx-sin" data-cx="sin">Usar sin cuenta (los datos quedan solo en este celu)</button>`}
    </div>`;
    o.hidden = false;
    document.documentElement.classList.add('cx-lock');
    const f = $('cxEmail') || $('cxPass'); if (f && !matchMedia('(pointer:coarse)').matches) f.focus();
  }
  function logo() {
    const svg = document.querySelector('header .brand svg');
    return svg ? `<span class="cx-logo" aria-hidden="true">${svg.outerHTML}</span>` : '<span class="cx-logo" aria-hidden="true">CP</span>';
  }
  function closeGate() { const o = $('cxGate'); if (o) o.hidden = true; document.documentElement.classList.remove('cx-lock'); }
  const msg = (t, ok) => { const m = $('cxMsg'); if (m) { m.textContent = t; m.classList.toggle('ok', !!ok); } };
  const traducir = (e) => {
    const t = (e && e.message) || '';
    if (/invalid login/i.test(t)) return 'Email o contraseña incorrectos.';
    if (/not confirmed/i.test(t)) return 'Falta confirmar el email: buscá el mail que te mandamos (fijate en spam).';
    if (/already registered|already exists/i.test(t)) return 'Ya hay una cuenta con ese email. Probá entrar.';
    if (/password.*(short|least|weak)/i.test(t)) return 'La contraseña es muy corta o muy fácil.';
    if (/rate limit|too many/i.test(t)) return 'Demasiados intentos. Esperá un rato y probá de nuevo.';
    if (/fetch|network/i.test(t)) return 'Sin conexión. Revisá internet.';
    if (/provider is not enabled/i.test(t)) return 'El ingreso con Google todavía no está activado.';
    return t || 'Algo salió mal. Probá de nuevo.';
  };

  document.addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-cx]'); if (!b) return;
    const a = b.dataset.cx;
    if (a === 'entrar' || a === 'crear' || a === 'olvido') { modo = a; gate(); return; }
    if (a === 'sin') { localStorage.setItem(SIN, '1'); closeGate(); APP.toast('Podés crear tu cuenta cuando quieras desde el botón de arriba'); botonCuenta(); return; }
    if (a === 'google') {
      b.disabled = true;
      const { error } = await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: appUrl() } });
      if (error) { b.disabled = false; msg(traducir(error)); }
      return;
    }
    if (a === 'abrir') { if (Cloud.user) panel(); else { modo = 'entrar'; gate(); } return; }
    if (a === 'cerrar-panel') { const p = $('cxPanel'); if (p) p.hidden = true; document.documentElement.classList.remove('cx-lock'); return; }
    if (a === 'salir') { await signOut(); return; }
    if (a === 'sync') { await pull(); APP.toast('Listo, sincronizado'); panel(); return; }
    if (a === 'rol') {
      const id = b.dataset.id, fila = b.closest('.cx-user');
      const rol = fila.querySelector('select').value, tope = parseInt(fila.querySelector('input').value, 10);
      b.disabled = true;
      const { error } = await sb.rpc('admin_actualizar', { usuario: id, nuevo_rol: rol, nuevo_tope: isNaN(tope) ? 30 : tope });
      APP.toast(error ? error.message : 'Usuario actualizado'); b.disabled = false;
      return;
    }
  });
  document.addEventListener('submit', async (ev) => {
    if (ev.target.id !== 'cxForm') return;
    ev.preventDefault();
    const email = ($('cxEmail') || {}).value?.trim(), pass = ($('cxPass') || {}).value || '';
    if ($('cxEmail') && !/^\S+@\S+\.\S+$/.test(email)) { msg('Revisá el email.'); return; }
    if ($('cxPass') && pass.length < 8) { msg('La contraseña tiene que tener al menos 8 caracteres.'); return; }
    const go = $('cxGo'); go.disabled = true; msg('');
    try {
      if (modo === 'crear') {
        const { data, error } = await sb.auth.signUp({ email, password: pass, options: { emailRedirectTo: appUrl() } });
        if (error) throw error;
        if (!data.session) { modo = 'entrar'; gate(); msg('Te mandamos un mail para confirmar la cuenta. Tocá el link y después entrá acá.', true); return; }
      } else if (modo === 'olvido') {
        const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: appUrl() });
        if (error) throw error;
        msg('Listo: te mandamos un link para elegir una contraseña nueva.', true); return;
      } else if (modo === 'nueva') {
        const { error } = await sb.auth.updateUser({ password: pass });
        if (error) throw error;
        modo = 'entrar'; closeGate(); APP.toast('Contraseña cambiada'); return;
      } else {
        const { error } = await sb.auth.signInWithPassword({ email, password: pass });
        if (error) throw error;
      }
    } catch (e) { msg(traducir(e)); } finally { const g = $('cxGo'); if (g) g.disabled = false; }
  });

  async function signOut() {
    if (Object.keys(meta.pend).length) await flush();
    const S = APP.S, uid = Cloud.user && Cloud.user.id;
    respaldar(uid); // siempre queda una copia en el celu; se vuelve a sumar al entrar
    if (Object.keys(meta.pend).length) APP.toast('Hay cambios sin subir: quedan guardados en este celu y se suben cuando vuelvas a entrar.');
    await sb.auth.signOut();
    S.dias = {}; S.medidas = {}; S.config = Object.fromEntries(Object.entries(S.config || {}).filter(([k]) => LOCAL_ONLY.includes(k)));
    meta.pend = {}; delete meta.uid; delete meta.ok; saveMeta();
    APP.lsSave(); APP.render();
    const p = $('cxPanel'); if (p) p.hidden = true;
    localStorage.removeItem(SIN); modo = 'entrar'; gate('Cerraste sesión. Tus datos siguen guardados en tu cuenta.');
  }

  /* ---------- BOTÓN Y PANEL DE CUENTA ---------- */
  function botonCuenta() {
    let b = $('cxBtn');
    if (!b) {
      b = document.createElement('button'); b.id = 'cxBtn'; b.className = 'cx-btn'; b.dataset.cx = 'abrir';
      const slot = $('cuentaSlot');
      if (slot) slot.appendChild(b);
      else { const h = document.querySelector('header .wrap') || document.querySelector('header') || document.body; h.appendChild(b); b.classList.add('cx-float'); }
    }
    const u = Cloud.user;
    const ini = u ? ((Cloud.perfil && Cloud.perfil.nombre) || u.email || '?').trim()[0].toUpperCase() : '';
    b.innerHTML = u ? `<span aria-hidden="true">${esc(ini)}</span>` : '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg>';
    b.setAttribute('aria-label', u ? 'Mi cuenta' : 'Entrar o crear cuenta');
    b.classList.toggle('pend', !!(u && Object.keys(meta.pend).length));
    b.classList.toggle('err', !!(u && Cloud.error));
  }
  function haceCuanto(t) {
    if (!t) return 'todavía no';
    const m = Math.round((Date.now() - t) / 60000);
    return m < 1 ? 'recién' : m < 60 ? `hace ${m} min` : `hace ${Math.round(m / 60)} h`;
  }
  function estado(t) {
    botonCuenta();
    const e = $('cxEstado');
    if (e) { e.classList.toggle('cx-err', !!Cloud.error); }
    if (e) e.textContent = t || Cloud.error || (Object.keys(meta.pend).length ? `${Object.keys(meta.pend).length} cambios por subir` : 'Todo guardado en la nube · ' + haceCuanto(meta.ok));
  }
  function panel() {
    let p = $('cxPanel');
    if (!p) { p = document.createElement('div'); p.id = 'cxPanel'; p.className = 'cx-gate'; document.body.appendChild(p); }
    const u = Cloud.user, pf = Cloud.perfil || {};
    p.innerHTML = `<div class="cx-box" role="dialog" aria-modal="true" aria-labelledby="cxPT">
      <div class="cx-head"><h2 id="cxPT">Mi cuenta</h2><button class="cx-x" data-cx="cerrar-panel" aria-label="Cerrar">×</button></div>
      <p><b>${esc(pf.nombre || u.email)}</b><br><span class="mut">${esc(u.email)}${pf.rol === 'admin' ? ' · admin' : ''}</span></p>
      <p class="mut" id="cxEstado"></p>
      <div class="cx-row"><button class="btn alt sm" data-cx="sync">Sincronizar ahora</button><button class="btn alt sm" data-cx="salir">Cerrar sesión</button></div>
      <p class="mut">La IA de comidas (texto, foto, etiqueta) está incluida: hasta ${esc(pf.ia_por_dia ?? 30)} consultas por día.</p>
      ${pf.rol === 'admin' ? '<h3 class="cx-sub">Usuarios</h3><div id="cxUsers" class="mut">Cargando…</div>' : ''}
    </div>`;
    p.hidden = false; document.documentElement.classList.add('cx-lock');
    estado();
    if (pf.rol === 'admin') usuarios();
  }
  async function usuarios() {
    const el = $('cxUsers'); if (!el) return;
    const { data, error } = await sb.from('perfiles').select('id,email,nombre,rol,ia_por_dia,creado').order('creado', { ascending: false }).limit(200);
    if (error) { el.textContent = 'No se pudo cargar la lista.'; return; }
    el.innerHTML = `<p class="mut">${data.length} usuario${data.length === 1 ? '' : 's'}</p>` + data.map((x) => {
      const yo = x.id === Cloud.user.id;
      return `<div class="cx-user"><span>${esc(x.email || x.nombre || x.id)}<br><small>desde ${esc(String(x.creado).slice(0, 10))}${yo ? ' · vos' : ''}</small></span>` +
        (yo ? `<small>${esc(x.rol)} · IA ${esc(x.ia_por_dia)}/día</small>` :
        `<span class="cx-ctl"><select aria-label="Rol de ${esc(x.email)}"><option value="usuario"${x.rol === 'usuario' ? ' selected' : ''}>Usuario</option><option value="admin"${x.rol === 'admin' ? ' selected' : ''}>Admin</option></select>` +
        `<input type="number" inputmode="numeric" min="0" max="1000" value="${esc(x.ia_por_dia)}" aria-label="Consultas de IA por día"><button class="btn alt sm" data-cx="rol" data-id="${esc(x.id)}">Guardar</button></span>`) + '</div>';
    }).join('');
  }

  /* ---------- ARRANQUE ---------- */
  sb.auth.onAuthStateChange((evento, session) => {
    const antes = Cloud.user && Cloud.user.id;
    Cloud.user = session ? session.user : null;
    botonCuenta();
    if (evento === 'PASSWORD_RECOVERY') { modo = 'nueva'; gate(); return; }
    if (Cloud.user && Cloud.user.id !== antes) {
      // fuera del callback, como pide supabase-js
      setTimeout(() => { if (modo !== 'nueva') closeGate(); localStorage.removeItem(SIN); pull(); }, 0);
    }
  });
  (async () => {
    const hashErr = /error_description=([^&]+)/.exec(location.hash);
    const { data } = await sb.auth.getSession();
    const user = data.session ? data.session.user : null; // Cloud.user lo fija onAuthStateChange
    botonCuenta();
    if (hashErr) { history.replaceState(null, '', location.pathname + '#hoy'); }
    if (!user && !localStorage.getItem(SIN)) gate(hashErr ? decodeURIComponent(hashErr[1].replace(/\+/g, ' ')) : '');
  })();
})();
