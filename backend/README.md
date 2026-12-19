# Backend de Mi plan (Supabase)

- `esquema.sql`: tablas, permisos (Row Level Security) y funciones de admin. Se pega en Supabase → SQL Editor → Run. Se puede correr más de una vez.
- `funciones/comida-ia/index.ts`: Edge Function que estima calorías y macros de un texto, una foto de plato o una foto de etiqueta con Claude. Necesita el secreto `ANTHROPIC_API_KEY`. Se crea en Supabase → Edge Functions → Deploy a new function → Via Editor, con el nombre `comida-ia` y "Verify JWT" activado.
- La app lee la URL y la publishable key de `config.js`. Si están vacías, la app funciona como antes, solo en el celu.

Cómo funciona la app:
- `cuenta.js`: ingreso (email/contraseña, Google, recuperar contraseña), sincronización con la nube (un registro por día y por medición; las claves personales como la del gist nunca se suben) y panel de admin.
- `comida-ia.js`: botones de foto del plato, foto de etiqueta y código de barras en Comidas. El código de barras se busca en Open Food Facts y no necesita cuenta.
