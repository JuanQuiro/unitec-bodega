#!/usr/bin/env bash
# Prueba de regresión de las RPC y RLS de la v2.0.
#
# Requisitos: Docker + una imagen de PostgreSQL con uuid-ossp (por ejemplo
# postgres:17-alpine) corriendo en un contenedor. El script crea y destruye
# SOLO la base de datos de prueba indicada en DB.
#
# Uso:
#   CONTAINER=unitec-test-db PGUSER=unitec DB=bodega_v2_test ./supabase/tests/v2_rpc.sh
#
# El contenedor debe aceptar conexiones con el usuario indicado (sin password
# en local). No uses este script contra Supabase ni contra una base real.
set -euo pipefail

ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
CONTAINER=${CONTAINER:-unitec-test-db}
PGUSER=${PGUSER:-unitec}
DB=${DB:-bodega_v2_test}
PSQL=(docker exec -i "$CONTAINER" psql -U "$PGUSER" -d "$DB" -v ON_ERROR_STOP=1 -At -q)
PASS=0
FAIL=0

echo "== Base de prueba: $DB (contenedor $CONTAINER) =="
docker exec "$CONTAINER" psql -U "$PGUSER" -d postgres -v ON_ERROR_STOP=1 -q \
  -c "drop database if exists $DB;" \
  -c "create database $DB;"
docker exec -i "$CONTAINER" psql -U "$PGUSER" -d "$DB" -v ON_ERROR_STOP=1 -q \
  < "$ROOT/supabase/tests/setup_local.sql"
