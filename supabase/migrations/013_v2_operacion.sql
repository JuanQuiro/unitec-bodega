-- ============================================
-- Bodega SaaS — Migración 013: operación completa de la v2.0
-- - Repartidor asignado por usuario (no solo por nombre)
-- - El repartidor asignado puede confirmar la entrega
-- - Cualquier repartidor puede reclamar una entrega del pool
-- - RLS fina: el repartidor solo ve sus pedidos y el pool en camino
-- - Chat y fotos con permisos por pedido
-- - RPC pública de seguimiento (sin exponer datos internos)
--
-- Requiere 011 y 012 aplicadas. Es compatible con la UI anterior:
-- cambiar_estado_pedido conserva su firma.
-- ============================================

-- --------------------------------------------
-- 1) Datos de repartidor
-- --------------------------------------------
alter table public.orders
  add column if not exists repartidor_user_id uuid;

create index if not exists idx_orders_repartidor
  on public.orders (store_id, repartidor_user_id, estado);

alter table public.bodega_members
  add column if not exists telefono text;

alter table public.bodega_invites
  add column if not exists telefono text;

comment on column public.orders.repartidor_user_id
  is 'Miembro con rol repartidor asignado a la entrega. NULL = pool disponible.';

-- --------------------------------------------
-- 2) Helper de visibilidad por pedido
--    security definer para no recursar en RLS.
-- --------------------------------------------
create or replace function public.puede_ver_pedido(p_order_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
      from public.orders o
     where o.id = p_order_id
       and (
         exists (
           select 1 from public.stores s
            where s.id = o.store_id and s.owner_id = auth.uid()
         )
         or exists (
           select 1 from public.bodega_members m
            where m.store_id = o.store_id
              and m.user_id = auth.uid()
              and m.role in ('owner', 'empleado')
         )
         or exists (
           select 1 from public.bodega_members m
            where m.store_id = o.store_id
              and m.user_id = auth.uid()
              and m.role = 'repartidor'
              and (
                o.repartidor_user_id = auth.uid()
                or (o.estado = 'en_camino' and o.repartidor_user_id is null)
              )
         )
       )
  );
$$;

revoke all on function public.puede_ver_pedido(uuid) from public;
grant execute on function public.puede_ver_pedido(uuid) to authenticated;

-- Extrae el order_id de stores/<store>/fotos/<order>/<archivo> sin romper
-- la policy si el path tiene otro formato.
create or replace function public.order_id_de_path(p_name text)
returns uuid
language plpgsql
immutable
as $$
declare
  v text := split_part(coalesce(p_name, ''), '/', 4);
begin
  if v ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return v::uuid;
  end if;
  return null;
end $$;

revoke all on function public.order_id_de_path(text) from public;
grant execute on function public.order_id_de_path(text) to anon, authenticated;

-- --------------------------------------------
-- 3) RLS de pedidos y eventos
-- --------------------------------------------
drop policy if exists "orders_select_member" on public.orders;
create policy "orders_select_member" on public.orders
  for select using (public.puede_ver_pedido(id));

drop policy if exists "order_events_select_member" on public.order_events;
create policy "order_events_select_member" on public.order_events
  for select using (public.puede_ver_pedido(order_id));

-- --------------------------------------------
-- 4) Equipo: repartidores disponibles
-- --------------------------------------------
create or replace function public.equipo_repartidores(p_store_id uuid)
returns table (user_id uuid, nombre text, email text, telefono text)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not exists (
    select 1 from public.stores s
     where s.id = p_store_id and s.owner_id = auth.uid()
  ) and not exists (
    select 1 from public.bodega_members m
     where m.store_id = p_store_id
       and m.user_id = auth.uid()
       and m.role in ('owner', 'empleado')
  ) then
    raise exception 'No autorizado';
  end if;

  return query
    select m.user_id,
           coalesce(
             nullif(u.raw_user_meta_data ->> 'full_name', ''),
             nullif(split_part(coalesce(u.email, ''), '@', 1), ''),
             'Repartidor'
           ) as nombre,
           u.email,
           m.telefono
      from public.bodega_members m
      join auth.users u on u.id = m.user_id
     where m.store_id = p_store_id
       and m.role = 'repartidor'
     order by 2;
