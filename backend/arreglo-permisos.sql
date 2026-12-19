-- Arreglo 2026-12-19: los proyectos nuevos de Supabase no dan permisos automáticos sobre las tablas.
-- Sin esto la app no puede guardar ni leer nada (por eso no se guardaban los datos).
-- Se pega en SQL Editor → New query → Run. Se puede correr más de una vez.
grant usage on schema public to authenticated, service_role;
grant select, insert, update, delete on public.dias, public.medidas to authenticated;
grant select on public.perfiles, public.uso_ia to authenticated;
grant update (nombre, config) on public.perfiles to authenticated;
grant all on public.perfiles, public.dias, public.medidas, public.uso_ia to service_role;
grant usage, select on all sequences in schema public to service_role;
grant execute on function public.es_admin() to authenticated, service_role;
grant execute on function public.admin_actualizar(uuid, text, int) to authenticated;
