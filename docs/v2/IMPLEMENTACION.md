# Implementación v2.0 — changelog técnico

Este documento registra la integración de la v2.0 en el repositorio. El informe
académico (`Informe_Avances_Mi_Bodega_v2.0.docx`) describe el corte anterior;
este archivo describe lo que quedó implementado y cómo desplegarlo.

## Qué se implementó

### Base de datos

- `supabase/migrations/011_v2_rpc.sql`
  - `crear_pedido(...)`: calcula precio, descuento, delivery, mínimo y total en
    PostgreSQL. El navegador solo envía `product_id` y `cantidad`.
  - `cambiar_estado_pedido(...)`: valida rol y transición, mueve stock e inserta
    el evento en una sola transacción.
  - Índice `idx_orders_phone_store` para el límite por teléfono.
  - Política de invitaciones corregida: la tienda y el rol deben coincidir con
    la invitación.
- `supabase/migrations/012_v2_rls.sql`
  - Revoca INSERT/UPDATE/DELETE directos sobre `orders` y `order_events`.
  - Deja solo SELECT por membresía; la escritura pasa por las RPC.
  - Elimina las políticas públicas y de escritura amplia de la v1.0.
- `supabase/migrations/013_v2_operacion.sql`
  - `orders.repartidor_user_id`: asignación por usuario, no solo por nombre.
  - `bodega_members.telefono` y `bodega_invites.telefono`.
  - `puede_ver_pedido(order_id)`: única fuente de visibilidad por pedido
    (dueño, empleado, repartidor asignado o pool `en_camino`).
  - `equipo_repartidores(store_id)`: lista el equipo para asignar entregas.
  - `asignar_repartidor(...)`: asigna o reasigna sin cambiar el estado.
  - `despachar_pedido(...)`: asigna y pasa a `en_camino` en una transacción.
  - `reclamar_entrega(...)`: cualquier repartidor de la tienda toma una entrega
    `en_camino` sin asignar.
  - `cambiar_estado_pedido(...)` v2: el repartidor asignado solo puede confirmar
    `en_camino → entregado`; dueño/empleado conservan el flujo completo.
  - RLS fina de pedidos, eventos, mensajes, fotos y bucket `pedidos`.
  - `chat_marcar_leido(...)`: solo owner/empleado; se revoca UPDATE directo.
  - `pedido_chat_enviar(...)`: valida token, largo y ruta de foto; limita a 20
    mensajes del cliente por pedido cada 5 minutos.
  - `registrar_foto_pedido(...)`: valida tipo y ruta antes de registrar.
  - `pedido_seguimiento(order_id, token)`: devuelve pedido, tienda, timeline y
    chat en un solo `jsonb`, sin `chat_token`, `store_id` ni teléfonos internos.
- `supabase/migrations/014_reversos_estado.sql`
  - `revertir_estado_pedido(order_id, estado_anterior, motivo)`: solo dueño o
    empleado; motivo obligatorio.
  - Valida la matriz de reversos por estado y modalidad (delivery/retiro).
  - Devuelve stock al salir de un estado comprometido, lo descuenta si se
    reactiva directamente a uno comprometido y desasigna al repartidor cuando
    el pedido vuelve antes de `en_camino`.
  - Registra un evento `estado` con `desde`, `hasta`, `motivo` y
    `detalle.reverso = true`.

- `supabase/migrations/015_venta_mostrador.sql`
  - `stores.solo_retiro`: modo stand; el trigger `orders_validar_solo_retiro`
    rechaza pedidos con delivery y el catálogo oculta esa opción.
  - `orders.origen = 'mostrador'` para separar ventas de catálogo, panel y POS.
  - `crear_venta_mostrador(...)`: RPC atómica para vender en el mostrador.
    Calcula precios con la tasa y el descuento del producto, descuenta stock
    (opcional), deja el pedido `entregado` y registra el evento con el actor.
    Acepta líneas libres (`nombre` + `precio`) para combos o platos no cargados.
  - La venta fiada queda en `orders.metodo_pago = 'fiado'` y se cobra desde
    Fiados; la venta de contado se reconoce como caja en Contable/Cierre.
- `app/panel/venta/page.tsx` + `VentaClient.tsx`: POS mobile-first con búsqueda,
  carrito, venta libre, fiado, control de stock, comprobante imprimible y
  resumen de ventas del día.