end $$;

revoke all on function public.equipo_repartidores(uuid) from public;
grant execute on function public.equipo_repartidores(uuid) to authenticated;

-- --------------------------------------------
-- 5) Asignar / reasignar repartidor sin cambiar estado
-- --------------------------------------------
create or replace function public.asignar_repartidor(
  p_order_id uuid,
  p_user_id uuid,
  p_nombre text,
  p_telefono text
)
returns public.orders
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders;
  v_role text;
  v_nombre text;
  v_telefono text;
begin
  if auth.uid() is null then
    raise exception 'No autorizado';
  end if;

  select * into v_order
    from public.orders o
   where o.id = p_order_id
     for update;

  if not found then
    raise exception 'Pedido no encontrado';
  end if;

  select case when s.owner_id = auth.uid() then 'owner' else m.role end
    into v_role
    from public.stores s
    left join public.bodega_members m
      on m.store_id = s.id and m.user_id = auth.uid()
   where s.id = v_order.store_id;

  if v_role not in ('owner', 'empleado') then
    raise exception 'No autorizado para asignar repartidores';
  end if;

  if v_order.estado in ('entregado', 'cancelado') then
    raise exception 'No se puede asignar un repartidor a un pedido finalizado';
  end if;

  if p_user_id is not null then
    select coalesce(
             nullif(trim(p_nombre), ''),
             nullif(u.raw_user_meta_data ->> 'full_name', ''),
             nullif(split_part(coalesce(u.email, ''), '@', 1), ''),
             'Repartidor'
           ),
           coalesce(nullif(trim(p_telefono), ''), m.telefono)
      into v_nombre, v_telefono
      from public.bodega_members m
      join auth.users u on u.id = m.user_id
     where m.store_id = v_order.store_id
       and m.user_id = p_user_id
       and m.role = 'repartidor';

    if v_nombre is null then
      raise exception 'El repartidor no pertenece a esta tienda';
    end if;
  else
    v_nombre := nullif(trim(p_nombre), '');
    v_telefono := nullif(trim(p_telefono), '');
  end if;

  update public.orders o
     set repartidor_user_id = p_user_id,
         repartidor_nombre = v_nombre,
         repartidor_telefono = v_telefono
   where o.id = v_order.id
  returning * into v_order;

  insert into public.order_events (
    order_id, store_id, tipo, desde, hasta, motivo, actor_id, actor_nombre, detalle
  ) values (
    v_order.id,
    v_order.store_id,
    'nota',
    v_order.estado,
    v_order.estado,
    case
      when p_user_id is null then 'Repartidor desasignado'
      else 'Repartidor asignado: ' || v_nombre
    end,
    auth.uid(),
    coalesce(
      (select nullif(u.raw_user_meta_data ->> 'full_name', '') from auth.users u where u.id = auth.uid()),
      'Bodega'
    ),
    jsonb_build_object('repartidor_user_id', p_user_id)
  );

  return v_order;
end $$;

revoke all on function public.asignar_repartidor(uuid, uuid, text, text) from public;
grant execute on function public.asignar_repartidor(uuid, uuid, text, text) to authenticated;

-- --------------------------------------------
-- 6) Despachar: asignar + pasar a en_camino en una sola operación
-- --------------------------------------------
create or replace function public.despachar_pedido(
  p_order_id uuid,
  p_user_id uuid,
  p_nombre text,
  p_telefono text
)
returns public.orders
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders;
  v_role text;
  v_nombre text;
  v_telefono text;
