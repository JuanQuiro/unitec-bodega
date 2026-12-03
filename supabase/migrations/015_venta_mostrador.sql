-- ============================================
-- Bodega SaaS — Migración 015: venta de mostrador
-- - Modo stand: la tienda puede desactivar delivery (`solo_retiro`).
-- - Origen nuevo de pedido: `mostrador`.
-- - RPC atómica para registrar una venta en el momento:
--   precio y stock se calculan en el servidor, la venta queda entregada
--   y el historial se guarda en order_events.
-- - Soporta líneas libres (producto no cargado) para un stand de comida.
-- ============================================

-- --------------------------------------------
-- 1) Modo stand / solo retiro
-- --------------------------------------------
alter table public.stores
  add column if not exists solo_retiro boolean not null default false;

comment on column public.stores.solo_retiro
  is 'Si es true, el catálogo no ofrece delivery y el servidor rechaza pedidos con envío.';

-- --------------------------------------------
-- 2) Origen mostrador
-- --------------------------------------------
alter table public.orders
  drop constraint if exists orders_origen_check;

alter table public.orders
  add constraint orders_origen_check
  check (origen in ('catalogo', 'panel', 'mostrador'));

create index if not exists idx_orders_store_origen_created
  on public.orders (store_id, origen, created_at desc);

-- --------------------------------------------
-- 3) Bloquear delivery si la tienda es solo retiro
--    Se hace con trigger para cubrir cualquier camino de inserción.
-- --------------------------------------------
create or replace function public.validar_solo_retiro()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_solo_retiro boolean;
begin
  if new.tipo = 'delivery' then
    select s.solo_retiro into v_solo_retiro
      from public.stores s
     where s.id = new.store_id;

    if coalesce(v_solo_retiro, false) then
      raise exception 'Esta tienda no ofrece delivery. Elegí retiro en el local.';
    end if;
  end if;

  return new;
end $$;

drop trigger if exists orders_validar_solo_retiro on public.orders;
create trigger orders_validar_solo_retiro
  before insert or update of tipo on public.orders
  for each row execute function public.validar_solo_retiro();

-- --------------------------------------------
-- 4) RPC: registrar venta de mostrador
--    p_items: [{"product_id": uuid, "cantidad": n}] o
--             [{"nombre": "Combo", "precio": 120, "cantidad": 1}]
--    Las líneas con product_id usan el precio real del producto.
--    Las líneas libres permiten vender algo que no está en el catálogo.
-- --------------------------------------------
create or replace function public.crear_venta_mostrador(
  p_store_id uuid,
  p_items jsonb,
  p_cliente_nombre text,
  p_cliente_telefono text,
  p_metodo_pago text,
  p_notas text,
  p_controlar_stock boolean
)
returns public.orders
language plpgsql
security definer
set search_path = public
as $$
declare
  v_store public.stores;
  v_role text;
  v_item jsonb;
  v_product public.products;
  v_items jsonb := '[]'::jsonb;
  v_total numeric(10,2) := 0;
  v_unit numeric(10,2);
  v_qty integer;
  v_nombre text;
  v_product_id uuid;
  v_metodo text;
  v_phone text;
  v_cliente text;
  v_actor text;
  v_order public.orders;
  v_controlar_stock boolean := coalesce(p_controlar_stock, true);