- `utils/accounting.ts`: arqueo y KPIs separan ventas de contado, fiados y
  abonos; los pedidos fiados ya no se cuentan como efectivo hasta cobrarse.
- `utils/format.ts`: fechas de caja en `America/Caracas` (`todayInStoreTZ`,
  `storeDayStart`, `storeDayEnd`) para que el cierre diario no se corte a las
  8:00 p.m.

- `supabase/migrations/016_fiado_plazos_inicial.sql`
  - `orders.fiado_vencimiento`, `orders.fiado_plazo_dias` y
    `orders.fiado_inicial`; `stores.fiado_plazo_dias` como plazo sugerido.
  - `crear_venta_mostrador(...)` v2: acepta plazo, fecha de vencimiento,
    inicial en Bs. o USD y método del inicial. El inicial se guarda como pago
    real en `bodega_payments`; el saldo queda en el pedido fiado.
  - Se conserva la firma anterior de 7 argumentos como wrapper compatible.
  - `utils/accounting.ts` normaliza todo a Bs. (`vesEq`): KPIs, arqueo y saldo
    de fiado ya no mezclan bolívares con dólares.
  - `Fiados` muestra vencimiento, días restantes/vencidos, inicial, saldo y
    abonos por moneda.

### Checkout y seguimiento público

- `components/catalog/CatalogClient.tsx` llama a `crear_pedido` y usa el total,
  el número y los items devueltos por el servidor.
- `components/catalog/CartDrawer.tsx` muestra el total confirmado, el número de
  pedido y un botón **Seguir mi pedido en vivo**. El mensaje de WhatsApp incluye
  la URL `/pedido/[id]?token=...`.
- `app/pedido/[id]/page.tsx` y `SeguimientoClient.tsx`: página pública con
  stepper, timeline, resumen, cancelación mientras está pendiente, botón de
  WhatsApp y chat con polling cada 15 segundos.
- La página no es indexable y el token es privado; un token incorrecto devuelve
  404.

### Panel

- `app/panel/OrdersClient.tsx` y
  `app/panel/pedidos/[id]/PedidoDetailClient.tsx` llaman a las RPC; ya no
  actualizan `orders`, ni mueven stock, ni insertan eventos desde el navegador.
- Modal de despacho con selector de repartidor del equipo. Si el pedido ya está
  `en_camino`, el mismo modal reasigna sin cambiar el estado.
- `components/panel/StatusChangeModal.tsx`: modal de confirmación para cada
  cambio de estado. Muestra el impacto en stock, permite una nota para el
  historial y, al terminar, ofrece notificar al cliente por WhatsApp.
- Botón **Revertir estado** (o **Reactivar pedido** si está cancelado) en la
  lista y en el detalle. El modal de reverso exige motivo, muestra los estados
  permitidos y el impacto en stock/repartidor.
- `utils/orderStatus.ts`: matriz compartida de estados comprometidos, reversos
  permitidos y textos de impacto. El servidor valida la misma matriz.
- `app/panel/RepartidorView.tsx`: el repartidor confirma la entrega en un modal
  antes de que el pedido pase a `entregado`.
- Badge de mensajes sin leer por pedido y contador global en sidebar/nav móvil.
- `app/panel/RepartidorView.tsx`: el repartidor ve el pool y sus entregas,
  puede **Tomar entrega**, **Marcar entregado** y adjuntar foto de entrega.
- `components/panel/OrderChat.tsx`: chat del panel con polling y marcado de
  leído; solo owner/empleado pueden responder.
- `components/panel/OrderPhotos.tsx`: evidencia de preparación, entrega,
  comprobante u otro; bucket privado con signed URLs.
- `app/panel/equipo/EquipoClient.tsx`: invitaciones con teléfono y visualización
  de rol/teléfono del equipo.
- Se eliminó `utils/stock.ts` (`applyStockMovement`).

### Autenticación y roles

- `middleware.ts` llama a `updateSession`, renueva la sesión, protege `/panel` y
  las APIs privadas (`/api/export`, `/api/import`, `/api/tasa`).
- `app/auth/callback/route.ts` redirige a `/panel` o al `next` solicitado; el
  login respeta `next`.
- `MemberRole` incluye `repartidor`.
- El empleado ve Productos en modo solo lectura.
- El repartidor solo ve sus entregas asignadas y el pool `en_camino`; no puede
  crear, despachar, cancelar ni reasignar pedidos. La RPC y la RLS lo bloquean.