begin
  if auth.uid() is null then
    raise exception 'No autorizado';
  end if;

  select * into v_order
    from public.orders o
   where o.id = p_order_id
     for update;

  if not found then
    raise exception 'Pedido no encontrado';
  end if;

  select case when s.owner_id = auth.uid() then 'owner' else m.role end
    into v_role
    from public.stores s
    left join public.bodega_members m
      on m.store_id = s.id and m.user_id = auth.uid()
   where s.id = v_order.store_id;

  if v_role not in ('owner', 'empleado') then
    raise exception 'No autorizado para despachar pedidos';
  end if;

  if v_order.estado <> 'preparando' then
    raise exception 'Solo se despacha un pedido en preparación';
  end if;

  if p_user_id is not null then
    select coalesce(
             nullif(trim(p_nombre), ''),
             nullif(u.raw_user_meta_data ->> 'full_name', ''),
             nullif(split_part(coalesce(u.email, ''), '@', 1), ''),
             'Repartidor'
           ),
           coalesce(nullif(trim(p_telefono), ''), m.telefono)
      into v_nombre, v_telefono
      from public.bodega_members m
      join auth.users u on u.id = m.user_id
     where m.store_id = v_order.store_id
       and m.user_id = p_user_id
       and m.role = 'repartidor';

    if v_nombre is null then
      raise exception 'El repartidor no pertenece a esta tienda';
    end if;

    update public.orders o
       set repartidor_user_id = p_user_id,
           repartidor_nombre = v_nombre,
           repartidor_telefono = v_telefono
     where o.id = v_order.id;
  else
    v_nombre := nullif(trim(p_nombre), '');
    v_telefono := nullif(trim(p_telefono), '');
  end if;

  return public.cambiar_estado_pedido(
    p_order_id, 'en_camino', null, v_nombre, v_telefono
  );
end $$;

revoke all on function public.despachar_pedido(uuid, uuid, text, text) from public;
grant execute on function public.despachar_pedido(uuid, uuid, text, text) to authenticated;

-- --------------------------------------------
-- 7) Reclamar una entrega del pool (repartidor)
-- --------------------------------------------
create or replace function public.reclamar_entrega(p_order_id uuid)
returns public.orders
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders;
  v_member public.bodega_members;
  v_nombre text;
begin
  if auth.uid() is null then
    raise exception 'No autorizado';
  end if;

  select * into v_order
    from public.orders o
   where o.id = p_order_id
     for update;

  if not found then
    raise exception 'Pedido no encontrado';
  end if;

  select * into v_member
    from public.bodega_members m
   where m.store_id = v_order.store_id
     and m.user_id = auth.uid()
     and m.role = 'repartidor';

  if not found then
    raise exception 'Solo un repartidor de la tienda puede reclamar entregas';
  end if;

  if v_order.estado <> 'en_camino' then
    raise exception 'La entrega todavía no está en camino';
  end if;

  if v_order.repartidor_user_id is not null then
    raise exception 'La entrega ya fue asignada';
  end if;

  select coalesce(
           nullif(u.raw_user_meta_data ->> 'full_name', ''),
           nullif(split_part(coalesce(u.email, ''), '@', 1), ''),
           'Repartidor'
         )
    into v_nombre
    from auth.users u
   where u.id = auth.uid();

  update public.orders o
     set repartidor_user_id = auth.uid(),
         repartidor_nombre = coalesce(v_nombre, 'Repartidor'),
         repartidor_telefono = v_member.telefono
   where o.id = v_order.id
  returning * into v_order;

  insert into public.order_events (
    order_id, store_id, tipo, desde, hasta, motivo, actor_id, actor_nombre, detalle
  ) values (
    v_order.id,
    v_order.store_id,
    'nota',
    v_order.estado,
    v_order.estado,
    'Entrega reclamada por el repartidor',
    auth.uid(),
    coalesce(v_nombre, 'Repartidor'),
    jsonb_build_object('repartidor_user_id', auth.uid())
  );

  return v_order;
end $$;

revoke all on function public.reclamar_entrega(uuid) from public;
grant execute on function public.reclamar_entrega(uuid) to authenticated;

-- --------------------------------------------
-- 8) Cambiar estado: el repartidor asignado puede entregar
--    Misma firma que 011 para no romper el cliente.
-- --------------------------------------------
create or replace function public.cambiar_estado_pedido(
  p_order_id uuid,
  p_next text,
  p_motivo text,
  p_repartidor_nombre text,
  p_repartidor_telefono text
)
returns public.orders
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders;
  v_prev text;
  v_role text;
  v_actor text;
  v_item record;
  v_committed text[] := array['confirmado', 'preparando', 'listo', 'en_camino', 'entregado'];
  v_was boolean;
  v_will boolean;
  v_is_driver boolean := false;