begin
  if auth.uid() is null then
    raise exception 'No autorizado';
  end if;

  select * into v_store
    from public.stores s
   where s.id = p_store_id;

  if not found then
    raise exception 'Tienda no encontrada';
  end if;

  select case when s.owner_id = auth.uid() then 'owner' else m.role end
    into v_role
    from public.stores s
    left join public.bodega_members m
      on m.store_id = s.id and m.user_id = auth.uid()
   where s.id = p_store_id;

  if v_role is null or v_role not in ('owner', 'empleado') then
    raise exception 'Solo dueño o empleado pueden registrar ventas de mostrador';
  end if;

  v_metodo := lower(trim(coalesce(p_metodo_pago, 'efectivo')));
  if v_metodo not in (
    'efectivo', 'efectivo_bs', 'pago_movil', 'transferencia', 'tarjeta',
    'zelle', 'paypal', 'binance', 'usdt', 'fiado'
  ) then
    raise exception 'Método de pago inválido';
  end if;

  v_phone := regexp_replace(coalesce(p_cliente_telefono, ''), '\D', '', 'g');
  v_cliente := left(trim(coalesce(p_cliente_nombre, '')), 80);

  if v_metodo = 'fiado' then
    if length(v_cliente) < 2 then
      raise exception 'Para fiar, indicá el nombre del cliente';
    end if;
    if length(v_phone) < 10 then
      raise exception 'Para fiar, indicá un teléfono válido de al menos 10 dígitos';
    end if;
  else
    v_cliente := coalesce(nullif(v_cliente, ''), 'Cliente mostrador');
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'La venta no tiene productos';
  end if;

  -- Bloquear productos en orden estable para evitar deadlocks entre ventas.
  perform 1
     from public.products p
    where p.store_id = p_store_id
      and p.id in (
        select (x ->> 'product_id')::uuid
          from jsonb_array_elements(p_items) x
         where coalesce(x ->> 'product_id', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      )
    order by p.id
    for update;

  for v_item in
    select value
      from jsonb_array_elements(p_items)
  loop
    v_qty := coalesce((v_item ->> 'cantidad')::int, 0);

    if v_qty <= 0 or v_qty > 9999 then
      raise exception 'Cantidad inválida en la venta';
    end if;

    v_product_id := null;
    if coalesce(v_item ->> 'product_id', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      v_product_id := (v_item ->> 'product_id')::uuid;
    end if;

    if v_product_id is not null then
      select * into v_product
        from public.products p
       where p.id = v_product_id
         and p.store_id = p_store_id
         and p.activo = true;

      if not found then
        raise exception 'Producto no disponible en esta tienda';
      end if;

      if v_controlar_stock then
        update public.products p
           set stock = coalesce(p.stock, 0) - v_qty
         where p.id = v_product.id
           and p.store_id = p_store_id
           and coalesce(p.stock, 0) >= v_qty;

        if not found then
          raise exception 'Stock insuficiente para %', v_product.nombre;
        end if;
      end if;

      v_unit := case
        when coalesce(v_product.precio, 0) > 0 then v_product.precio
        else round(coalesce(v_product.precio_usd, 0) * coalesce(v_store.tasa_bcv, 0), 2)
      end;
      v_unit := round(
        v_unit * (1 - least(100, greatest(0, coalesce(v_product.descuento_pct, 0))) / 100),
        2
      );
      v_nombre := v_product.nombre;
    else
      v_nombre := left(trim(coalesce(v_item ->> 'nombre', '')), 80);
      v_unit := round(coalesce((v_item ->> 'precio')::numeric, 0), 2);

      if length(v_nombre) < 2 then
        raise exception 'Las líneas libres necesitan un nombre';
      end if;
      if v_unit <= 0 or v_unit > 10000000 then
        raise exception 'Precio inválido en la línea libre';
      end if;
    end if;

    if v_unit < 0 then
      raise exception 'Precio inválido';
    end if;

    v_total := round(v_total + round(v_unit * v_qty, 2), 2);

    v_items := v_items || jsonb_build_object(
      'product_id', v_product_id,
      'nombre', v_nombre,
      'cantidad', v_qty,
      'precio', v_unit,
      'subtotal', round(v_unit * v_qty, 2)
    );
  end loop;

  if v_total <= 0 then
    raise exception 'El total de la venta debe ser mayor que cero';
  end if;

  select coalesce(
           nullif(u.raw_user_meta_data ->> 'full_name', ''),
           nullif(split_part(coalesce(u.email, ''), '@', 1), ''),
           'Mostrador'
         )
    into v_actor
    from auth.users u
   where u.id = auth.uid();

  v_actor := coalesce(v_actor, 'Mostrador');

  insert into public.orders (
    store_id, cliente_nombre, cliente_telefono, cliente_direccion,
    zone_id, tipo, origen, items, total, estado, notas, metodo_pago,
    tasa_bcv, pago_anticipado
  ) values (
    p_store_id,
    v_cliente,
    v_phone,
    'Venta en mostrador',
    null,
    'retiro',
    'mostrador',
    v_items,
    v_total,
    'entregado',
    nullif(left(trim(coalesce(p_notas, '')), 500), ''),
    v_metodo,
    coalesce(v_store.tasa_bcv, 0),
    v_metodo <> 'fiado'
  )
  returning * into v_order;

  insert into public.order_events (
    order_id, store_id, tipo, desde, hasta, motivo, actor_id, actor_nombre, detalle
  ) values (
    v_order.id,
    v_order.store_id,
    'estado',
    null,
    'entregado',
    'Venta de mostrador',
    auth.uid(),
    v_actor,
    jsonb_build_object(
      'origen', 'mostrador',
      'metodo_pago', v_metodo,
      'controlar_stock', v_controlar_stock
    )
  );

  return v_order;
end $$;

revoke all on function public.crear_venta_mostrador(uuid, jsonb, text, text, text, text, boolean) from public;
grant execute on function public.crear_venta_mostrador(uuid, jsonb, text, text, text, text, boolean) to authenticated;

comment on function public.crear_venta_mostrador(uuid, jsonb, text, text, text, text, boolean)
  is 'Venta atómica de mostrador: calcula precios, descuenta stock, deja la orden entregada y registra el evento.';