- El dueño puede invitar empleados o repartidores con teléfono desde Equipo.

### Pruebas

- `supabase/tests/v2_rpc.sh` ejecuta 103 verificaciones sobre PostgreSQL local:
  total autoritativo, stock, transiciones, roles, DML directo, invitaciones,
  zona obligatoria, anti-abuso, despacho con y sin usuario, reasignación,
  pool, entrega por repartidor, chat, rate limit, fotos, storage, seguimiento
  público, RLS y reversos (stock, repartidor, motivo e invalidaciones).
- `supabase/tests/README.md` explica cómo correrlas.

## Orden de despliegue

1. Aplicar `011_v2_rpc.sql` en staging.
2. Desplegar el código de la UI que llama a las RPC.
3. Verificar checkout, panel, roles y que no queden INSERT/UPDATE directos.
4. Aplicar `012_v2_rls.sql`.
5. Aplicar `013_v2_operacion.sql`.
6. Desplegar la UI de fase 2 (seguimiento público, chat, fotos y repartidor).
7. Repetir la matriz de `supabase/tests/v2_rpc.sh` contra staging con usuarios
   reales y JWT de Supabase.
8. Producción: respaldo, ventana de reversión y monitoreo de errores.

> Si se aplica `012` antes de desplegar la UI, el checkout y el panel dejan de
> guardar. La división 011/012 existe para evitar ese corte. `013` es compatible
> con la UI anterior, pero el seguimiento público, el chat y las fotos requieren
> la UI de fase 2.

## Variables de entorno

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`

`service_role` no se usa en el cliente. Las claves privadas deben vivir solo en
el servidor.

## Verificación ejecutada

```bash
npx tsc --noEmit
npm run lint
npm run build
./supabase/tests/v2_rpc.sh
```

Resultados de este corte:

- TypeScript: sin errores.
- ESLint: sin warnings ni errores.
- Build de Next.js: correcto (incluye `/pedido/[id]` y `/docs`).
- Pruebas SQL: 103/103.

## Estado del despliegue (27/11/2026)

- **Producción:** <https://unitec-bodega.vercel.app> (Vercel, rama `main`).
- **Backend:** Supabase autoalojado en el VPS. El remoto estaba en la migración
  `006`; se aplicaron `007`, `008`, `009`, `010`, `011`, `012`, `013` y `014` en
  ese orden. PostgREST recargó el esquema después de las RPC nuevas.
- **Respaldo previo:** `/root/backups/unitec-bodega-pre-v2-20261127-223358.dump`
  (2.6 MB, verificado con `pg_restore -l`).
- **Documentación pública:** <https://unitec-bodega.vercel.app/docs>.
- **Cuentas demo:** `demo@mibodega.app` (dueño), `empleado@mibodega.app` y
  `repartidor@mibodega.app`, todas con `demo123456` y email confirmado.
- **Datos de demo:** los 6 pedidos del seed más el pedido `#7` creado desde el
  checkout. El `#4` está asignado a Luis Repartidor, el `#6` está en el pool y
  el `#7` quedó pendiente con un mensaje del cliente en el chat. El `#4` tiene
  una foto de entrega de ejemplo en el bucket privado.
- **Verificación E2E manual:** seguimiento público con token (y 404 con token
  inválido), checkout → WhatsApp con enlace de seguimiento, chat cliente →
  badge de no leídos → marcado como leído, foto de entrega en Storage privado,
  vistas de dueño, empleado y repartidor, modal de confirmación en cada cambio
  y reversos con motivo.
- **Corrección de trial:** un trial activo ahora muestra los días restantes
  reales y no aparece como vencido.
- **Corrección de hidratación:** las fechas y horas se formatean con
  `timeZone: 'America/Caracas'` (`utils/format.ts`). Vercel renderiza en UTC y
  el navegador del cliente en su zona local; sin esto, el HTML del servidor no
  coincidía con el cliente y React podía fallar la hidratación del panel
  (botones sin eventos). Aplica a `formatDate`, `formatDateShort`, al chat y al
  seguimiento.

## Lo que queda para una siguiente fase

- Push web con VAPID y notificaciones al cliente/repartidor.
- Billing self-serve y planes.
- Envío de la URL de seguimiento por correo o SMS (hoy se comparte por
  WhatsApp).
- Métricas de operación (tiempo de despacho, entregas por repartidor).
- Automatizar las pruebas E2E de navegador que se validaron manualmente en este
  despliegue.