begin
  if auth.uid() is null then
    raise exception 'No autorizado';
  end if;

  select * into v_order
    from public.orders o
   where o.id = p_order_id
     for update;

  if not found then
    raise exception 'Pedido no encontrado';
  end if;

  select case when s.owner_id = auth.uid() then 'owner' else m.role end
    into v_role
    from public.stores s
    left join public.bodega_members m
      on m.store_id = s.id and m.user_id = auth.uid()
   where s.id = v_order.store_id;

  if v_role is null then
    raise exception 'No autorizado para esta tienda';
  end if;

  if v_role = 'repartidor' then
    v_is_driver := v_order.repartidor_user_id = auth.uid();

    if not v_is_driver then
      raise exception 'Esta entrega no está asignada a tu usuario';
    end if;

    if v_order.estado <> 'en_camino' or p_next <> 'entregado' then
      raise exception 'El repartidor solo puede confirmar la entrega de un pedido en camino';
    end if;

    -- El repartidor no puede reasignarse ni cambiar datos del pedido.
    p_repartidor_nombre := null;
    p_repartidor_telefono := null;
  elsif v_role not in ('owner', 'empleado') then
    raise exception 'Rol no autorizado';
  end if;

  -- Transiciones permitidas
  if not (
    (v_order.estado = 'pendiente'  and p_next in ('confirmado', 'cancelado')) or
    (v_order.estado = 'confirmado' and p_next in ('preparando', 'cancelado')) or
    (v_order.estado = 'preparando' and p_next in ('listo', 'en_camino', 'cancelado')) or
    (v_order.estado = 'listo'      and p_next in ('entregado', 'cancelado')) or
    (v_order.estado = 'en_camino'  and p_next in ('entregado', 'cancelado'))
  ) then
    raise exception 'Transición de estado inválida: % → %', v_order.estado, p_next;
  end if;

  if p_next = 'listo' and coalesce(v_order.tipo, 'delivery') <> 'retiro' then
    raise exception 'El estado listo solo aplica a pedidos para retiro';
  end if;

  if p_next = 'en_camino' and coalesce(v_order.tipo, 'delivery') <> 'delivery' then
    raise exception 'El estado en camino solo aplica a pedidos delivery';
  end if;

  v_prev := v_order.estado;
  v_was := v_prev = any(v_committed);
  v_will := p_next = any(v_committed);

  -- Stock: comprometer al confirmar, devolver al cancelar desde un estado comprometido
  if not v_was and v_will then
    for v_item in
      select (x ->> 'product_id')::uuid as product_id,
             coalesce(x ->> 'nombre', 'producto') as nombre,
             (x ->> 'cantidad')::int as cantidad
        from jsonb_array_elements(v_order.items) x
       order by 1
    loop
      update public.products p
         set stock = p.stock - v_item.cantidad
       where p.id = v_item.product_id
         and p.store_id = v_order.store_id
         and p.stock >= v_item.cantidad;

      if not found then
        raise exception 'Stock insuficiente para %', v_item.nombre;
      end if;
    end loop;
  elsif v_was and p_next = 'cancelado' then
    for v_item in
      select (x ->> 'product_id')::uuid as product_id,
             (x ->> 'cantidad')::int as cantidad
        from jsonb_array_elements(v_order.items) x
       order by 1
    loop
      update public.products p
         set stock = p.stock + v_item.cantidad
       where p.id = v_item.product_id
         and p.store_id = v_order.store_id;
    end loop;
  end if;

  -- Nombre del actor para el historial
  select coalesce(
           nullif(u.raw_user_meta_data ->> 'full_name', ''),
           nullif(split_part(coalesce(u.email, ''), '@', 1), ''),
           'Bodega'
         )
    into v_actor
    from auth.users u
   where u.id = auth.uid();

  v_actor := coalesce(v_actor, 'Bodega');

  update public.orders o
     set estado = p_next,
         motivo_cancelacion = case
           when p_next = 'cancelado'
             then coalesce(nullif(trim(p_motivo), ''), 'Cancelado por la bodega')
           else o.motivo_cancelacion
         end,
         repartidor_nombre = case
           when p_repartidor_nombre is not null then nullif(trim(p_repartidor_nombre), '')
           else o.repartidor_nombre
         end,
         repartidor_telefono = case
           when p_repartidor_nombre is not null then nullif(trim(p_repartidor_telefono), '')
           else o.repartidor_telefono
         end
   where o.id = v_order.id
  returning * into v_order;

  insert into public.order_events (
    order_id, store_id, tipo, desde, hasta, motivo, actor_id, actor_nombre
  ) values (
    v_order.id, v_order.store_id, 'estado', v_prev, p_next,
    nullif(trim(p_motivo), ''), auth.uid(), v_actor
  );

  return v_order;
