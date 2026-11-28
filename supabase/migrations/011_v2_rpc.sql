-- ============================================
-- Bodega SaaS — Migración 011: RPC de la v2.0
-- - Creación de pedidos 100% en servidor (precios, stock, total, zona)
-- - Transiciones de estado atómicas (stock + evento en la misma transacción)
-- - Invitaciones: el rol del miembro debe coincidir con el de la invitación
--
-- Esta migración NO revoca el DML directo sobre orders. El endurecimiento
-- de RLS vive en 012_v2_rls.sql para poder desplegar en dos pasos:
--   1) aplicar 011 y conectar la UI a las RPC;
--   2) aplicar 012 y verificar que ningún flujo dependa de INSERT/UPDATE directo.
-- ============================================

-- --------------------------------------------
-- 1) Índice de apoyo para el anti-abuso por teléfono
-- --------------------------------------------
create index if not exists idx_orders_phone_store
  on public.orders (store_id, cliente_telefono, created_at desc);

-- --------------------------------------------
-- 2) Crear pedido desde el catálogo público
--    El cliente solo envía product_id + cantidad. El servidor calcula
--    precio, descuento, subtotal, delivery y total. No confía en el navegador.
-- --------------------------------------------
create or replace function public.crear_pedido(
  p_store_id uuid,
  p_cliente_nombre text,
  p_cliente_telefono text,
  p_cliente_direccion text,
  p_zone_id uuid,
  p_tipo text,
  p_metodo_pago text,
  p_notas text,
  p_items jsonb
)
returns public.orders
language plpgsql
security definer
set search_path = public
as $$
declare
  v_store public.stores;
  v_zone public.zones;
  v_product public.products;
  v_item record;
  v_items jsonb := '[]'::jsonb;
  v_subtotal numeric(10,2) := 0;
  v_delivery numeric(10,2) := 0;
  v_total numeric(10,2);
  v_unit numeric(10,2);
  v_phone text;
  v_nombre text;
  v_direccion text;
  v_tipo text;
  v_metodo text;
  v_order public.orders;
