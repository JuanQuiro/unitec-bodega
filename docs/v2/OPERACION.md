# Operación v2.0 — runbook

Guía corta para operar y desplegar el corte v2.0. El changelog técnico está en
`docs/v2/IMPLEMENTACION.md`.

## Roles y permisos

| Acción | Dueño | Empleado | Repartidor |
| --- | --- | --- | --- |
| Crear pedido (catálogo) | anon vía token | anon vía token | anon vía token |
| Ver pedidos de la tienda | sí | sí | solo asignados o pool |
| Confirmar / preparar / listo | sí | sí | no |
| Despachar y asignar repartidor | sí | sí | no |
| Reasignar repartidor | sí | sí | no |
| Reclamar entrega del pool | no aplica | no aplica | sí |
| Confirmar entrega | sí | sí | solo si está asignado |
| Cancelar | sí | sí | no |
| Responder chat | sí | sí | no (solo lectura) |
| Marcar chat leído | sí | sí | no |
| Subir fotos | sí | sí | solo de su pedido |
| Borrar fotos | sí | sí | no |
| Invitar equipo | sí | no | no |

La fuente de verdad es la base: `puede_ver_pedido`, `cambiar_estado_pedido`,
`despachar_pedido`, `asignar_repartidor`, `reclamar_entrega` y las políticas
RLS de `013_v2_operacion.sql`. La UI solo refleja esas reglas.

## Flujo diario

### 1. Despachar un pedido

1. El pedido debe estar en `preparando`.
2. En el panel, abrir **Despachar**.
3. Elegir un repartidor del equipo (recomendado) o escribir nombre/teléfono
   manualmente.
4. Confirmar: el pedido pasa a `en_camino` y el repartidor lo ve en su panel.

Si el pedido ya está `en_camino`, el mismo modal permite reasignarlo sin tocar
el estado.

### 2. Reclamar una entrega del pool

Si la bodega despachó sin asignar repartidor, cualquier repartidor de la tienda
ve la entrega como **Disponible** y puede pulsar **Tomar entrega**. Una vez
reclamada, deja de ser visible para los demás.

### 3. Entregar

El repartidor asignado pulsa **Marcar entregado**. Puede adjuntar una foto de
entrega antes o después; la foto queda registrada en `order_photos` y visible
para dueño/empleado y para el repartidor asignado.

### 4. Chat con el cliente

- El cliente escribe desde `/pedido/[id]?token=...`.
- El panel responde desde el detalle del pedido.
- El badge de no leídos aparece en la lista de pedidos y en la navegación.
- Al abrir el detalle, el chat se marca como leído.
- Límite: 20 mensajes del cliente por pedido cada 5 minutos.

### 5. Evidencia fotográfica

- Bucket privado `pedidos`; ruta
  `stores/<store_id>/fotos/<order_id>/<archivo>`.
- Tipos: `preparacion`, `entrega`, `comprobante`, `otro`.
- Tamaño máximo recomendado: 8 MB por imagen.
- El cliente no ve estas fotos en el seguimiento público.

### 6. Enlace de seguimiento

El checkout genera `https://<dominio>/pedido/<order_id>?token=<chat_token>` y lo
incluye en el mensaje de WhatsApp. El token es privado:

- Sin token o con token incorrecto: 404.
- No expone `chat_token`, `store_id`, teléfono del repartidor ni datos internos.
- La página no se indexa (`robots: noindex`).

## Límites y decisiones

- Chat del cliente: 20 mensajes por pedido cada 5 minutos.
- Pedidos por teléfono: 10 cada 10 minutos (migración 011).
- Fotos: 8 MB por archivo en la UI.
- Un pedido `entregado` o `cancelado` no admite reasignación.
- El repartidor no puede reasignarse ni cambiar datos del pedido.
- El chat se cierra cuando el pedido está cancelado.

## Despliegue

Orden obligatorio:

1. `011_v2_rpc.sql`.
2. UI que usa `crear_pedido` / `cambiar_estado_pedido`.
3. Verificar checkout y panel.
4. `012_v2_rls.sql`.
5. `013_v2_operacion.sql`.
6. UI de fase 2 (seguimiento, chat, fotos, repartidor).

Comandos de verificación local:

```bash
npx tsc --noEmit
npm run lint
npm run build
./supabase/tests/v2_rpc.sh
```

La suite SQL recrea la base de prueba y aplica 001–013. Resultado esperado:
`84 passed, 0 failed`.

### Producción actual

- **App:** <https://unitec-bodega.vercel.app> — Vercel, rama `main`.
- **Backend:** Supabase autoalojado en el VPS; base `postgres` dentro del
  contenedor `apexo-sb-db` y API en `apexo-sb-rest`/`apexo-sb-kong`.
- **Migraciones aplicadas:** `007` a `013` (el remoto estaba en `006`).
- **Respaldo previo:** `/root/backups/unitec-bodega-pre-v2-20261127-223358.dump`.
- **Recarga de esquema:** después de crear RPC nuevas,
  `notify pgrst, 'reload schema';` en la base.
- **Cuentas demo:** `demo@mibodega.app`, `empleado@mibodega.app` y
  `repartidor@mibodega.app`, contraseña `demo123456`.

Restauración del respaldo (probar primero en una base aparte):

```bash
docker exec -i apexo-sb-db pg_restore -U postgres -d postgres \
  --clean --if-exists < /root/backups/unitec-bodega-pre-v2-20261127-223358.dump
```

## Diagnóstico rápido

| Síntoma | Causa probable | Acción |
| --- | --- | --- |
| `No autorizado para despachar pedidos` | rol distinto de owner/empleado | revisar `bodega_members.role` |
| `Solo se despacha un pedido en preparación` | estado incorrecto | confirmar y preparar primero |
| `Esta entrega no está asignada a tu usuario` | el repartidor no es el asignado | reasignar desde el panel |
| `La entrega ya fue asignada` | otro repartidor la reclamó | refrescar el panel |
| `Demasiados mensajes seguidos` | rate limit del chat | esperar 5 minutos |
| `El pedido está cancelado` | chat cerrado | no se puede reactivar |
| `Ruta de foto inválida` | path fuera del pedido | subir desde la UI |
| `El repartidor no pertenece a esta tienda` | usuario sin membresía | invitarlo desde Equipo |
| El badge de no leídos no baja | no se abrió el detalle | abrir el pedido o marcar leído |

## Reversión

- `013` agrega columnas, funciones y políticas; no borra datos. Para revertir la
  UI, desplegar la versión anterior. Las RPC nuevas pueden quedar sin uso.
- `012` revoca escrituras directas. No revertir `012` sin revertir antes la UI a
  la versión que escribe directo.
- Antes de cualquier migración en producción: respaldo verificado y ventana de
  mantenimiento.