end $$;

revoke all on function public.cambiar_estado_pedido(uuid, text, text, text, text) from public;
grant execute on function public.cambiar_estado_pedido(uuid, text, text, text, text) to authenticated;

comment on function public.cambiar_estado_pedido(uuid, text, text, text, text)
  is 'Transición atómica: dueño/empleado operan el flujo; el repartidor asignado solo confirma en_camino → entregado.';

-- --------------------------------------------
-- 9) Chat: permisos finos y marcado de leídos por RPC
-- --------------------------------------------
drop policy if exists "messages_select_member" on public.bodega_messages;
create policy "messages_select_member" on public.bodega_messages
  for select using (public.puede_ver_pedido(order_id));

drop policy if exists "messages_insert_member" on public.bodega_messages;
create policy "messages_insert_member" on public.bodega_messages
  for insert with check (
    autor = 'bodega'
    and public.puede_ver_pedido(order_id)
    and (
      exists (
        select 1 from public.stores s
         where s.id = bodega_messages.store_id and s.owner_id = auth.uid()
      )
      or exists (
        select 1 from public.bodega_members m
         where m.store_id = bodega_messages.store_id
           and m.user_id = auth.uid()
           and m.role in ('owner', 'empleado')
      )
    )
  );

drop policy if exists "messages_update_member" on public.bodega_messages;
revoke update on public.bodega_messages from anon, authenticated;
grant select, insert on public.bodega_messages to authenticated;

create or replace function public.chat_marcar_leido(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.puede_ver_pedido(p_order_id) then
    raise exception 'No autorizado';
  end if;

  -- Solo el equipo que responde (owner/empleado) marca leídos del panel.
  if not exists (
    select 1
      from public.orders o
     where o.id = p_order_id
       and (
         exists (
           select 1 from public.stores s
            where s.id = o.store_id and s.owner_id = auth.uid()
         )
         or exists (
           select 1 from public.bodega_members m
            where m.store_id = o.store_id
              and m.user_id = auth.uid()
              and m.role in ('owner', 'empleado')
         )
       )
  ) then
    raise exception 'No autorizado';
  end if;

  update public.bodega_messages m
     set leido_bodega = true
   where m.order_id = p_order_id
     and m.autor = 'cliente'
     and m.leido_bodega = false;
end $$;

revoke all on function public.chat_marcar_leido(uuid) from public;
grant execute on function public.chat_marcar_leido(uuid) to authenticated;

-- Rate limit y validación de ruta de foto en el chat del cliente
create or replace function public.pedido_chat_enviar(
  p_order uuid,
  p_token uuid,
  p_nombre text,
  p_body text,
  p_photo text default null
)
returns public.bodega_messages
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.bodega_messages;
  v_store uuid;
  v_estado text;
  v_path text;
begin
  select o.store_id, o.estado into v_store, v_estado
    from public.orders o
   where o.id = p_order and o.chat_token = p_token;

  if v_store is null then
    raise exception 'no autorizado';
  end if;

  if v_estado = 'cancelado' then
    raise exception 'El pedido está cancelado';
  end if;

  if (p_body is null or length(trim(p_body)) = 0) and p_photo is null then
    raise exception 'mensaje inválido';
  end if;

  if length(trim(coalesce(p_body, ''))) > 1000 then
    raise exception 'mensaje inválido';
  end if;

  if p_photo is not null then
    v_path := left(p_photo, 500);
    if v_path not like 'stores/' || v_store::text || '/fotos/' || p_order::text || '/%' then
      raise exception 'foto inválida';
    end if;
  end if;

  -- Anti-spam: máximo 20 mensajes del cliente por pedido cada 5 minutos
  if (
    select count(*)
      from public.bodega_messages m
     where m.order_id = p_order
       and m.autor = 'cliente'
       and m.created_at > now() - interval '5 minutes'
  ) >= 20 then
    raise exception 'Demasiados mensajes seguidos. Esperá unos minutos.';
  end if;

  insert into public.bodega_messages (store_id, order_id, autor, autor_nombre, body, photo_path)
  values (v_store, p_order, 'cliente', left(coalesce(p_nombre, ''), 80),
          left(trim(coalesce(p_body, '')), 1000), v_path)
  returning * into v_row;

  return v_row;
end $$;

revoke all on function public.pedido_chat_enviar(uuid, uuid, text, text, text) from public;
grant execute on function public.pedido_chat_enviar(uuid, uuid, text, text, text) to anon, authenticated;

-- --------------------------------------------
-- 10) Fotos: registro validado en servidor
-- --------------------------------------------
drop policy if exists "order_photos_select_member" on public.order_photos;
create policy "order_photos_select_member" on public.order_photos
  for select using (public.puede_ver_pedido(order_id));

