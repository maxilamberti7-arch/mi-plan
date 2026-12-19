// Manda los avisos de cada usuario según los horarios que eligió en la app.
// Corre cada 15 minutos (GitHub Actions). Lee las suscripciones y horarios de Supabase
// (perfiles.config.pushSubs / avisos / tz) con la clave secreta del proyecto.
// También acepta el secreto viejo PUSH_SUBS (un solo celular, horarios por defecto).
import webpush from 'web-push';

const AV_DEF = {
  movilidad: { on: true, horas: ['07:30'], dias: [0, 1, 2, 3, 4, 5, 6] },
  agua: { on: true, horas: ['09:00', '13:00', '17:00'], dias: [0, 1, 2, 3, 4, 5, 6] },
  caminata: { on: true, horas: ['12:30', '20:00'], dias: [0, 1, 2, 3, 4, 5, 6] },
  entreno: { on: true, horas: ['17:45'], dias: [1, 2, 4, 5] },
  kb: { on: true, horas: ['11:00'], dias: [6] },
  pesaje: { on: false, horas: ['08:00'], dias: [1] },
};
const SESION = { 1: 'Torso A', 2: 'Piernas A', 4: 'Torso B', 5: 'Piernas B' };
const TZ_DEF = 'America/Argentina/Buenos_Aires';
const nf = (n) => n.toLocaleString('es-AR', { maximumFractionDigits: 1 });

function mensaje(tag, i, a, cfg, dow, u = {}) {
  if (tag === 'movilidad') return { title: 'Movilidad', body: '10 minutos para arrancar el día. Tocá para ver la rutina.', url: './#entreno' };
  if (tag === 'agua') {
    const meta = cfg.aguaMeta || 3000, bot = cfg.botella || 710, n = a.horas.length;
    const ml = Math.round((meta * (i + 1)) / n / 50) * 50;
    return { title: 'Agua 💧', body: `A esta hora, apuntá a ${nf(ml / 1000)} L (${nf(ml / bot)} botellas). Tocá para sumar.`, url: './#agua' };
  }
  if (tag === 'caminata') return { title: 'Caminata', body: 'Salí 15 minutos a caminar y sumá pasos.', url: './#pasos' };
  if (tag === 'entreno') return { title: 'Entreno', body: `Hoy toca ${(u.ses || {})[dow] || SESION[dow] || 'entrenar'}. Preparate en 15 minutos.`, url: './#entreno' };
  if (tag === 'kb') return { title: 'Circuito KB (opcional)', body: '20-25 minutos: swings, goblet, remos y flexiones.', url: './#entreno' };
  if (tag === 'pesaje') return { title: 'Pesaje', body: 'Pesate en ayunas y cargalo en Progreso.', url: './#progreso' };
  return null;
}

// Hora local (minutos del día) y día de la semana de un instante en una zona horaria.
function local(date, tz) {
  let p;
  try { p = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour12: false, weekday: 'short', hour: '2-digit', minute: '2-digit' }).formatToParts(date); }
  catch (e) { return local(date, TZ_DEF); }
  const g = (t) => p.find((x) => x.type === t).value;
  const dow = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(g('weekday'));
  return { min: (+g('hour') % 24) * 60 + +g('minute'), dow };
}

// Avisos de un usuario que caen en [desde, desde + 15 min).
function vencidos(cfg, desde) {
  const tz = cfg.tz || TZ_DEF, out = [];
  for (let k = 0; k < 15; k++) {
    const t = new Date(desde.getTime() + k * 60000), L = local(t, tz);
    for (const [tag, def] of Object.entries(AV_DEF)) {
      const u = (cfg.avisos || {})[tag] || {};
      const a = { ...def, ...u, dias: Array.isArray(u.dias) && u.dias.length ? u.dias : def.dias };
      if (!a.on || !a.dias.includes(L.dow)) continue;
      a.horas.forEach((h, i) => {
        const [hh, mm] = String(h).split(':').map(Number);
        if (hh * 60 + mm === L.min) { const m = mensaje(tag, i, a, cfg, L.dow, u); if (m) out.push({ tag, ...m }); }
      });
    }
  }
  return out;
}

const SB_URL = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
const SB_KEY = process.env.SUPABASE_SECRET_KEY || '';
const sbHeaders = () => ({ apikey: SB_KEY, ...(SB_KEY.startsWith('eyJ') ? { Authorization: 'Bearer ' + SB_KEY } : {}), 'Content-Type': 'application/json' });
async function perfiles() {
  if (!SB_URL || !SB_KEY) return [];
  const r = await fetch(`${SB_URL}/rest/v1/perfiles?select=id,config`, { headers: sbHeaders() });
  if (!r.ok) { console.log('Supabase error', r.status, await r.text()); return []; }
  return (await r.json()).filter((p) => p.config && Array.isArray(p.config.pushSubs) && p.config.pushSubs.length);
}
async function quitarSubs(p, endpoints) {
  const config = { ...p.config, pushSubs: p.config.pushSubs.filter((s) => !endpoints.includes(s.endpoint)) };
  const r = await fetch(`${SB_URL}/rest/v1/perfiles?id=eq.${encodeURIComponent(p.id)}`, { method: 'PATCH', headers: sbHeaders(), body: JSON.stringify({ config }) });
  console.log('Removed expired subscriptions:', endpoints.length, r.ok ? 'ok' : r.status);
}

// Inicio del bloque de 15 minutos que disparó esta corrida (GitHub a veces se demora).
function bloque() {
  const now = new Date(), sched = process.env.CRON || '';
  const m = parseInt(sched.split(' ')[0], 10);
  if (Number.isNaN(m)) return null;
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), now.getUTCHours(), m));
  if (d > now) d.setUTCHours(d.getUTCHours() - 1);
  return d;
}

webpush.setVapidDetails('https://github.com', process.env.VAPID_PUBLIC, process.env.VAPID_PRIVATE);
const manual = process.env.MANUAL || '';
const desde = bloque();
if (!desde && !manual) { console.log('Nothing to do'); process.exit(0); }
console.log('Block', desde ? desde.toISOString() : 'manual');

const users = await perfiles();
const enNube = new Set(users.flatMap((p) => p.config.pushSubs.map((s) => s.endpoint)));
let legacy = [];
try { const x = JSON.parse(process.env.PUSH_SUBS || '[]'); legacy = (Array.isArray(x) ? x : [x]).filter((s) => s && s.endpoint && !enNube.has(s.endpoint)); } catch (e) {}
const grupos = [...users.map((p) => ({ p, cfg: p.config, subs: p.config.pushSubs })), ...(legacy.length ? [{ p: null, cfg: {}, subs: legacy }] : [])];

let sent = 0, failed = 0;
for (const g of grupos) {
  const avisos = manual ? [{ tag: 'prueba', title: 'Cuestión de peso', body: manual, url: './#hoy' }] : vencidos(g.cfg, desde);
  if (!avisos.length) continue;
  const muertos = [];
  for (const s of g.subs) for (const a of avisos) {
    try { await webpush.sendNotification({ endpoint: s.endpoint, keys: s.keys }, JSON.stringify(a), { TTL: 3600, urgency: 'high' }); sent++; }
    catch (e) { failed++; if (e.statusCode === 404 || e.statusCode === 410) muertos.push(s.endpoint); else console.log('Failed', e.statusCode, e.body); }
  }
  if (g.p && muertos.length) await quitarSubs(g.p, [...new Set(muertos)]);
}
console.log(`Users: ${grupos.length} · sent: ${sent} · failed: ${failed}`);