for migration in "$ROOT"/supabase/migrations/*.sql; do
  docker exec -i "$CONTAINER" psql -U "$PGUSER" -d "$DB" -v ON_ERROR_STOP=1 -q \
    < "$migration"
done

sql() { "${PSQL[@]}" -c "$1"; }
check_eq() {
  local label="$1" got="$2" want="$3"
  if [[ "$got" == "$want" ]]; then
    echo "PASS  $label"
    PASS=$((PASS+1))
  else
    echo "FAIL  $label (got '$got', want '$want')"
    FAIL=$((FAIL+1))
  fi
}
check_ne() {
  local label="$1" got="$2" unwanted="$3"
  if [[ "$got" != "$unwanted" ]]; then
    echo "PASS  $label"
    PASS=$((PASS+1))
  else
    echo "FAIL  $label (got unwanted '$got')"
    FAIL=$((FAIL+1))
  fi
}
check_fail() {
  local label="$1" query="$2"
  if "${PSQL[@]}" -c "$query" >/dev/null 2>&1; then
    echo "FAIL  $label (expected error, got success)"
    FAIL=$((FAIL+1))
  else
    echo "PASS  $label"
    PASS=$((PASS+1))
  fi
}

STORE_A=aaaaaaaa-0000-0000-0000-000000000001
STORE_B=bbbbbbbb-0000-0000-0000-000000000001
OWNER=11111111-0000-0000-0000-000000000001
EMPLOYEE=22222222-0000-0000-0000-000000000002
DELIVERY=33333333-0000-0000-0000-000000000003
OUTSIDER=44444444-0000-0000-0000-000000000004
INVITEE=55555555-0000-0000-0000-000000000005
INVITEE2=66666666-0000-0000-0000-000000000006
DELIVERY2=77777777-0000-0000-0000-000000000007
HARINA=dddddddd-0000-0000-0000-000000000001
CAFE=dddddddd-0000-0000-0000-000000000002
ZONE=eeeeeeee-0000-0000-0000-000000000001

echo "== Setup =="
sql "
insert into auth.users (id, email, raw_user_meta_data) values
  ('$OWNER', 'owner@test.com', '{\"full_name\":\"Ana Dueña\"}'),
  ('$EMPLOYEE', 'empleado@test.com', '{\"full_name\":\"Luis Empleado\"}'),
  ('$DELIVERY', 'repartidor@test.com', '{\"full_name\":\"Rafa Repartidor\"}'),
  ('$OUTSIDER', 'ajeno@test.com', '{\"full_name\":\"Otro Dueño\"}'),
  ('$INVITEE', 'invitado@test.com', '{\"full_name\":\"Invitado\"}'),
  ('$INVITEE2', 'invitado2@test.com', '{\"full_name\":\"Invitado Dos\"}'),
  ('$DELIVERY2', 'repartidor2@test.com', '{\"full_name\":\"Rita Repartidora\"}')
on conflict (id) do nothing;

insert into public.stores (id, owner_id, slug, nombre, whatsapp, tasa_bcv)
values
  ('$STORE_A', '$OWNER', 'tienda-a', 'Tienda A', '584141234567', 100),
  ('$STORE_B', '$OUTSIDER', 'tienda-b', 'Tienda B', '584149999999', 100)
on conflict (id) do nothing;

insert into public.products (id, store_id, nombre, precio, precio_usd, descuento_pct, stock, activo)
values
  ('$HARINA', '$STORE_A', 'Harina', 10, 0, 0, 5, true),
  ('$CAFE', '$STORE_A', 'Café', 0, 2, 10, 3, true)
on conflict (id) do nothing;

insert into public.zones (id, store_id, nombre, costo, minimo)
values ('$ZONE', '$STORE_A', 'Centro', 5, 0)
on conflict (id) do nothing;

insert into public.bodega_members (store_id, user_id, role, telefono) values
  ('$STORE_A', '$EMPLOYEE', 'empleado', null),
  ('$STORE_A', '$DELIVERY', 'repartidor', '04128888888'),
  ('$STORE_A', '$DELIVERY2', 'repartidor', '04129999999')
on conflict (store_id, user_id) do nothing;
"

echo "== 1. Pedido anónimo: total, número y evento inicial =="
OUT=$(sql "
set role anon;
set request.jwt.claim.sub = '';
set request.jwt.claim.role = 'anon';
set request.jwt.claims = '{}';
select id || '|' || total || '|' || numero
  from public.crear_pedido(
    '$STORE_A', 'Cliente Uno', '04121111111', 'Calle 1, casa 2',
    '$ZONE', 'delivery', 'efectivo', 'sin cebolla',
    '[{\"product_id\":\"$HARINA\",\"cantidad\":2},{\"product_id\":\"$CAFE\",\"cantidad\":1}]'::jsonb
  );
")
ORDER1=$(echo "$OUT" | tail -n1)
ORDER1_ID=${ORDER1%%|*}
REST=${ORDER1#*|}
TOTAL1=${REST%%|*}
NUM1=${REST##*|}
check_eq "total calculado en servidor" "$TOTAL1" "205.00"
check_ne "número humano asignado" "$NUM1" ""
check_eq "evento inicial del cliente" "$(sql "select actor_nombre from public.order_events where order_id='$ORDER1_ID' limit 1")" "Cliente (Catálogo)"
check_eq "estado inicial" "$(sql "select estado from public.orders where id='$ORDER1_ID'")" "pendiente"

echo "== 2. Stock insuficiente y rollback =="
BEFORE=$(sql "select count(*) from public.orders")
check_fail "rechaza stock insuficiente" "
set role anon;
set request.jwt.claim.sub = '';
select public.crear_pedido(
  '$STORE_A', 'Cliente Dos', '04122222222', 'Calle 2, casa 3',
  '$ZONE', 'delivery', 'efectivo', null,
  '[{\"product_id\":\"$HARINA\",\"cantidad\":99}]'::jsonb
);"
check_eq "no insertó pedido fallido" "$(sql "select count(*) from public.orders")" "$BEFORE"

echo "== 3. Confirmar como empleado: stock y actor =="
ESTADO=$(sql "
set role authenticated;
set request.jwt.claim.sub = '$EMPLOYEE';
set request.jwt.claim.role = 'authenticated';
set request.jwt.claims = '{\"email\":\"empleado@test.com\"}';
select estado from public.cambiar_estado_pedido('$ORDER1_ID', 'confirmado', null, null, null);
")
check_eq "empleado confirma" "$ESTADO" "confirmado"
check_eq "stock harina 5→3" "$(sql "select stock from public.products where id='$HARINA'")" "3"
check_eq "stock café 3→2" "$(sql "select stock from public.products where id='$CAFE'")" "2"
check_eq "actor del evento" "$(sql "select actor_nombre from public.order_events where order_id='$ORDER1_ID' order by created_at desc limit 1")" "Luis Empleado"

echo "== 4. Transición inválida =="
check_fail "rechaza confirmado→entregado" "
set role authenticated;
set request.jwt.claim.sub = '$EMPLOYEE';
set request.jwt.claim.role = 'authenticated';
select public.cambiar_estado_pedido('$ORDER1_ID', 'entregado', null, null, null);"
check_eq "estado no cambió" "$(sql "select estado from public.orders where id='$ORDER1_ID'")" "confirmado"

echo "== 5. Flujo delivery completo =="
for NEXT in preparando en_camino entregado; do
  sql "
  set role authenticated;
  set request.jwt.claim.sub = '$EMPLOYEE';
  set request.jwt.claim.role = 'authenticated';
  select public.cambiar_estado_pedido('$ORDER1_ID', '$NEXT', null, null, null);" >/dev/null
done
check_eq "estado final entregado" "$(sql "select estado from public.orders where id='$ORDER1_ID'")" "entregado"
check_eq "5 eventos (inicial + 4)" "$(sql "select count(*) from public.order_events where order_id='$ORDER1_ID'")" "5"
check_eq "stock no se mueve al entregar" "$(sql "select stock from public.products where id='$HARINA'")" "3"

echo "== 6. Cancelar devuelve stock =="
ORDER2=$(sql "
set role anon;
set request.jwt.claim.sub = '';
select id from public.crear_pedido(
  '$STORE_A', 'Cliente Tres', '04123333333', 'Calle 3, casa 4',
  '$ZONE', 'delivery', 'efectivo', null,
  '[{\"product_id\":\"$HARINA\",\"cantidad\":2}]'::jsonb
);")
sql "
set role authenticated;
set request.jwt.claim.sub = '$EMPLOYEE';
set request.jwt.claim.role = 'authenticated';
select public.cambiar_estado_pedido('$ORDER2', 'confirmado', null, null, null);" >/dev/null
check_eq "stock tras confirmar" "$(sql "select stock from public.products where id='$HARINA'")" "1"
sql "
set role authenticated;
set request.jwt.claim.sub = '$EMPLOYEE';
set request.jwt.claim.role = 'authenticated';
select public.cambiar_estado_pedido('$ORDER2', 'cancelado', 'Cliente desistió', null, null);" >/dev/null
check_eq "stock restaurado 1→3" "$(sql "select stock from public.products where id='$HARINA'")" "3"
check_eq "motivo guardado" "$(sql "select motivo_cancelacion from public.orders where id='$ORDER2'")" "Cliente desistió"

echo "== 7. Retiro: sin delivery y estado listo =="
ORDER3=$(sql "
set role anon;
set request.jwt.claim.sub = '';
select id || '|' || total || '|' || coalesce(zone_id::text,'null') || '|' || cliente_direccion
  from public.crear_pedido(
    '$STORE_A', 'Cliente Retiro', '04124444444', 'Dirección ignorada',
    '$ZONE', 'retiro', 'pago_movil', null,
    '[{\"product_id\":\"$HARINA\",\"cantidad\":1}]'::jsonb
  );")
ORDER3_ID=${ORDER3%%|*}
R3=${ORDER3#*|}; TOTAL3=${R3%%|*}
R3=${R3#*|}; ZONE3=${R3%%|*}; DIR3=${R3#*|}
check_eq "retiro no cobra delivery" "$TOTAL3" "10.00"
check_eq "retiro anula zona" "$ZONE3" "null"
check_eq "retiro fija dirección" "$DIR3" "Retiro en bodega"
for NEXT in confirmado preparando listo entregado; do
  sql "
  set role authenticated;
  set request.jwt.claim.sub = '$EMPLOYEE';
  set request.jwt.claim.role = 'authenticated';
  select public.cambiar_estado_pedido('$ORDER3_ID', '$NEXT', null, null, null);" >/dev/null
done
check_eq "retiro entregado" "$(sql "select estado from public.orders where id='$ORDER3_ID'")" "entregado"

echo "== 8. Roles bloqueados =="
check_fail "repartidor no cambia estado" "
set role authenticated;
set request.jwt.claim.sub = '$DELIVERY';
set request.jwt.claim.role = 'authenticated';
select public.cambiar_estado_pedido('$ORDER2', 'pendiente', null, null, null);"
check_fail "dueño ajeno no cambia estado" "
set role authenticated;
set request.jwt.claim.sub = '$OUTSIDER';
set request.jwt.claim.role = 'authenticated';
select public.cambiar_estado_pedido('$ORDER2', 'pendiente', null, null, null);"

echo "== 9. DML directo denegado =="
check_fail "INSERT directo denegado" "
set role authenticated;
set request.jwt.claim.sub = '$OWNER';
set request.jwt.claim.role = 'authenticated';
insert into public.orders (store_id, cliente_nombre, cliente_telefono, cliente_direccion, items, total)
values ('$STORE_A', 'Directo', '04125555555', 'Calle 5', '[]'::jsonb, 999);"
check_fail "UPDATE directo denegado" "
set role authenticated;
set request.jwt.claim.sub = '$OWNER';
set request.jwt.claim.role = 'authenticated';
update public.orders set total = 0 where id = '$ORDER1_ID';"
check_fail "INSERT directo de evento denegado" "
set role authenticated;
set request.jwt.claim.sub = '$OWNER';
set request.jwt.claim.role = 'authenticated';
insert into public.order_events (order_id, store_id, tipo, hasta)
values ('$ORDER1_ID', '$STORE_A', 'estado', 'entregado');"

echo "== 10. Invitaciones: tienda y rol deben coincidir =="
sql "
insert into public.bodega_invites (store_id, email, role) values
  ('$STORE_A', 'invitado@test.com', 'empleado'),
  ('$STORE_B', 'invitado2@test.com', 'repartidor')
on conflict (store_id, email) do nothing;"
check_fail "invitación no sirve para otra tienda" "
set role authenticated;
set request.jwt.claim.sub = '$INVITEE';
set request.jwt.claim.role = 'authenticated';
set request.jwt.claims = '{\"email\":\"invitado@test.com\"}';
insert into public.bodega_members (store_id, user_id, role) values ('$STORE_B', '$INVITEE', 'empleado');"
check_fail "invitación no sirve para otro rol" "
set role authenticated;
set request.jwt.claim.sub = '$INVITEE';
set request.jwt.claim.role = 'authenticated';
set request.jwt.claims = '{\"email\":\"invitado@test.com\"}';
insert into public.bodega_members (store_id, user_id, role) values ('$STORE_A', '$INVITEE', 'owner');"
sql "
set role authenticated;
set request.jwt.claim.sub = '$INVITEE';
set request.jwt.claim.role = 'authenticated';
set request.jwt.claims = '{\"email\":\"invitado@test.com\"}';
insert into public.bodega_members (store_id, user_id, role) values ('$STORE_A', '$INVITEE', 'empleado');" >/dev/null
check_eq "invitación válida aceptada" "$(sql "select role from public.bodega_members where store_id='$STORE_A' and user_id='$INVITEE'")" "empleado"

echo "== 11. Delivery exige zona si la tienda tiene zonas =="
check_fail "delivery sin zona rechazado" "
set role anon;
set request.jwt.claim.sub = '';
select public.crear_pedido(
  '$STORE_A', 'Cliente Sin Zona', '04126666666', 'Calle 6, casa 7',
  null, 'delivery', 'efectivo', null,
  '[{\"product_id\":\"$HARINA\",\"cantidad\":1}]'::jsonb
);"

echo "== 12. Anti-abuso por teléfono =="
for i in $(seq 1 10); do
  sql "
  set role anon;
  set request.jwt.claim.sub = '';
  select public.crear_pedido(
    '$STORE_A', 'Cliente Repetido', '04127777777', 'Calle 7, casa 8',
    '$ZONE', 'delivery', 'efectivo', null,
    '[{\"product_id\":\"$HARINA\",\"cantidad\":1}]'::jsonb
  );" >/dev/null
done
check_fail "pedido 11 rechazado" "
set role anon;
set request.jwt.claim.sub = '';
select public.crear_pedido(
  '$STORE_A', 'Cliente Repetido', '04127777777', 'Calle 7, casa 8',
  '$ZONE', 'delivery', 'efectivo', null,
  '[{\"product_id\":\"$HARINA\",\"cantidad\":1}]'::jsonb
);"

echo "== 13. Despacho con repartidor asignado =="
sql "update public.products set stock = 50 where id in ('$HARINA', '$CAFE');"
ORDER4=$(sql "
set role anon;
set request.jwt.claim.sub = '';
select id from public.crear_pedido(
  '$STORE_A', 'Cliente Delivery', '04128888001', 'Calle 8, casa 9',
  '$ZONE', 'delivery', 'efectivo', null,
  '[{\"product_id\":\"$HARINA\",\"cantidad\":1}]'::jsonb
);")
for NEXT in confirmado preparando; do
  sql "
  set role authenticated;
  set request.jwt.claim.sub = '$EMPLOYEE';
  set request.jwt.claim.role = 'authenticated';
  select public.cambiar_estado_pedido('$ORDER4', '$NEXT', null, null, null);" >/dev/null
done
D4=$(sql "
set role authenticated;
set request.jwt.claim.sub = '$EMPLOYEE';
set request.jwt.claim.role = 'authenticated';
select estado || '|' || coalesce(repartidor_user_id::text, 'null') || '|' ||
       coalesce(repartidor_nombre, 'null') || '|' || coalesce(repartidor_telefono, 'null')
  from public.despachar_pedido('$ORDER4', '$DELIVERY', null, null);")
check_eq "despacho asigna estado y repartidor" "$D4" "en_camino|$DELIVERY|Rafa Repartidor|04128888888"
check_eq "repartidor ve su entrega" "$(sql "
set role authenticated;
set request.jwt.claim.sub = '$DELIVERY';
set request.jwt.claim.role = 'authenticated';
select count(*) from public.orders where id='$ORDER4';")" "1"
check_eq "otro repartidor no ve entrega ajena" "$(sql "
set role authenticated;
set request.jwt.claim.sub = '$DELIVERY2';
set request.jwt.claim.role = 'authenticated';
select count(*) from public.orders where id='$ORDER4';")" "0"
check_eq "equipo lista dos repartidores" "$(sql "
set role authenticated;
set request.jwt.claim.sub = '$EMPLOYEE';
set request.jwt.claim.role = 'authenticated';
select count(*) from public.equipo_repartidores('$STORE_A');")" "2"
check_fail "repartidor no lista el equipo" "
set role authenticated;
set request.jwt.claim.sub = '$DELIVERY';
set request.jwt.claim.role = 'authenticated';
select * from public.equipo_repartidores('$STORE_A');"

ORDER8=$(sql "
set role anon;
set request.jwt.claim.sub = '';
select id from public.crear_pedido(
  '$STORE_A', 'Cliente Manual', '04128888005', 'Calle 12, casa 13',
  '$ZONE', 'delivery', 'efectivo', null,
  '[{\"product_id\":\"$HARINA\",\"cantidad\":1}]'::jsonb
);")
for NEXT in confirmado preparando; do
  sql "
  set role authenticated;
  set request.jwt.claim.sub = '$EMPLOYEE';
  set request.jwt.claim.role = 'authenticated';
  select public.cambiar_estado_pedido('$ORDER8', '$NEXT', null, null, null);" >/dev/null
done
D8=$(sql "
set role authenticated;
set request.jwt.claim.sub = '$EMPLOYEE';
set request.jwt.claim.role = 'authenticated';
select coalesce(repartidor_user_id::text, 'null') || '|' || coalesce(repartidor_nombre, 'null') || '|' ||
       coalesce(repartidor_telefono, 'null')
  from public.despachar_pedido('$ORDER8', null, 'Chofer Manual', '04120000000');")
check_eq "despacho manual sin usuario" "$D8" "null|Chofer Manual|04120000000"

echo "== 14. Reasignación y reglas de asignación =="
D4B=$(sql "
set role authenticated;
set request.jwt.claim.sub = '$EMPLOYEE';
set request.jwt.claim.role = 'authenticated';
select coalesce(repartidor_user_id::text, 'null') || '|' || coalesce(repartidor_nombre, 'null')
  from public.asignar_repartidor('$ORDER4', '$DELIVERY2', null, null);")
check_eq "reasigna sin cambiar estado" "$D4B" "$DELIVERY2|Rita Repartidora"
check_eq "estado intacto tras reasignar" "$(sql "select estado from public.orders where id='$ORDER4'")" "en_camino"
check_fail "repartidor no asigna entregas" "
set role authenticated;
set request.jwt.claim.sub = '$DELIVERY';
set request.jwt.claim.role = 'authenticated';
select public.asignar_repartidor('$ORDER4', '$DELIVERY', null, null);"
check_fail "no asigna a pedido finalizado" "
set role authenticated;
set request.jwt.claim.sub = '$EMPLOYEE';
set request.jwt.claim.role = 'authenticated';
select public.asignar_repartidor('$ORDER1_ID', '$DELIVERY', null, null);"

echo "== 15. Pool de entregas y entrega por el repartidor =="
ORDER5=$(sql "
set role anon;
set request.jwt.claim.sub = '';
select id from public.crear_pedido(
  '$STORE_A', 'Cliente Pool', '04128888002', 'Calle 9, casa 10',
  '$ZONE', 'delivery', 'efectivo', null,
  '[{\"product_id\":\"$HARINA\",\"cantidad\":1}]'::jsonb
);")
for NEXT in confirmado preparando en_camino; do
  sql "
  set role authenticated;
  set request.jwt.claim.sub = '$EMPLOYEE';
  set request.jwt.claim.role = 'authenticated';
  select public.cambiar_estado_pedido('$ORDER5', '$NEXT', null, null, null);" >/dev/null
done
check_eq "entrega sin asignar queda en pool" "$(sql "select coalesce(repartidor_user_id::text,'null') from public.orders where id='$ORDER5'")" "null"
check_eq "repartidor ve el pool" "$(sql "
set role authenticated;
set request.jwt.claim.sub = '$DELIVERY';
set request.jwt.claim.role = 'authenticated';
select count(*) from public.orders where id='$ORDER5';")" "1"
CLAIM=$(sql "
set role authenticated;
set request.jwt.claim.sub = '$DELIVERY2';
set request.jwt.claim.role = 'authenticated';
select coalesce(repartidor_user_id::text,'null') || '|' || coalesce(repartidor_nombre,'null')
  from public.reclamar_entrega('$ORDER5');")
check_eq "repartidor reclama la entrega" "$CLAIM" "$DELIVERY2|Rita Repartidora"
check_fail "no se reclama dos veces" "
set role authenticated;
set request.jwt.claim.sub = '$DELIVERY';
set request.jwt.claim.role = 'authenticated';
select public.reclamar_entrega('$ORDER5');"
check_eq "el pool deja de ser visible para el otro" "$(sql "
set role authenticated;
set request.jwt.claim.sub = '$DELIVERY';
set request.jwt.claim.role = 'authenticated';
select count(*) from public.orders where id='$ORDER5';")" "0"
check_eq "el repartidor asignado entrega" "$(sql "
set role authenticated;
set request.jwt.claim.sub = '$DELIVERY2';
set request.jwt.claim.role = 'authenticated';
select estado from public.cambiar_estado_pedido('$ORDER5', 'entregado', null, null, null);")" "entregado"
check_eq "sigue viendo su pedido entregado" "$(sql "
set role authenticated;
set request.jwt.claim.sub = '$DELIVERY2';
set request.jwt.claim.role = 'authenticated';
select count(*) from public.orders where id='$ORDER5';")" "1"

ORDER6=$(sql "
set role anon;
set request.jwt.claim.sub = '';
select id from public.crear_pedido(
  '$STORE_A', 'Cliente Driver', '04128888003', 'Calle 10, casa 11',
  '$ZONE', 'delivery', 'efectivo', null,
  '[{\"product_id\":\"$HARINA\",\"cantidad\":1}]'::jsonb
);")
for NEXT in confirmado preparando; do
  sql "
  set role authenticated;
  set request.jwt.claim.sub = '$EMPLOYEE';
  set request.jwt.claim.role = 'authenticated';
  select public.cambiar_estado_pedido('$ORDER6', '$NEXT', null, null, null);" >/dev/null
done
check_fail "repartidor no despacha pedidos" "
set role authenticated;
set request.jwt.claim.sub = '$DELIVERY';
set request.jwt.claim.role = 'authenticated';
select public.despachar_pedido('$ORDER6', '$DELIVERY', null, null);"
sql "
set role authenticated;
set request.jwt.claim.sub = '$EMPLOYEE';
set request.jwt.claim.role = 'authenticated';
select public.despachar_pedido('$ORDER6', '$DELIVERY', null, null);" >/dev/null
check_fail "repartidor no cancela" "
set role authenticated;
set request.jwt.claim.sub = '$DELIVERY';
set request.jwt.claim.role = 'authenticated';
select public.cambiar_estado_pedido('$ORDER6', 'cancelado', null, null, null);"
check_fail "otro repartidor no entrega lo ajeno" "
set role authenticated;
set request.jwt.claim.sub = '$DELIVERY2';
set request.jwt.claim.role = 'authenticated';
select public.cambiar_estado_pedido('$ORDER6', 'entregado', null, null, null);"
check_eq "repartidor asignado confirma entrega" "$(sql "
set role authenticated;
set request.jwt.claim.sub = '$DELIVERY';
set request.jwt.claim.role = 'authenticated';
select estado from public.cambiar_estado_pedido('$ORDER6', 'entregado', null, null, null);")" "entregado"

echo "== 16. Chat cliente-bodega y rate limit =="
TOKEN4=$(sql "select chat_token from public.orders where id='$ORDER4'")
CHAT=$(sql "
set role anon;
set request.jwt.claim.sub = '';
select autor || '|' || autor_nombre || '|' || body
  from public.pedido_chat_enviar('$ORDER4', '$TOKEN4', 'Cliente Delivery', 'Hola, ¿ya sale?', null);")
check_eq "cliente envía mensaje con token" "$CHAT" "cliente|Cliente Delivery|Hola, ¿ya sale?"
check_fail "token inválido no escribe" "
set role anon;
set request.jwt.claim.sub = '';
select public.pedido_chat_enviar('$ORDER4', gen_random_uuid(), 'Intruso', 'hola', null);"
check_fail "mensaje vacío rechazado" "
set role anon;
set request.jwt.claim.sub = '';
select public.pedido_chat_enviar('$ORDER4', '$TOKEN4', 'Cliente Delivery', '   ', null);"
sql "
set role authenticated;
set request.jwt.claim.sub = '$EMPLOYEE';
set request.jwt.claim.role = 'authenticated';
insert into public.bodega_messages (store_id, order_id, autor, autor_nombre, body)
values ('$STORE_A', '$ORDER4', 'bodega', 'Luis Empleado', 'Sale en 10 minutos.');" >/dev/null
check_eq "panel responde al cliente" "$(sql "select count(*) from public.bodega_messages where order_id='$ORDER4' and autor='bodega'")" "1"
check_eq "cliente lee ambos mensajes" "$(sql "
set role anon;
set request.jwt.claim.sub = '';
select count(*) from public.pedido_chat_leer('$ORDER4', '$TOKEN4');")" "2"
check_fail "repartidor no escribe en el chat" "
set role authenticated;
set request.jwt.claim.sub = '$DELIVERY2';
set request.jwt.claim.role = 'authenticated';
insert into public.bodega_messages (store_id, order_id, autor, autor_nombre, body)
values ('$STORE_A', '$ORDER4', 'bodega', 'Rita', 'mensaje indebido');"
sql "
set role authenticated;
set request.jwt.claim.sub = '$EMPLOYEE';
set request.jwt.claim.role = 'authenticated';
select public.chat_marcar_leido('$ORDER4');" >/dev/null
check_eq "panel marca leído" "$(sql "select count(*) from public.bodega_messages where order_id='$ORDER4' and autor='cliente' and leido_bodega=false")" "0"
check_fail "repartidor no marca leído" "
set role authenticated;
set request.jwt.claim.sub = '$DELIVERY2';
set request.jwt.claim.role = 'authenticated';
select public.chat_marcar_leido('$ORDER4');"

ORDER7=$(sql "
set role anon;
set request.jwt.claim.sub = '';
select id from public.crear_pedido(
  '$STORE_A', 'Cliente Rate', '04128888004', 'Calle 11, casa 12',
  '$ZONE', 'delivery', 'efectivo', null,
  '[{\"product_id\":\"$HARINA\",\"cantidad\":1}]'::jsonb
);")
TOKEN7=$(sql "select chat_token from public.orders where id='$ORDER7'")
for i in $(seq 1 20); do
  sql "
  set role anon;
  set request.jwt.claim.sub = '';
  select public.pedido_chat_enviar('$ORDER7', '$TOKEN7', 'Cliente Rate', 'mensaje $i', null);" >/dev/null
done
check_fail "rate limit corta el mensaje 21" "
set role anon;
set request.jwt.claim.sub = '';
select public.pedido_chat_enviar('$ORDER7', '$TOKEN7', 'Cliente Rate', 'mensaje 21', null);"
check_eq "cancelación por token" "$(sql "
set role anon;
set request.jwt.claim.sub = '';
select estado from public.pedido_cancelar_cliente('$ORDER7', '$TOKEN7');")" "cancelado"
check_fail "chat cerrado tras cancelar" "
set role anon;
set request.jwt.claim.sub = '';
select public.pedido_chat_enviar('$ORDER7', '$TOKEN7', 'Cliente Rate', 'post cancelado', null);"

echo "== 17. Evidencia fotográfica y storage =="
PHOTO=$(sql "
set role authenticated;
set request.jwt.claim.sub = '$DELIVERY';
set request.jwt.claim.role = 'authenticated';
select kind || '|' || path from public.registrar_foto_pedido(
  '$ORDER6', 'entrega', 'stores/$STORE_A/fotos/$ORDER6/evidencia.jpg'
);")
check_eq "repartidor registra foto de entrega" "$PHOTO" "entrega|stores/$STORE_A/fotos/$ORDER6/evidencia.jpg"
check_fail "ruta de foto de otro pedido rechazada" "
set role authenticated;
set request.jwt.claim.sub = '$DELIVERY';
set request.jwt.claim.role = 'authenticated';
select public.registrar_foto_pedido('$ORDER6', 'entrega', 'stores/$STORE_A/fotos/$ORDER4/robo.jpg');"
check_fail "ajeno no registra fotos" "
set role authenticated;
set request.jwt.claim.sub = '$OUTSIDER';
set request.jwt.claim.role = 'authenticated';
select public.registrar_foto_pedido('$ORDER6', 'entrega', 'stores/$STORE_A/fotos/$ORDER6/ajeno.jpg');"
check_fail "repartidor ajeno no registra fotos" "
set role authenticated;
set request.jwt.claim.sub = '$DELIVERY2';
set request.jwt.claim.role = 'authenticated';
select public.registrar_foto_pedido('$ORDER6', 'entrega', 'stores/$STORE_A/fotos/$ORDER6/ajena.jpg');"
check_fail "INSERT directo de foto denegado" "
set role authenticated;
set request.jwt.claim.sub = '$EMPLOYEE';
set request.jwt.claim.role = 'authenticated';
insert into public.order_photos (store_id, order_id, kind, path)
values ('$STORE_A', '$ORDER6', 'otro', 'stores/$STORE_A/fotos/$ORDER6/directa.jpg');"
check_eq "dueño/empleado ve la evidencia" "$(sql "
set role authenticated;
set request.jwt.claim.sub = '$EMPLOYEE';
set request.jwt.claim.role = 'authenticated';
select count(*) from public.order_photos where order_id='$ORDER6';")" "1"
check_eq "repartidor asignado ve la evidencia" "$(sql "
set role authenticated;
set request.jwt.claim.sub = '$DELIVERY';
set request.jwt.claim.role = 'authenticated';
select count(*) from public.order_photos where order_id='$ORDER6';")" "1"
check_eq "repartidor ajeno no ve la evidencia" "$(sql "
set role authenticated;
set request.jwt.claim.sub = '$DELIVERY2';
set request.jwt.claim.role = 'authenticated';
select count(*) from public.order_photos where order_id='$ORDER6';")" "0"
sql "
set role authenticated;
set request.jwt.claim.sub = '$DELIVERY';
set request.jwt.claim.role = 'authenticated';
insert into storage.objects (bucket_id, name, owner)
values ('pedidos', 'stores/$STORE_A/fotos/$ORDER6/evidencia.jpg', '$DELIVERY');" >/dev/null
check_eq "storage permite subir al asignado" "$(sql "select count(*) from storage.objects where name='stores/$STORE_A/fotos/$ORDER6/evidencia.jpg'")" "1"
check_fail "storage bloquea al repartidor ajeno" "
set role authenticated;
set request.jwt.claim.sub = '$DELIVERY2';
set request.jwt.claim.role = 'authenticated';
insert into storage.objects (bucket_id, name, owner)
values ('pedidos', 'stores/$STORE_A/fotos/$ORDER6/robo.jpg', '$DELIVERY2');"

echo "== 18. Seguimiento público sin datos internos =="
TOKEN6=$(sql "select chat_token from public.orders where id='$ORDER6'")
SEG=$(sql "
set role anon;
set request.jwt.claim.sub = '';
select (j->'order'->>'estado') || '|' || (j->'store'->>'nombre') || '|' ||
       jsonb_array_length(j->'events') || '|' || jsonb_array_length(j->'messages')
  from (select public.pedido_seguimiento('$ORDER6', '$TOKEN6') as j) s;")
check_eq "seguimiento devuelve pedido y timeline" "$SEG" "entregado|Tienda A|5|0"
check_eq "seguimiento oculta datos internos" "$(sql "
set role anon;
set request.jwt.claim.sub = '';
select ((j ? 'chat_token') or ((j->'order') ? 'repartidor_telefono'))::text
  from (select public.pedido_seguimiento('$ORDER6', '$TOKEN6') as j) s;")" "false"
check_eq "token incorrecto no filtra nada" "$(sql "
set role anon;
set request.jwt.claim.sub = '';
select (public.pedido_seguimiento('$ORDER6', gen_random_uuid()) is null)::text;")" "true"
check_eq "pedido_con_token coincide" "$(sql "
set role anon;
set request.jwt.claim.sub = '';
select (id = '$ORDER6')::text from public.pedido_con_token('$ORDER6', '$TOKEN6');")" "true"
check_eq "eventos públicos solo de estado" "$(sql "
set role anon;
set request.jwt.claim.sub = '';
select count(*) from public.pedido_eventos_publicos('$ORDER6', '$TOKEN6');")" "5"
check_eq "seguimiento refleja cancelación" "$(sql "
set role anon;
set request.jwt.claim.sub = '';
select (public.pedido_seguimiento('$ORDER7', '$TOKEN7')->'order'->>'estado');")" "cancelado"

echo "== 19. RLS: cada rol ve lo que le corresponde =="
check_eq "dueño ajeno no ve pedidos" "$(sql "
set role authenticated;
set request.jwt.claim.sub = '$OUTSIDER';
set request.jwt.claim.role = 'authenticated';
select count(*) from public.orders;")" "0"
check_ne "dueño ve pedidos de su tienda" "$(sql "
set role authenticated;
set request.jwt.claim.sub = '$OWNER';
set request.jwt.claim.role = 'authenticated';
select count(*) from public.orders;")" "0"
check_eq "empleado ve pedidos de la tienda" "$(sql "
set role authenticated;
set request.jwt.claim.sub = '$EMPLOYEE';
set request.jwt.claim.role = 'authenticated';
select count(*) from public.orders where id='$ORDER1_ID';")" "1"
check_eq "repartidor no ve pedidos entregados sin asignar" "$(sql "
set role authenticated;
set request.jwt.claim.sub = '$DELIVERY';
set request.jwt.claim.role = 'authenticated';
select count(*) from public.orders where id='$ORDER1_ID';")" "0"

echo "== 20. Reversos de estado =="
STOCK0=$(sql "select stock from public.products where id='$HARINA'")
ORDER9=$(sql "
set role anon;
set request.jwt.claim.sub = '';
select id from public.crear_pedido(
  '$STORE_A', 'Cliente Reverso', '04128888009', 'Calle 20, casa 21',
  '$ZONE', 'delivery', 'efectivo', null,
  '[{\"product_id\":\"$HARINA\",\"cantidad\":1}]'::jsonb
);")
sql "
set role authenticated;
set request.jwt.claim.sub = '$EMPLOYEE';
set request.jwt.claim.role = 'authenticated';
select public.cambiar_estado_pedido('$ORDER9', 'confirmado', null, null, null);" >/dev/null
check_eq "confirmar descuenta stock" "$(sql "select stock from public.products where id='$HARINA'")" "$((STOCK0 - 1))"
sql "
set role authenticated;
set request.jwt.claim.sub = '$EMPLOYEE';
set request.jwt.claim.role = 'authenticated';
select public.revertir_estado_pedido('$ORDER9', 'pendiente', 'Corrección de prueba');" >/dev/null
check_eq "reverso a pendiente devuelve stock" "$(sql "select stock from public.products where id='$HARINA'")" "$STOCK0"
check_eq "estado tras reverso a pendiente" "$(sql "select estado from public.orders where id='$ORDER9'")" "pendiente"
check_eq "evento de reverso con motivo" "$(sql "
select desde || '>' || hasta || '|' || motivo || '|' || (detalle->>'reverso')
  from public.order_events
 where order_id='$ORDER9'
 order by created_at desc, id desc
 limit 1;")" "confirmado>pendiente|Corrección de prueba|true"

for NEXT in confirmado preparando; do
  sql "
  set role authenticated;
  set request.jwt.claim.sub = '$EMPLOYEE';
  set request.jwt.claim.role = 'authenticated';
  select public.cambiar_estado_pedido('$ORDER9', '$NEXT', null, null, null);" >/dev/null
done
STOCK1=$((STOCK0 - 1))
sql "
set role authenticated;
set request.jwt.claim.sub = '$EMPLOYEE';
set request.jwt.claim.role = 'authenticated';
select public.revertir_estado_pedido('$ORDER9', 'confirmado', 'Error de preparación');" >/dev/null
check_eq "reverso preparando→confirmado no mueve stock" "$(sql "select stock from public.products where id='$HARINA'")" "$STOCK1"
check_eq "estado tras reverso a confirmado" "$(sql "select estado from public.orders where id='$ORDER9'")" "confirmado"

sql "
set role authenticated;
set request.jwt.claim.sub = '$EMPLOYEE';
set request.jwt.claim.role = 'authenticated';
select public.cambiar_estado_pedido('$ORDER9', 'preparando', null, null, null);" >/dev/null
sql "
set role authenticated;
set request.jwt.claim.sub = '$EMPLOYEE';
set request.jwt.claim.role = 'authenticated';
select public.despachar_pedido('$ORDER9', '$DELIVERY', null, null);" >/dev/null
check_eq "pedido en camino con repartidor" "$(sql "select estado || '|' || coalesce(repartidor_user_id::text,'null') from public.orders where id='$ORDER9'")" "en_camino|$DELIVERY"
sql "
set role authenticated;
set request.jwt.claim.sub = '$EMPLOYEE';
set request.jwt.claim.role = 'authenticated';
select public.revertir_estado_pedido('$ORDER9', 'preparando', 'El repartidor no salió');" >/dev/null
check_eq "reverso en_camino→preparando limpia repartidor" "$(sql "select coalesce(repartidor_user_id::text,'null') from public.orders where id='$ORDER9'")" "null"
check_eq "reverso en_camino→preparando no mueve stock" "$(sql "select stock from public.products where id='$HARINA'")" "$STOCK1"

sql "
set role authenticated;
set request.jwt.claim.sub = '$EMPLOYEE';
set request.jwt.claim.role = 'authenticated';
select public.despachar_pedido('$ORDER9', '$DELIVERY', null, null);" >/dev/null
sql "
set role authenticated;
set request.jwt.claim.sub = '$DELIVERY';
set request.jwt.claim.role = 'authenticated';
select public.cambiar_estado_pedido('$ORDER9', 'entregado', null, null, null);" >/dev/null
check_eq "repartidor entrega el pedido" "$(sql "select estado from public.orders where id='$ORDER9'")" "entregado"
sql "
set role authenticated;
set request.jwt.claim.sub = '$EMPLOYEE';
set request.jwt.claim.role = 'authenticated';
select public.revertir_estado_pedido('$ORDER9', 'en_camino', 'Entrega marcada por error');" >/dev/null
check_eq "reverso entregado→en_camino conserva repartidor" "$(sql "select coalesce(repartidor_user_id::text,'null') from public.orders where id='$ORDER9'")" "$DELIVERY"
check_eq "reverso entregado→en_camino no mueve stock" "$(sql "select stock from public.products where id='$HARINA'")" "$STOCK1"
sql "
set role authenticated;
set request.jwt.claim.sub = '$EMPLOYEE';
set request.jwt.claim.role = 'authenticated';
select public.revertir_estado_pedido('$ORDER9', 'pendiente', 'Devolución total de prueba');" >/dev/null
check_eq "reverso a pendiente desde entregado devuelve stock" "$(sql "select stock from public.products where id='$HARINA'")" "$STOCK0"
check_eq "reverso a pendiente limpia repartidor" "$(sql "select coalesce(repartidor_user_id::text,'null') from public.orders where id='$ORDER9'")" "null"

sql "
set role authenticated;
set request.jwt.claim.sub = '$EMPLOYEE';
set request.jwt.claim.role = 'authenticated';
select public.cambiar_estado_pedido('$ORDER9', 'cancelado', 'Cliente desistió', null, null);" >/dev/null
sql "
set role authenticated;
set request.jwt.claim.sub = '$EMPLOYEE';
set request.jwt.claim.role = 'authenticated';
select public.revertir_estado_pedido('$ORDER9', 'pendiente', 'Cliente retomó el pedido');" >/dev/null
check_eq "reactivar cancelado deja pendiente" "$(sql "select estado from public.orders where id='$ORDER9'")" "pendiente"
check_eq "reactivar cancelado limpia motivo" "$(sql "select coalesce(motivo_cancelacion,'null') from public.orders where id='$ORDER9'")" "null"

sql "
set role authenticated;
set request.jwt.claim.sub = '$EMPLOYEE';
set request.jwt.claim.role = 'authenticated';
select public.cambiar_estado_pedido('$ORDER9', 'confirmado', null, null, null);" >/dev/null
check_fail "repartidor no revierte estados" "
set role authenticated;
set request.jwt.claim.sub = '$DELIVERY';
set request.jwt.claim.role = 'authenticated';
select public.revertir_estado_pedido('$ORDER9', 'pendiente', 'Intento de repartidor');"
check_fail "reverso inválido confirmado→entregado" "
set role authenticated;
set request.jwt.claim.sub = '$EMPLOYEE';
set request.jwt.claim.role = 'authenticated';
select public.revertir_estado_pedido('$ORDER9', 'entregado', 'Reverso inválido de prueba');"
check_fail "reverso exige motivo" "
set role authenticated;
set request.jwt.claim.sub = '$EMPLOYEE';
set request.jwt.claim.role = 'authenticated';
select public.revertir_estado_pedido('$ORDER9', 'pendiente', '');"

echo "== 21. Venta de mostrador (POS) =="
sql "update public.products set stock = 20 where id in ('$HARINA', '$CAFE');"

VENTA1=$(sql "
set role authenticated;
set request.jwt.claim.sub = '$EMPLOYEE';
set request.jwt.claim.role = 'authenticated';
set request.jwt.claims = '{\"email\":\"empleado@test.com\"}';
select id || '|' || total || '|' || estado || '|' || origen || '|' || tipo || '|' || pago_anticipado || '|' || numero
  from public.crear_venta_mostrador(
    '$STORE_A',
    '[{\"product_id\":\"$HARINA\",\"cantidad\":2},{\"product_id\":\"$CAFE\",\"cantidad\":1}]'::jsonb,
    '', '', 'efectivo', 'venta de prueba', true
  );")
VENTA1_ID=${VENTA1%%|*}
V1=${VENTA1#*|}; VENTA1_TOTAL=${V1%%|*}
V1=${V1#*|}; VENTA1_ESTADO=${V1%%|*}
V1=${V1#*|}; VENTA1_ORIGEN=${V1%%|*}
V1=${V1#*|}; VENTA1_TIPO=${V1%%|*}
V1=${V1#*|}; VENTA1_PAGADO=${V1%%|*}
VENTA1_NUM=${V1##*|}
check_eq "POS calcula total con oferta" "$VENTA1_TOTAL" "200.00"
check_eq "POS queda entregado" "$VENTA1_ESTADO" "entregado"
check_eq "POS origen mostrador" "$VENTA1_ORIGEN" "mostrador"
check_eq "POS tipo retiro" "$VENTA1_TIPO" "retiro"
check_eq "POS cobrado anticipado" "$VENTA1_PAGADO" "true"
check_ne "POS asigna número humano" "$VENTA1_NUM" ""
check_eq "POS descuenta stock harina" "$(sql "select stock from public.products where id='$HARINA'")" "18"
check_eq "POS descuenta stock café" "$(sql "select stock from public.products where id='$CAFE'")" "19"
check_eq "POS nombre por defecto" "$(sql "select cliente_nombre from public.orders where id='$VENTA1_ID'")" "Cliente mostrador"
check_eq "POS evento con actor y origen" "$(sql "
select coalesce(desde, 'null') || '>' || hasta || '|' || actor_nombre || '|' || (detalle->>'origen')
  from public.order_events
 where order_id='$VENTA1_ID'
 order by created_at desc, id desc
 limit 1;")" "null>entregado|Luis Empleado|mostrador"

PAGOS_ANTES=$(sql "select count(*) from public.bodega_payments")
VENTA2=$(sql "
set role authenticated;
set request.jwt.claim.sub = '$EMPLOYEE';
set request.jwt.claim.role = 'authenticated';
set request.jwt.claims = '{\"email\":\"empleado@test.com\"}';
select id || '|' || total || '|' || metodo_pago || '|' || pago_anticipado || '|' || cliente_nombre || '|' || cliente_telefono
  from public.crear_venta_mostrador(
    '$STORE_A',
    '[{\"nombre\":\"Combo del día\",\"precio\":150,\"cantidad\":2},{\"nombre\":\"Refresco\",\"precio\":50,\"cantidad\":1}]'::jsonb,
    'Ana Cliente', '04141234567', 'fiado', 'crédito de prueba', true
  );")
VENTA2_ID=${VENTA2%%|*}
V2=${VENTA2#*|}; VENTA2_TOTAL=${V2%%|*}
V2=${V2#*|}; VENTA2_METODO=${V2%%|*}
V2=${V2#*|}; VENTA2_PAGADO=${V2%%|*}
V2=${V2#*|}; VENTA2_NOMBRE=${V2%%|*}
VENTA2_TEL=${V2##*|}
check_eq "POS líneas libres suman" "$VENTA2_TOTAL" "350.00"
check_eq "POS fiado guarda método" "$VENTA2_METODO" "fiado"
check_eq "POS fiado no está pagado" "$VENTA2_PAGADO" "false"
check_eq "POS fiado guarda cliente" "$VENTA2_NOMBRE" "Ana Cliente"
check_eq "POS fiado guarda teléfono" "$VENTA2_TEL" "04141234567"
check_eq "POS fiado no inserta pago" "$(sql "select count(*) from public.bodega_payments")" "$PAGOS_ANTES"
check_eq "POS línea libre sin producto" "$(sql "select coalesce(items->0->>'product_id', 'null') from public.orders where id='$VENTA2_ID'")" "null"
check_eq "POS fiado suma stock intacto" "$(sql "select stock from public.products where id='$HARINA'")" "18"

check_eq "POS venta anónima bloqueada" "$(sql "
set role anon;
set request.jwt.claim.sub = '';
set request.jwt.claim.role = 'anon';
select count(*) from public.crear_venta_mostrador(
  '$STORE_A', '[{\"product_id\":\"$HARINA\",\"cantidad\":1}]'::jsonb,
  '', '', 'efectivo', null, true
);" 2>/dev/null || echo "ERROR")" "ERROR"

check_fail "POS repartidor bloqueado" "
set role authenticated;
set request.jwt.claim.sub = '$DELIVERY';
set request.jwt.claim.role = 'authenticated';
select public.crear_venta_mostrador(
  '$STORE_A', '[{\"product_id\":\"$HARINA\",\"cantidad\":1}]'::jsonb,
  '', '', 'efectivo', null, true
);"

check_fail "POS sin items rechazado" "
set role authenticated;
set request.jwt.claim.sub = '$EMPLOYEE';
set request.jwt.claim.role = 'authenticated';
select public.crear_venta_mostrador(
  '$STORE_A', '[]'::jsonb, '', '', 'efectivo', null, true
);"

check_fail "POS método inválido rechazado" "
set role authenticated;
set request.jwt.claim.sub = '$EMPLOYEE';
set request.jwt.claim.role = 'authenticated';
select public.crear_venta_mostrador(
  '$STORE_A', '[{\"product_id\":\"$HARINA\",\"cantidad\":1}]'::jsonb,
  '', '', 'bitcoin', null, true
);"

sql "update public.products set stock = 1 where id = '$HARINA';"
check_fail "POS stock insuficiente rechazado" "
set role authenticated;
set request.jwt.claim.sub = '$EMPLOYEE';
set request.jwt.claim.role = 'authenticated';
select public.crear_venta_mostrador(
  '$STORE_A', '[{\"product_id\":\"$HARINA\",\"cantidad\":2}]'::jsonb,
  '', '', 'efectivo', null, true
);"
check_eq "POS rollback conserva stock" "$(sql "select stock from public.products where id='$HARINA'")" "1"

VENTA3=$(sql "
set role authenticated;
set request.jwt.claim.sub = '$EMPLOYEE';
set request.jwt.claim.role = 'authenticated';
select total || '|' || (select stock from public.products where id='$HARINA')
  from public.crear_venta_mostrador(
    '$STORE_A', '[{\"product_id\":\"$HARINA\",\"cantidad\":2}]'::jsonb,
    '', '', 'efectivo', null, false
  );")
check_eq "POS sin control de stock vende igual" "$VENTA3" "20.00|1"

check_eq "POS delivery bloqueado en modo stand" "$(sql "
update public.stores set solo_retiro = true where id = '$STORE_A';
set role anon;
set request.jwt.claim.sub = '';
set request.jwt.claim.role = 'anon';
select count(*) from public.crear_pedido(
  '$STORE_A', 'Cliente Stand', '04149999999', 'Calle 9, casa 9',
  null, 'delivery', 'efectivo', null,
  '[{\"product_id\":\"$HARINA\",\"cantidad\":1}]'::jsonb
);" 2>/dev/null || echo "ERROR")" "ERROR"

check_eq "POS retiro permitido en modo stand" "$(sql "
set role anon;
set request.jwt.claim.sub = '';
set request.jwt.claim.role = 'anon';
select tipo from public.crear_pedido(
  '$STORE_A', 'Cliente Stand', '04149999999', 'Calle 9, casa 9',
  null, 'retiro', 'efectivo', null,
  '[{\"product_id\":\"$HARINA\",\"cantidad\":1}]'::jsonb
);")" "retiro"

sql "update public.stores set solo_retiro = false where id = '$STORE_A'; update public.products set stock = 20 where id = '$HARINA';"

echo "== 22. Fiado: plazo, vencimiento e inicial =="
check_eq "fiado viejo usa plazo de tienda" "$(sql "select coalesce(fiado_plazo_dias::text, 'null') || '|' || (fiado_vencimiento = current_date + 7)::text from public.orders where id='$VENTA2_ID'")" "7|true"
check_eq "fiado viejo sin inicial" "$(sql "select fiado_inicial::text from public.orders where id='$VENTA2_ID'")" "0.00"

F1=$(sql "
set role authenticated;
set request.jwt.claim.sub = '$EMPLOYEE';
set request.jwt.claim.role = 'authenticated';
set request.jwt.claims = '{\"email\":\"empleado@test.com\"}';
select id || '|' || total || '|' || fiado_inicial || '|' || fiado_plazo_dias || '|' ||
       (fiado_vencimiento = current_date + 15)::text || '|' || pago_anticipado
  from public.crear_venta_mostrador(
    '$STORE_A',
    '[{\"nombre\":\"Cena navideña\",\"precio\":200,\"cantidad\":1}]'::jsonb,
    'Cliente Inicial', '04141111111', 'fiado', 'inicial en Bs.', true,
    15, null, 50, 'efectivo', 'VES', 'INI-1'
  );")
F1_ID=${F1%%|*}
R=${F1#*|}; F1_TOTAL=${R%%|*}
R=${R#*|}; F1_INICIAL=${R%%|*}
R=${R#*|}; F1_PLAZO=${R%%|*}
R=${R#*|}; F1_VENCE=${R%%|*}
F1_PAGADO=${R##*|}
check_eq "fiado total" "$F1_TOTAL" "200.00"
check_eq "fiado inicial en Bs." "$F1_INICIAL" "50.00"
check_eq "fiado plazo 15" "$F1_PLAZO" "15"
check_eq "fiado vence en 15 días" "$F1_VENCE" "true"
check_eq "fiado con saldo no está pagado" "$F1_PAGADO" "false"
check_eq "fiado inserta pago inicial" "$(sql "select monto || '|' || moneda || '|' || metodo || '|' || referencia from public.bodega_payments where order_id='$F1_ID'")" "50.00|VES|efectivo|INI-1"
check_eq "fiado saldo real" "$(sql "select (total - fiado_inicial)::text from public.orders where id='$F1_ID'")" "150.00"

F2=$(sql "
set role authenticated;
set request.jwt.claim.sub = '$EMPLOYEE';
set request.jwt.claim.role = 'authenticated';
set request.jwt.claims = '{\"email\":\"empleado@test.com\"}';
select id || '|' || total || '|' || fiado_inicial || '|' || (fiado_vencimiento = current_date + 3)::text
  from public.crear_venta_mostrador(
    '$STORE_A',
    '[{\"nombre\":\"Cena USD\",\"precio\":200,\"cantidad\":1}]'::jsonb,
    'Cliente USD', '04142222222', 'fiado', 'inicial USD', true,
    null, current_date + 3, 1, 'zelle', 'USD', 'USD-1'
  );")
F2_ID=${F2%%|*}
R=${F2#*|}; F2_TOTAL=${R%%|*}
R=${R#*|}; F2_INICIAL=${R%%|*}
F2_VENCE=${R##*|}
check_eq "fiado inicial USD convertible" "$F2_TOTAL|$F2_INICIAL" "200.00|100.00"
check_eq "fiado fecha personalizada" "$F2_VENCE" "true"
check_eq "fiado pago USD original" "$(sql "select monto || '|' || moneda || '|' || metodo from public.bodega_payments where order_id='$F2_ID'")" "1.00|USD|zelle"

check_fail "fiado rechaza inicial mayor al total" "
set role authenticated;
set request.jwt.claim.sub = '$EMPLOYEE';
set request.jwt.claim.role = 'authenticated';
select public.crear_venta_mostrador(
  '$STORE_A', '[{\"nombre\":\"Cena\",\"precio\":100,\"cantidad\":1}]'::jsonb,
  'Cliente', '04143333333', 'fiado', null, true,
  7, null, 101, 'efectivo', 'VES', null
);"

check_fail "fiado rechaza método inicial fiado" "
set role authenticated;
set request.jwt.claim.sub = '$EMPLOYEE';
set request.jwt.claim.role = 'authenticated';
select public.crear_venta_mostrador(
  '$STORE_A', '[{\"nombre\":\"Cena\",\"precio\":100,\"cantidad\":1}]'::jsonb,
  'Cliente', '04144444444', 'fiado', null, true,
  7, null, 10, 'fiado', 'VES', null
);"

check_fail "fiado rechaza vencimiento pasado" "
set role authenticated;
set request.jwt.claim.sub = '$EMPLOYEE';
set request.jwt.claim.role = 'authenticated';
select public.crear_venta_mostrador(
  '$STORE_A', '[{\"nombre\":\"Cena\",\"precio\":100,\"cantidad\":1}]'::jsonb,
  'Cliente', '04145555555', 'fiado', null, true,
  null, current_date - 1, 0, null, 'VES', null
);"

check_eq "fiado viejo sin pago inicial" "$(sql "select count(*) from public.bodega_payments where order_id='$VENTA2_ID'")" "0"

echo "== 23. Modo cliente: PIN de desbloqueo =="
sql "
set role authenticated;
set request.jwt.claim.sub = '$OWNER';
set request.jwt.claim.role = 'authenticated';
select public.configurar_pin_mostrador('$STORE_A', '482917');" >/dev/null
check_eq "PIN se guarda hasheado" "$(sql "select (pin_mostrador_hash <> '482917')::text from public.stores where id='$STORE_A'")" "true"
check_eq "dueño verifica PIN correcto" "$(sql "
set role authenticated;
set request.jwt.claim.sub = '$OWNER';
set request.jwt.claim.role = 'authenticated';
select public.verificar_pin_mostrador('$STORE_A', '482917');")" "t"
check_eq "empleado verifica PIN correcto" "$(sql "
set role authenticated;
set request.jwt.claim.sub = '$EMPLOYEE';
set request.jwt.claim.role = 'authenticated';
select public.verificar_pin_mostrador('$STORE_A', '482917');")" "t"
check_eq "PIN incorrecto devuelve false" "$(sql "
set role authenticated;
set request.jwt.claim.sub = '$OWNER';
set request.jwt.claim.role = 'authenticated';
select public.verificar_pin_mostrador('$STORE_A', '000000');")" "f"
check_fail "repartidor no puede verificar PIN" "
set role authenticated;
set request.jwt.claim.sub = '$DELIVERY';
set request.jwt.claim.role = 'authenticated';
select public.verificar_pin_mostrador('$STORE_A', '482917');"
check_fail "empleado no configura PIN" "
set role authenticated;
set request.jwt.claim.sub = '$EMPLOYEE';
set request.jwt.claim.role = 'authenticated';
select public.configurar_pin_mostrador('$STORE_A', '111111');"

for i in 1 2 3 4; do
  sql "
  set role authenticated;
  set request.jwt.claim.sub = '$OWNER';
  set request.jwt.claim.role = 'authenticated';
  select public.verificar_pin_mostrador('$STORE_A', '000000');" >/dev/null
done
check_fail "PIN se bloquea tras 5 fallos" "
set role authenticated;
set request.jwt.claim.sub = '$OWNER';
set request.jwt.claim.role = 'authenticated';
select public.verificar_pin_mostrador('$STORE_A', '482917');"
sql "update public.stores set pin_intentos = 0, pin_bloqueado_hasta = null where id = '$STORE_A';"

echo
echo "RESULT: $PASS passed, $FAIL failed"
if [[ $FAIL -gt 0 ]]; then
  exit 1
fi