drop policy if exists "order_photos_insert_member" on public.order_photos;
drop policy if exists "order_photos_delete_member" on public.order_photos;
create policy "order_photos_delete_member" on public.order_photos
  for delete using (
    public.puede_ver_pedido(order_id)
    and (
      exists (
        select 1 from public.stores s
         where s.id = order_photos.store_id and s.owner_id = auth.uid()
      )
      or exists (
        select 1 from public.bodega_members m
         where m.store_id = order_photos.store_id
           and m.user_id = auth.uid()
           and m.role in ('owner', 'empleado')
      )
    )
  );
revoke insert on public.order_photos from anon, authenticated;
grant select, delete on public.order_photos to authenticated;

create or replace function public.registrar_foto_pedido(
  p_order_id uuid,
  p_kind text,
  p_path text
)
returns public.order_photos
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders;
  v_row public.order_photos;
  v_path text := left(trim(coalesce(p_path, '')), 500);
begin
  if auth.uid() is null or not public.puede_ver_pedido(p_order_id) then
    raise exception 'No autorizado';
  end if;

  if p_kind not in ('preparacion', 'entrega', 'comprobante', 'otro') then
    raise exception 'Tipo de foto inválido';
  end if;

  select * into v_order from public.orders o where o.id = p_order_id;
  if not found then
    raise exception 'Pedido no encontrado';
  end if;

  if v_path not like 'stores/' || v_order.store_id::text || '/fotos/' || v_order.id::text || '/%' then
    raise exception 'Ruta de foto inválida';
  end if;

  insert into public.order_photos (store_id, order_id, kind, path, uploaded_by)
  values (v_order.store_id, v_order.id, p_kind, v_path, auth.uid())
  returning * into v_row;

  return v_row;
end $$;

revoke all on function public.registrar_foto_pedido(uuid, text, text) from public;
grant execute on function public.registrar_foto_pedido(uuid, text, text) to authenticated;

-- Storage: el repartidor solo accede a fotos de pedidos que puede ver.
drop policy if exists "pedidos_select_store" on storage.objects;
create policy "pedidos_select_store" on storage.objects
  for select using (
    bucket_id = 'pedidos'
    and (
      exists (
        select 1 from public.stores s
         where s.id::text = (storage.foldername(name))[2] and s.owner_id = auth.uid()
      )
      or exists (
        select 1 from public.bodega_members m
         where m.store_id::text = (storage.foldername(name))[2]
           and m.user_id = auth.uid()
           and m.role in ('owner', 'empleado')
      )
      or public.puede_ver_pedido(public.order_id_de_path(name))
    )
  );

