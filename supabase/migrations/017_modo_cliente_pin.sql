-- ============================================
-- Bodega SaaS — Migración 017: modo cliente protegido
-- - PIN de vendedor para desbloquear la tablet después de un fiado.
-- - El PIN se guarda con bcrypt (nunca en texto plano).
-- - Bloqueo temporal tras 5 intentos fallidos.
-- ============================================

create extension if not exists pgcrypto;

alter table public.stores
  add column if not exists pin_mostrador_hash text,
  add column if not exists pin_intentos integer not null default 0,
  add column if not exists pin_bloqueado_hasta timestamptz;

-- --------------------------------------------
-- Configurar / cambiar el PIN (solo dueño)
-- --------------------------------------------
create or replace function public.configurar_pin_mostrador(
  p_store_id uuid,
  p_pin text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'No autorizado';
  end if;

  if not exists (
    select 1 from public.stores s
     where s.id = p_store_id and s.owner_id = auth.uid()
  ) then
    raise exception 'Solo el dueño puede configurar el PIN';
  end if;

  if coalesce(p_pin, '') !~ '^[0-9]{4,8}$' then
    raise exception 'El PIN debe tener entre 4 y 8 dígitos';
  end if;

  update public.stores
     set pin_mostrador_hash = crypt(p_pin, gen_salt('bf')),
         pin_intentos = 0,
         pin_bloqueado_hasta = null
   where id = p_store_id;
end $$;

revoke all on function public.configurar_pin_mostrador(uuid, text) from public;
grant execute on function public.configurar_pin_mostrador(uuid, text) to authenticated;

-- --------------------------------------------
-- Verificar PIN (dueño o empleado)
-- --------------------------------------------
create or replace function public.verificar_pin_mostrador(
  p_store_id uuid,
  p_pin text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_store public.stores;
begin
  if auth.uid() is null then
    raise exception 'No autorizado';
  end if;

  select * into v_store
    from public.stores s
   where s.id = p_store_id
     for update;

  if not found then
    raise exception 'Tienda no encontrada';
  end if;

  if not (
    v_store.owner_id = auth.uid()
    or exists (
      select 1 from public.bodega_members m
       where m.store_id = p_store_id
         and m.user_id = auth.uid()
         and m.role in ('owner', 'empleado')
    )
  ) then
    raise exception 'No autorizado para esta tienda';
  end if;

  if v_store.pin_mostrador_hash is null then
    raise exception 'Configurá un PIN de modo cliente en Mi Tienda';
  end if;

  if v_store.pin_bloqueado_hasta is not null and v_store.pin_bloqueado_hasta > now() then
    raise exception 'PIN bloqueado por intentos fallidos. Esperá unos minutos.';
  end if;

  if crypt(coalesce(p_pin, ''), v_store.pin_mostrador_hash) = v_store.pin_mostrador_hash then
    update public.stores
       set pin_intentos = 0,
           pin_bloqueado_hasta = null
     where id = p_store_id;
    return true;
  end if;

  update public.stores
     set pin_intentos = v_store.pin_intentos + 1,
         pin_bloqueado_hasta = case
           when v_store.pin_intentos + 1 >= 5 then now() + interval '2 minutes'
           else null
         end
   where id = p_store_id;

  return false;
end $$;

revoke all on function public.verificar_pin_mostrador(uuid, text) from public;
grant execute on function public.verificar_pin_mostrador(uuid, text) to authenticated;

comment on function public.configurar_pin_mostrador(uuid, text)
  is 'Guarda el PIN de modo cliente con bcrypt; solo el dueño.';
comment on function public.verificar_pin_mostrador(uuid, text)
  is 'Valida el PIN de modo cliente y bloquea 2 minutos tras 5 fallos.';

-- --------------------------------------------
-- PIN temporal para la cuenta Ember (cambiar en Mi Tienda)
-- --------------------------------------------
update public.stores
   set pin_mostrador_hash = crypt('482917', gen_salt('bf')),
       pin_intentos = 0,
       pin_bloqueado_hasta = null
 where slug = 'ember'
   and pin_mostrador_hash is null;
