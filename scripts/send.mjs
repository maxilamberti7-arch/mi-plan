// Sends the scheduled reminder that matches the cron that fired this run.
import webpush from 'web-push';

const AVISOS = {
  '25 10 * * *': { tag: 'mov', title: 'Movilidad', body: '10 minutos para arrancar el día. Tocá para ver la rutina.', url: './#entreno' },
  '5 12 * * *': { tag: 'agua', title: 'Agua', body: 'Primer litro antes del mediodía. Meta: 3 L.', url: './#hoy' },
  '25 15 * * *': { tag: 'caminata', title: 'Caminata', body: 'Salí 15 minutos a caminar y sumá pasos.', url: './#hoy' },
  '5 16 * * *': { tag: 'agua', title: 'Agua', body: 'A esta altura, 1,5 L. ¿Cómo venís?', url: './#hoy' },
  '5 20 * * *': { tag: 'agua', title: 'Agua', body: 'Llegá a 2,5 L antes de la cena.', url: './#hoy' },
  '45 20 * * 1,2,4,5': { tag: 'entreno', title: 'Entreno a las 18', body: null, url: './#entreno' },
  '2 14 * * 6': { tag: 'entreno', title: 'Circuito KB (opcional)', body: '20-25 minutos: swings, goblet, remos y flexiones.', url: './#entreno' },
  '55 22 * * *': { tag: 'caminata', title: 'Caminata', body: 'Cerrá el día con una vuelta de 15 minutos.', url: './#hoy' },
};
const SESION = { 1: 'Torso A', 2: 'Piernas A', 4: 'Torso B', 5: 'Piernas B' };

const cron = process.env.CRON || '';
const manual = process.env.MANUAL || '';
let aviso = AVISOS[cron];
if (!aviso && manual) aviso = { tag: 'prueba', title: 'Mi plan', body: manual, url: './#hoy' };
if (!aviso) { console.log('No reminder for cron:', cron); process.exit(0); }
if (aviso.tag === 'entreno' && !aviso.body) {
  const dow = new Date(Date.now() - 3 * 3600e3).getUTCDay(); // Argentina, UTC-3
  aviso = { ...aviso, body: `Hoy toca ${SESION[dow] || 'entrenar'}. Preparate en 15 minutos.` };
}

const subs = JSON.parse(process.env.PUSH_SUBS || '[]');
const list = Array.isArray(subs) ? subs : [subs];
if (!list.length) { console.log('No subscriptions yet.'); process.exit(0); }
webpush.setVapidDetails('https://github.com', process.env.VAPID_PUBLIC, process.env.VAPID_PRIVATE);

let failed = 0;
for (const s of list) {
  try {
    await webpush.sendNotification(s, JSON.stringify(aviso), { TTL: 3600, urgency: 'high' });
    console.log('Sent', aviso.tag);
  } catch (e) {
    failed++;
    console.log('Failed', e.statusCode, e.statusCode === 404 || e.statusCode === 410 ? '(subscription expired: activate again in the app)' : e.body);
  }
}
if (failed === list.length) process.exit(1);
