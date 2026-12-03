-- ============================================
-- Bodega SaaS — Migración 016: fiado con plazo e inicial
-- - Cada venta fiada puede tener vencimiento y plazo.
-- - Permite registrar un pago inicial (en Bs. o USD) en la misma venta.
-- - El saldo se calcula sobre el total en Bs.; el inicial queda como pago.
-- - Mantiene la firma anterior de crear_venta_mostrador para no romper
--   clientes viejos (wrapper de 7 argumentos).
-- ============================================

-- --------------------------------------------
-- 1) Columnas de fiado
-- --------------------------------------------
alter table public.orders
  add column if not exists fiado_vencimiento date,
  add column if not exists fiado_plazo_dias integer,
  add column if not exists fiado_inicial numeric(10,2) not null default 0
    check (fiado_inicial >= 0);

alter table public.stores
  add column if not exists fiado_plazo_dias integer not null default 7;

do $$ begin
  alter table public.stores add constraint stores_fiado_plazo_check
    check (fiado_plazo_dias between 1 and 365);
exception when duplicate_object then null; end $$;

create index if not exists idx_orders_fiado_vencimiento
  on public.orders (store_id, fiado_vencimiento)
  where metodo_pago = 'fiado';

-- --------------------------------------------
-- 2) RPC v2: venta de mostrador con fiado
-- --------------------------------------------
create or replace function public.crear_venta_mostrador(
  p_store_id uuid,
  p_items jsonb,
  p_cliente_nombre text,
  p_cliente_telefono text,
  p_metodo_pago text,
  p_notas text,
  p_controlar_stock boolean,
  p_fiado_plazo_dias integer,
  p_fiado_vencimiento date,
  p_abono_inicial numeric,
  p_metodo_abono text,
  p_moneda_abono text,
  p_referencia_abono text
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
  v_tasa numeric(10,4);
  v_fiado_plazo integer;
  v_fiado_vencimiento date;
  v_abono_inicial numeric(10,2) := 0;
  v_abono_ves numeric(10,2) := 0;
  v_metodo_abono text;
  v_moneda_abono text;
  v_referencia_abono text;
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

  v_tasa := coalesce(v_store.tasa_bcv, 0);

  -- --------------------------------------------
  -- Fiado: plazo/vencimiento e inicial
  -- --------------------------------------------
  if v_metodo = 'fiado' then
    if p_fiado_plazo_dias is not null and (p_fiado_plazo_dias < 1 or p_fiado_plazo_dias > 365) then
      raise exception 'El plazo del fiado debe estar entre 1 y 365 días';
    end if;

    v_fiado_plazo := coalesce(
      p_fiado_plazo_dias,
      nullif(v_store.fiado_plazo_dias, 0),
      7
    );

    if p_fiado_vencimiento is not null then
      if p_fiado_vencimiento < current_date then
        raise exception 'La fecha de vencimiento no puede ser anterior a hoy';
      end if;
      v_fiado_vencimiento := p_fiado_vencimiento;
      v_fiado_plazo := greatest(0, v_fiado_vencimiento - current_date);
    else
      v_fiado_vencimiento := current_date + v_fiado_plazo;
    end if;

    v_abono_inicial := round(coalesce(p_abono_inicial, 0), 2);
    if v_abono_inicial < 0 then
      raise exception 'El pago inicial no puede ser negativo';
    end if;

    if v_abono_inicial > 0 then
      v_metodo_abono := lower(trim(coalesce(p_metodo_abono, 'efectivo')));
      if v_metodo_abono not in (
        'efectivo', 'efectivo_bs', 'pago_movil', 'transferencia', 'tarjeta',
        'zelle', 'paypal', 'binance', 'usdt'
      ) then
        raise exception 'Método del pago inicial inválido';
      end if;

      v_moneda_abono := upper(coalesce(nullif(trim(p_moneda_abono), ''), 'VES'));
      if v_moneda_abono not in ('VES', 'USD') then
        raise exception 'Moneda del pago inicial inválida';
      end if;

      if v_moneda_abono = 'USD' and v_tasa <= 0 then
        raise exception 'Configurá la tasa Bs./USD para registrar un inicial en dólares';
      end if;

      v_abono_ves := round(
        case
          when v_moneda_abono = 'USD' then v_abono_inicial * v_tasa
          else v_abono_inicial
        end,
        2
      );

      if v_abono_ves > v_total then
        raise exception 'El pago inicial no puede superar el total de la venta';
      end if;

      v_referencia_abono := nullif(left(trim(coalesce(p_referencia_abono, '')), 120), '');
    else
      v_metodo_abono := null;
      v_moneda_abono := null;
      v_referencia_abono := null;
    end if;
  else
    v_fiado_plazo := null;
    v_fiado_vencimiento := null;
    v_abono_inicial := 0;
    v_abono_ves := 0;
    v_metodo_abono := null;
    v_moneda_abono := null;
    v_referencia_abono := null;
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
    tasa_bcv, pago_anticipado, fiado_plazo_dias, fiado_vencimiento,
    fiado_inicial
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
    v_tasa,
    (v_metodo <> 'fiado') or (v_abono_ves >= v_total),
    v_fiado_plazo,
    v_fiado_vencimiento,
    v_abono_ves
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
      'controlar_stock', v_controlar_stock,
      'fiado_plazo_dias', v_fiado_plazo,
      'fiado_vencimiento', v_fiado_vencimiento,
      'fiado_inicial', v_abono_ves
    )
  );

  -- El inicial se registra como un pago real del pedido.
  if v_abono_inicial > 0 then
    insert into public.bodega_payments (
      store_id, order_id, cliente_nombre, monto, moneda, metodo, referencia, tasa_bcv
    ) values (
      p_store_id,
      v_order.id,
      v_cliente,
      v_abono_inicial,
      v_moneda_abono,
      v_metodo_abono,
      coalesce(v_referencia_abono, ''),
      v_tasa
    );
  end if;

  return v_order;
end $$;

revoke all on function public.crear_venta_mostrador(
  uuid, jsonb, text, text, text, text, boolean, integer, date, numeric, text, text, text
) from public;
grant execute on function public.crear_venta_mostrador(
  uuid, jsonb, text, text, text, text, boolean, integer, date, numeric, text, text, text
) to authenticated;

comment on function public.crear_venta_mostrador(
  uuid, jsonb, text, text, text, text, boolean, integer, date, numeric, text, text, text
) is 'Venta atómica de mostrador con stock, plazo de fiado, vencimiento y pago inicial.';

-- --------------------------------------------
-- 3) Compatibilidad: firma anterior de 7 argumentos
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
language sql
security definer
set search_path = public
as $$
  select *
    from public.crear_venta_mostrador(
      $1, $2, $3, $4, $5, $6, $7,
      null, null, 0, null, 'VES', null
    );
$$;

revoke all on function public.crear_venta_mostrador(
  uuid, jsonb, text, text, text, text, boolean
) from public;
grant execute on function public.crear_venta_mostrador(
  uuid, jsonb, text, text, text, text, boolean
) to authenticated;
