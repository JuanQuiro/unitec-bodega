# Pruebas de la v2.0

`v2_rpc.sh` es una prueba de regresión de las RPC y de las políticas RLS de la
v2.0. Recrea una base PostgreSQL local, aplica `setup_local.sql` (stubs de
`auth`, `storage` y roles de Supabase), ejecuta las migraciones 001–014 y corre
103 verificaciones.

## Requisitos

- Docker.
- Un contenedor PostgreSQL 15+ con `uuid-ossp` (por ejemplo `postgres:17-alpine`)
  accesible sin password para el usuario indicado.
- `psql` dentro del contenedor.

## Ejecución

```bash
CONTAINER=unitec-test-db PGUSER=unitec DB=bodega_v2_test \
  ./supabase/tests/v2_rpc.sh
```

El script **destruye y recrea** la base `DB`. No lo apuntes a Supabase ni a una
base con datos reales.

## Qué cubre

- Total, descuentos, delivery y número calculados en el servidor.
- Rechazo por stock insuficiente y rollback.
- Confirmación descuenta stock; cancelación lo devuelve.
- Flujo delivery y retiro (incluido `listo`).
- Transiciones inválidas, repartidor y usuario ajeno bloqueados.
- INSERT/UPDATE directos sobre `orders` y `order_events` denegados.
- Invitaciones: tienda y rol deben coincidir.
- Delivery sin zona cuando la tienda tiene zonas.
- Límite de 10 pedidos por teléfono cada 10 minutos.
- Despacho con repartidor, reasignación y reglas de asignación.
- Pool `en_camino`, reclamación y entrega por el repartidor asignado.
- Chat cliente/bodega, marcado de leído y rate limit de 20 mensajes/5 minutos.
- Fotos: registro validado, RLS por pedido y storage privado.
- Seguimiento público por token sin datos internos.
- RLS: dueño ajeno, empleado y visibilidad del repartidor.
- Reversos: stock devuelto, repartidor desasignado, motivo obligatorio,
  invalidaciones y bloqueo del repartidor.

`setup_local.sql` es solo para PostgreSQL puro: Supabase ya provee los esquemas
`auth` y `storage`, los roles `anon`/`authenticated` y las funciones
`auth.uid()`/`auth.jwt()`.
