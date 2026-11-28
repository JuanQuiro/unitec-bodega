-- ============================================
-- Bodega SaaS — Migración 012: RLS endurecida de la v2.0
-- - Los pedidos solo se crean/cambian por RPC (security definer).
-- - El navegador conserva únicamente SELECT sobre pedidos y eventos.
-- - Se eliminan las políticas públicas y de escritura amplia de la v1.0.
--
-- Aplicar DESPUÉS de 011_v2_rpc.sql y después de conectar el checkout
-- y el panel a crear_pedido / cambiar_estado_pedido.
-- ============================================

-- --------------------------------------------
-- 1) Pedidos: lectura por membresía, escritura solo por RPC
-- --------------------------------------------
drop policy if exists "orders_insert_public" on public.orders;
drop policy if exists "orders_update_owner" on public.orders;
drop policy if exists "orders_member_rw" on public.orders;
drop policy if exists "orders_select_public" on public.orders;
drop policy if exists "orders_select_owner" on public.orders;
drop policy if exists "orders_select_member" on public.orders;

create policy "orders_select_member" on public.orders
  for select using (
    exists (
      select 1 from public.stores s
      where s.id = orders.store_id and s.owner_id = auth.uid()
    )
    or exists (
      select 1 from public.bodega_members m
      where m.store_id = orders.store_id and m.user_id = auth.uid()
    )
  );

revoke insert, update, delete on public.orders from anon, authenticated;
grant select on public.orders to anon, authenticated;

-- --------------------------------------------
-- 2) Eventos: solo la RPC escribe; el panel y el cliente leen
-- --------------------------------------------
drop policy if exists "order_events_insert_member" on public.order_events;
revoke insert, update, delete on public.order_events from anon, authenticated;
grant select on public.order_events to authenticated;

-- --------------------------------------------
-- 3) Comentarios de documentación
-- --------------------------------------------
comment on policy "orders_select_member" on public.orders
  is 'Dueño o miembro de la tienda puede leer pedidos; la escritura pasa por las RPC.';
