// Datos públicos del proyecto de Supabase (no son secretos: la seguridad la dan los permisos de la base).
// Se copian de Supabase → Project Settings → API Keys. Si quedan vacíos, la app funciona como antes, sin cuentas.
window.MIPLAN_CONFIG = {
  supabaseUrl: '',   // ej: 'https://abcdefgh.supabase.co'
  supabaseKey: '',   // la "publishable key" (empieza con sb_publishable_) o la "anon key"
};