begin
  -- Tienda
  select * into v_store
    from public.stores s
   where s.id = p_store_id and s.activa = true;

  if not found then
    raise exception 'La tienda no está disponible';
  end if;

  -- Datos del cliente
  v_nombre := trim(coalesce(p_cliente_nombre, ''));
  v_phone := regexp_replace(coalesce(p_cliente_telefono, ''), '\D', '', 'g');
  v_direccion := trim(coalesce(p_cliente_direccion, ''));
  v_tipo := coalesce(nullif(trim(p_tipo), ''), 'delivery');
  v_metodo := coalesce(nullif(trim(p_metodo_pago), ''), 'efectivo');

  if length(v_nombre) < 2 then
    raise exception 'Nombre del cliente inválido';
  end if;

  if length(v_phone) < 10 then
    raise exception 'Teléfono del cliente inválido';
  end if;

  if v_tipo not in ('delivery', 'retiro') then
    raise exception 'Modalidad de entrega inválida';
  end if;

  if v_metodo not in (
    'efectivo', 'efectivo_bs', 'pago_movil', 'transferencia', 'tarjeta',
    'zelle', 'paypal', 'binance', 'usdt', 'fiado'
  ) then
    raise exception 'Método de pago inválido';
  end if;

  if v_tipo = 'delivery' and length(v_direccion) < 5 then
    raise exception 'Dirección de entrega inválida';
  end if;

  -- Anti-abuso simple: máximo 10 pedidos por teléfono cada 10 minutos
  if (
    select count(*)
      from public.orders o
     where o.store_id = p_store_id
       and o.cliente_telefono = v_phone
       and o.created_at > now() - interval '10 minutes'
  ) >= 10 then
    raise exception 'Demasiados pedidos en poco tiempo. Intenta nuevamente en unos minutos.';
  end if;

  -- Items
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'El pedido no tiene productos';
  end if;

  -- Bloquear productos en orden estable para evitar deadlocks entre pedidos
  perform 1
     from public.products p
    where p.store_id = p_store_id
      and p.id in (
        select (x ->> 'product_id')::uuid
          from jsonb_array_elements(p_items) x
      )
    order by p.id
      for update;

  for v_item in
    select (x ->> 'product_id')::uuid as product_id,
           sum((x ->> 'cantidad')::int) as cantidad
      from jsonb_array_elements(p_items) x
     group by 1
     order by 1
  loop
    if v_item.cantidad is null or v_item.cantidad <= 0 then
      raise exception 'Cantidad inválida en el pedido';
    end if;

    select * into v_product
      from public.products p
     where p.id = v_item.product_id
       and p.store_id = p_store_id
       and p.activo = true;

    if not found then
      raise exception 'Producto no disponible en esta tienda';
    end if;

    if coalesce(v_product.stock, 0) < v_item.cantidad then
      raise exception 'Stock insuficiente para %', v_product.nombre;
    end if;

    -- Precio de venta: Bs. directo o calculado desde USD a la tasa de la tienda,
    -- luego descuento de oferta. Misma regla que utils/accounting.ts.
    v_unit := case
      when coalesce(v_product.precio, 0) > 0 then v_product.precio
      else round(coalesce(v_product.precio_usd, 0) * coalesce(v_store.tasa_bcv, 0), 2)
    end;
    v_unit := round(
      v_unit * (1 - least(100, greatest(0, coalesce(v_product.descuento_pct, 0))) / 100),
      2
    );

    v_subtotal := v_subtotal + round(v_unit * v_item.cantidad, 2);

    v_items := v_items || jsonb_build_object(
      'product_id', v_product.id,
      'nombre', v_product.nombre,
      'cantidad', v_item.cantidad,
      'precio', v_unit,
      'subtotal', round(v_unit * v_item.cantidad, 2)
    );
  end loop;

  -- Delivery / retiro
  if v_tipo = 'delivery' then
    if p_zone_id is null then
      -- Si la tienda configuró zonas, el delivery debe elegir una.
      if exists (select 1 from public.zones z where z.store_id = p_store_id) then
        raise exception 'Seleccioná una zona de entrega';
      end if;
    else
      select * into v_zone
        from public.zones z
       where z.id = p_zone_id and z.store_id = p_store_id;

      if not found then
        raise exception 'Zona de entrega inválida';
      end if;

      v_delivery := coalesce(v_zone.costo, 0);

      if v_subtotal < coalesce(v_zone.minimo, 0) then
        raise exception 'El pedido mínimo para % es %', v_zone.nombre, v_zone.minimo;
      end if;
    end if;
  else
    p_zone_id := null;
    v_direccion := 'Retiro en bodega';
  end if;

  v_total := round(v_subtotal + v_delivery, 2);

  insert into public.orders (
    store_id, cliente_nombre, cliente_telefono, cliente_direccion,
    zone_id, tipo, origen, items, total, estado, notas, metodo_pago, tasa_bcv
  ) values (
    p_store_id, v_nombre, v_phone, v_direccion,
    p_zone_id, v_tipo, 'catalogo', v_items, v_total, 'pendiente',
    nullif(left(trim(coalesce(p_notas, '')), 500), ''),
    v_metodo,
    coalesce(v_store.tasa_bcv, 0)
  )
  returning * into v_order;

  insert into public.order_events (
    order_id, store_id, tipo, desde, hasta, actor_nombre
  ) values (
    v_order.id, v_order.store_id, 'estado', null, 'pendiente', 'Cliente (Catálogo)'
  );

  return v_order;
end $$;

revoke all on function public.crear_pedido(uuid, text, text, text, uuid, text, text, text, jsonb) from public;
grant execute on function public.crear_pedido(uuid, text, text, text, uuid, text, text, text, jsonb) to anon, authenticated;

-- --------------------------------------------
-- 3) Cambiar estado de un pedido (panel)
--    Atómico: estado + stock + evento. Solo dueño/empleado.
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
    raise exception 'El rol repartidor todavía no opera cambios de estado';
  end if;

  if v_role not in ('owner', 'empleado') then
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

-- --------------------------------------------
-- 4) Invitaciones: el rol debe coincidir con la invitación
--    Corrige la política de 004, que comparaba columnas sin calificar
--    y permitía adjuntarse a otra tienda o con otro rol.
-- --------------------------------------------
drop policy if exists "members_invite_attach" on public.bodega_members;
create policy "members_invite_attach" on public.bodega_members
  for insert with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.bodega_invites i
      where i.store_id = bodega_members.store_id
        and i.email = (auth.jwt() ->> 'email')
        and i.role = bodega_members.role
    )
  );

-- --------------------------------------------
-- 5) Comentarios de documentación
-- --------------------------------------------
comment on function public.crear_pedido(uuid, text, text, text, uuid, text, text, text, jsonb)
  is 'Crea un pedido público calculando precios, descuentos, delivery y total en el servidor.';
comment on function public.cambiar_estado_pedido(uuid, text, text, text, text)
  is 'Transición atómica de estado con movimiento de stock y evento de auditoría.';
