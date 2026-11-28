-- ============================================
-- Bodega SaaS — Migración 014: reversos de estado
-- - Permite volver a un estado anterior con motivo obligatorio.
-- - Mantiene stock, repartidor y historial consistentes.
-- - Solo dueño o empleado; el repartidor no puede revertir.
--
-- La matriz de reversos es la misma que usa la UI en
-- utils/orderStatus.ts. El servidor siempre es la fuente de verdad.
-- ============================================

create or replace function public.revertir_estado_pedido(
  p_order_id uuid,
  p_prev text,
  p_motivo text
)
returns public.orders
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders;
  v_current text;
  v_role text;
  v_actor text;
  v_item record;
  v_committed text[] := array['confirmado', 'preparando', 'listo', 'en_camino', 'entregado'];
  v_was boolean;
  v_will boolean;
  v_is_retiro boolean;
begin
  if auth.uid() is null then
    raise exception 'No autorizado';
  end if;

  if length(trim(coalesce(p_motivo, ''))) < 3 then
    raise exception 'Indicá el motivo del reverso (mínimo 3 caracteres)';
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

  if v_role not in ('owner', 'empleado') then
    raise exception 'Solo dueño o empleado pueden revertir estados';
  end if;

  v_current := v_order.estado;
  v_is_retiro := coalesce(v_order.tipo, 'delivery') = 'retiro';

  -- Matriz de reversos permitidos
  if not (
    (v_current = 'confirmado' and p_prev = 'pendiente') or
    (v_current = 'preparando' and p_prev in ('confirmado', 'pendiente')) or
    (v_current = 'listo' and p_prev in ('preparando', 'confirmado', 'pendiente')) or
    (v_current = 'en_camino' and p_prev in ('preparando', 'confirmado', 'pendiente')) or
    (
      v_current = 'entregado'
      and (
        (v_is_retiro and p_prev = 'listo') or
        (not v_is_retiro and p_prev = 'en_camino') or
        p_prev in ('preparando', 'confirmado', 'pendiente')
      )
    ) or
    (v_current = 'cancelado' and p_prev = 'pendiente')
  ) then
    raise exception 'Reverso inválido: % → %', v_current, p_prev;
  end if;

  if p_prev = 'listo' and not v_is_retiro then
    raise exception 'El estado listo solo aplica a pedidos para retiro';
  end if;

  if p_prev = 'en_camino' and v_is_retiro then
    raise exception 'El estado en camino solo aplica a pedidos delivery';
  end if;

  v_was := v_current = any(v_committed);
  v_will := p_prev = any(v_committed);

  -- Stock: devolver al salir de un estado comprometido; descontar si se
  -- reactiva directamente a un estado comprometido.
  if v_was and not v_will then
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
  elsif not v_was and v_will then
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
  end if;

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
     set estado = p_prev,
         motivo_cancelacion = null,
         repartidor_user_id = case
           when p_prev = 'en_camino' then o.repartidor_user_id
           else null
         end,
         repartidor_nombre = case
           when p_prev = 'en_camino' then o.repartidor_nombre
           else null
         end,
         repartidor_telefono = case
           when p_prev = 'en_camino' then o.repartidor_telefono
           else null
         end,
         updated_at = now()
   where o.id = v_order.id
  returning * into v_order;

  insert into public.order_events (
    order_id, store_id, tipo, desde, hasta, motivo, actor_id, actor_nombre, detalle
  ) values (
    v_order.id,
    v_order.store_id,
    'estado',
    v_current,
    p_prev,
    nullif(trim(p_motivo), ''),
    auth.uid(),
    v_actor,
    jsonb_build_object('reverso', true)
  );

  return v_order;
end $$;

revoke all on function public.revertir_estado_pedido(uuid, text, text) from public;
grant execute on function public.revertir_estado_pedido(uuid, text, text) to authenticated;

comment on function public.revertir_estado_pedido(uuid, text, text)
  is 'Revierte un pedido a un estado anterior con motivo obligatorio, ajustando stock, repartidor y auditoría.';
