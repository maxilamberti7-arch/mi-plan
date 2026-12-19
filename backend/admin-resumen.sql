-- Resumen de usuarios para el panel de admin (sin mostrar lo que come cada uno).
create or replace function public.admin_resumen()
returns table (id uuid, email text, nombre text, rol text, ia_por_dia int, creado timestamptz,
               ultimo_ingreso timestamptz, ultimo_registro timestamptz, dias_registrados bigint, ia_24h bigint, tiene_perfil boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.es_admin() then raise exception 'Solo un admin puede ver esto'; end if;
  return query
    select p.id, p.email, p.nombre, p.rol, p.ia_por_dia, p.creado,
           u.last_sign_in_at,
           (select max(d.actualizado) from public.dias d where d.user_id = p.id),
           (select count(*) from public.dias d where d.user_id = p.id),
           (select count(*) from public.uso_ia x where x.user_id = p.id and x.creado > now() - interval '24 hours'),
           (p.config ? 'perfil')
    from public.perfiles p left join auth.users u on u.id = p.id
    order by p.creado desc;
end $$;
revoke execute on function public.admin_resumen() from public, anon;
grant execute on function public.admin_resumen() to authenticated;
