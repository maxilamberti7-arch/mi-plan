# Mi plan

App web instalable (PWA) para seguir un plan de entrenamiento y alimentación desde el celular: resumen del día, registro de comidas, rutinas con animaciones, progreso y notificaciones.

- Los datos se guardan solo en el dispositivo (localStorage).
- Las notificaciones se envían con Web Push desde GitHub Actions (`.github/workflows/avisos.yml`), con los secretos `VAPID_PUBLIC`, `VAPID_PRIVATE` y `PUSH_SUBS`.
- Instalación en iPhone: abrir en Safari → Compartir → Agregar a inicio (iOS 16.4+).
