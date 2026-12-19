-- Mi plan: base de datos en Supabase.
-- Se pega entero en Supabase → SQL Editor → New query → Run.
-- Se puede correr más de una vez sin romper nada.

-- 1) Perfiles: uno por usuario. "rol" maneja los permisos.
create table if not exists public.perfiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  email       text,
  nombre      text,
  rol         text not null default 'usuario' check (rol in ('usuario', 'admin')),
  ia_por_dia  int  not null default 30,          -- tope de consultas de IA por día
  config      jsonb not null default '{}'::jsonb, -- ajustes de la app (sin claves)
  creado      timestamptz not null default now()
);

-- 2) Un registro por usuario y día (comidas, agua, pasos, entreno).
create table if not exists public.dias (
  user_id     uuid not null references auth.users(id) on delete cascade,
  fecha       text not null,
  data        jsonb not null,
  actualizado timestamptz not null default now(),
  primary key (user_id, fecha)
);

-- 3) Mediciones (peso, grasa, cintura).
create table if not exists public.medidas (
  user_id     uuid not null references auth.users(id) on delete cascade,
  fecha       text not null,
  data        jsonb not null,
  actualizado timestamptz not null default now(),
  primary key (user_id, fecha)
);

-- 4) Uso de la IA, para el tope diario. Solo la función del servidor escribe acá.
create table if not exists public.uso_ia (
  id      bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  tipo    text not null,
  creado  timestamptz not null default now()
);
create index if not exists uso_ia_user_creado on public.uso_ia (user_id, creado);

-- ¿El usuario que llama es admin? (security definer evita el bucle de permisos)
create or replace function public.es_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.perfiles where id = auth.uid() and rol = 'admin');
$$;

-- Al registrarse alguien, se crea su perfil solo.
create or replace function public.nuevo_usuario() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.perfiles (id, email, nombre)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name'))
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists al_crear_usuario on auth.users;
create trigger al_crear_usuario after insert on auth.users
  for each row execute function public.nuevo_usuario();

-- Perfiles para usuarios que ya existían antes de correr esto.
insert into public.perfiles (id, email)
  select id, email from auth.users on conflict (id) do nothing;

-- Permisos (Row Level Security): cada uno ve y toca solo lo suyo.
alter table public.perfiles enable row level security;
alter table public.dias     enable row level security;
alter table public.medidas  enable row level security;
alter table public.uso_ia   enable row level security;

drop policy if exists "perfil propio o admin" on public.perfiles;
create policy "perfil propio o admin" on public.perfiles
  for select using (id = auth.uid() or public.es_admin());
drop policy if exists "editar perfil propio" on public.perfiles;
create policy "editar perfil propio" on public.perfiles
  for update using (id = auth.uid()) with check (id = auth.uid());
drop policy if exists "admin edita perfiles" on public.perfiles;

-- Permisos de tabla (los proyectos nuevos de Supabase no los dan solos).
grant usage on schema public to authenticated, service_role;
grant select, insert, update, delete on public.dias, public.medidas to authenticated;
grant select on public.perfiles, public.uso_ia to authenticated;
grant all on public.perfiles, public.dias, public.medidas, public.uso_ia to service_role;
grant usage, select on all sequences in schema public to service_role;
grant execute on function public.es_admin() to authenticated, service_role;

-- Un usuario común solo puede cambiar su nombre y sus ajustes, no su rol ni su tope de IA.
revoke update on public.perfiles from authenticated;
grant update (nombre, config) on public.perfiles to authenticated;

drop policy if exists "dias propios" on public.dias;
create policy "dias propios" on public.dias
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "medidas propias" on public.medidas;
create policy "medidas propias" on public.medidas
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "ver mi uso de ia" on public.uso_ia;
create policy "ver mi uso de ia" on public.uso_ia
  for select using (user_id = auth.uid() or public.es_admin());

-- Herramientas de admin: cambiar rol y tope de IA de otro usuario desde la app.
create or replace function public.admin_actualizar(usuario uuid, nuevo_rol text, nuevo_tope int)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.es_admin() then raise exception 'Solo un admin puede hacer esto'; end if;
  if nuevo_rol not in ('usuario', 'admin') then raise exception 'Rol inválido'; end if;
  if usuario = auth.uid() and nuevo_rol <> 'admin' then raise exception 'No podés sacarte el rol de admin a vos mismo'; end if;
  update public.perfiles set rol = nuevo_rol, ia_por_dia = greatest(0, least(nuevo_tope, 1000)) where id = usuario;
end $$;
revoke execute on function public.admin_actualizar(uuid, text, int) from public, anon;
grant execute on function public.admin_actualizar(uuid, text, int) to authenticated;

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

-- Para hacerte admin, después de crear tu cuenta en la app, corré esta línea con tu email:
-- update public.perfiles set rol = 'admin', ia_por_dia = 200 where email = 'TU_EMAIL';