drop policy if exists "pedidos_insert_store" on storage.objects;
create policy "pedidos_insert_store" on storage.objects
  for insert with check (
    bucket_id = 'pedidos'
    and auth.role() = 'authenticated'
    and (
      exists (
        select 1 from public.stores s
         where s.id::text = (storage.foldername(name))[2] and s.owner_id = auth.uid()
      )
      or exists (
        select 1 from public.bodega_members m
         where m.store_id::text = (storage.foldername(name))[2]
           and m.user_id = auth.uid()
           and m.role in ('owner', 'empleado')
      )
      or public.puede_ver_pedido(public.order_id_de_path(name))
    )
  );

drop policy if exists "pedidos_delete_store" on storage.objects;
create policy "pedidos_delete_store" on storage.objects
  for delete using (
    bucket_id = 'pedidos'
    and (
      exists (
        select 1 from public.stores s
         where s.id::text = (storage.foldername(name))[2] and s.owner_id = auth.uid()
      )
      or exists (
        select 1 from public.bodega_members m
         where m.store_id::text = (storage.foldername(name))[2]
           and m.user_id = auth.uid()
           and m.role in ('owner', 'empleado')
      )
    )
  );

-- --------------------------------------------
-- 11) Seguimiento público (token) en una sola llamada
-- --------------------------------------------
create or replace function public.pedido_seguimiento(p_order uuid, p_token uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_order public.orders;
  v_store public.stores;
  v_zone text;
  v_events jsonb;
  v_messages jsonb;
begin
  select * into v_order
    from public.orders o
   where o.id = p_order and o.chat_token = p_token;

  if not found then
    return null;
  end if;

  select * into v_store from public.stores s where s.id = v_order.store_id;

  if v_order.zone_id is not null then
    select z.nombre into v_zone from public.zones z where z.id = v_order.zone_id;
  end if;

  select coalesce(
           jsonb_agg(
             jsonb_build_object(
               'estado', e.hasta,
               'motivo', e.motivo,
               'created_at', e.created_at
             ) order by e.created_at
           ),
           '[]'::jsonb
         )
    into v_events
    from public.order_events e
   where e.order_id = v_order.id
     and e.tipo = 'estado';

  select coalesce(
           jsonb_agg(
             jsonb_build_object(
               'id', m.id,
               'autor', m.autor,
               'autor_nombre', m.autor_nombre,
               'body', m.body,
               'photo_path', m.photo_path,
               'created_at', m.created_at
             ) order by m.created_at
           ),
           '[]'::jsonb
         )
    into v_messages
    from public.bodega_messages m
   where m.order_id = v_order.id;

  return jsonb_build_object(
    'order', jsonb_build_object(
      'id', v_order.id,
      'numero', v_order.numero,
      'estado', v_order.estado,
      'tipo', v_order.tipo,
      'items', v_order.items,
      'total', v_order.total,
      'cliente_nombre', v_order.cliente_nombre,
      'cliente_direccion', v_order.cliente_direccion,
      'notas', v_order.notas,
      'metodo_pago', v_order.metodo_pago,
      'tasa_bcv', v_order.tasa_bcv,
      'motivo_cancelacion', v_order.motivo_cancelacion,
      'repartidor_nombre', v_order.repartidor_nombre,
      'created_at', v_order.created_at,
      'updated_at', v_order.updated_at,
      'zona', v_zone
    ),
    'store', jsonb_build_object(
      'nombre', v_store.nombre,
      'slug', v_store.slug,
      'whatsapp', v_store.whatsapp,
      'logo_url', v_store.logo_url
    ),
    'events', v_events,
    'messages', v_messages
  );
end $$;

revoke all on function public.pedido_seguimiento(uuid, uuid) from public;
grant execute on function public.pedido_seguimiento(uuid, uuid) to anon, authenticated;

comment on function public.pedido_seguimiento(uuid, uuid)
  is 'Devuelve el pedido, la tienda, el timeline y el chat para el cliente que posee el token. No expone datos internos.';
