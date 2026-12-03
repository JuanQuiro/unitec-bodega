# Guía de Demostración — Mi Bodega v2.0

Esta guía describe el recorrido paso a paso para **presentar y enseñar** todas las capacidades de la plataforma (Catálogo WhatsApp, Seguimiento de pedidos, Roles de equipo, Repartidores y Back-office contable).

---

## 1. Credenciales de Demostración

Todas las cuentas usan la misma contraseña para facilitar la presentación:
* **Contraseña común:** `demo123456`

| Rol | Correo | Acceso / Propósito |
|---|---|---|
| **Dueño (Bodeguero)** | `demo@mibodega.app` | Acceso total al panel, finanzas, productos y equipo. |
| **Empleado** | `empleado@mibodega.app` | Gestión de pedidos y productos en solo lectura. Sin acceso a contabilidad. |
| **Repartidor** | `repartidor@mibodega.app` | Vista móvil simplificada: entregas en camino, fotos y confirmar entrega. |

> **Nota:** En producción las tres cuentas ya están creadas y confirmadas. Para un entorno local nuevo, regístralas en `/login` con esos correos y `demo123456`; el script `seed-demo.sql` crea las invitaciones y las membresías del equipo.

---

## 2. Preparación Rápida

### 2.1 Producción (para la profesora)

- **Aplicación:** <https://unitec-bodega.vercel.app>
- **Documentación completa:** <https://unitec-bodega.vercel.app/docs>
- **Catálogo:** <https://unitec-bodega.vercel.app/s/bodega-demo>
- **Panel:** <https://unitec-bodega.vercel.app/login>
- **Seguimiento del pedido #4 (en camino):** <https://unitec-bodega.vercel.app/pedido/7bcaf0ea-e634-4350-9865-b887e822a583?token=44444444-4444-4444-4444-444444444444>
- **Seguimiento del pedido #7 (pendiente, con chat):** <https://unitec-bodega.vercel.app/pedido/9c3a72ba-e9d5-4f91-b0d0-babbeddd03e7?token=ad554797-a224-4c8f-8bfc-f5ca23911a19>
- **Pedido #6:** entrega en el pool, sin repartidor asignado, para probar **Tomar entrega** con la cuenta de repartidor.
- **Pedido #7:** pedido pendiente creado desde el checkout, con un mensaje del cliente en el chat.

### 2.2 Local

1. En la consola del proyecto:
   ```bash
   npm run dev
   ```
2. Abre el navegador en `http://localhost:3000`.
3. (Opcional) Si quieres resetear los datos de prueba, ejecuta en el Editor SQL de tu Supabase el script [`supabase/seed-demo.sql`](./supabase/seed-demo.sql).

---

## 3. Guión de Presentación Paso a Paso

### Acto 0: Venta en el mostrador (stand de comida)
1. **Entrar a Venta rápida:** [`/panel/venta`](https://unitec-bodega.vercel.app/panel/venta). También está en el menú lateral y en el botón flotante **Vender**.
2. **Cobrar en el momento:** toca los productos del menú, ajusta cantidades y elige **Efectivo**, **Pago móvil**, **Zelle**, etc. El total se calcula en el servidor y el stock se descuenta al registrar.
3. **Vender algo que no está cargado:** usa **Venta libre**, escribe el concepto y el precio. Ideal para combos o platos del día.
4. **Fiar con plazo e inicial:** elige **Fiado**, carga nombre y teléfono, elegí el plazo (7/15/30 días o fecha), y si el cliente adelanta algo, cargá el **inicial** en Bs. o USD. La venta aparece en **Fiados** con vencimiento, saldo y abonos.
5. **Cerrar la venta:** al confirmar se abre el comprobante con número de venta, botón **Imprimir** y **WhatsApp** (si cargaste teléfono). La venta queda en el historial y en **Excel de hoy**.
6. **Modo stand sin delivery:** en [`/panel/tienda`](https://unitec-bodega.vercel.app/panel/tienda), activá **Solo mostrador / retiro (sin delivery)**. El catálogo deja de ofrecer envío y el servidor rechaza pedidos de delivery.

---

### Acto 1: La Experiencia del Cliente (Catálogo y Pedido)
1. **Abrir el Catálogo Público:** Entra a [`/s/bodega-demo`](http://localhost:3000/s/bodega-demo).
2. **Puntos clave a mostrar:**
   * Diseño mobile-first con soporte PWA ("Instalar app").
   * Buscador en tiempo real y filtro por categorías (víveres, lácteos, embutidos, etc.).
   * Precios duales automáticos (Bs. y USD referencial a tasa BCV oficial).
   * Control de stock visual: busca "Jamón Endiablado" y muestra la etiqueta **Agotado** (no permite agregarlo).
3. **Flujo de Carrito y Checkout:**
   * Agrega Harina PAN y Refresco al carrito.
   * Abre el carrito. Selecciona modalidad **Delivery** (elige zona "Centro") o **Retiro en bodega**.
   * Explica que el total en pantalla es un **estimado** y que PostgreSQL valida en el servidor precios, descuentos, costos de envío y stock mínimo en una sola transacción (`crear_pedido`).
   * Haz clic en **Pedir por WhatsApp**:
     * Se abre WhatsApp con el mensaje estructurado para la bodega.
     * La pantalla de confirmación muestra el número humano de pedido (`#1`, `#2`...) y el **enlace de seguimiento en vivo**.

---

### Acto 2: Seguimiento en Vivo del Pedido (`/pedido/[id]?token=...`)
1. **Abrir el Seguimiento:** Haz clic en el enlace de seguimiento generado o visita el pedido demo #4.
2. **Puntos clave a mostrar:**
   * **Timeline de Estados:** Barra de progreso dinámica (Recibido → Confirmado → Preparando → En camino → Entregado).
   * **Seguridad sin login:** El cliente no necesita crearse cuenta ni recordar contraseñas; accede mediante su `token` seguro único.
   * **Chat bidireccional:** Escribe un mensaje desde el seguimiento (ej: *"¿Tienen punto de referencia?"*).
   * **Cancelación amigable:** Si el pedido está en estado `pendiente`, el cliente puede cancelarlo con un clic devolviendo el stock reservado.

---

### Acto 3: El Panel del Bodeguero (`demo@mibodega.app`)
1. **Iniciar Sesión:** Entra a [`/login`](https://unitec-bodega.vercel.app/login) con `demo@mibodega.app` / `demo123456`.
2. **Gestión de Pedidos ([`/panel`](https://unitec-bodega.vercel.app/panel)):**
   * Vista de pedidos ordenados por urgencia y alertas visuales de pedidos demorados (>25 min).
   * Indicador con globo rojo de **mensajes no leídos** en el chat.
3. **Detalle del Pedido:** Abre el pedido #4:
   * **Chat interno:** Lee el mensaje enviado por el cliente y responde desde el panel.
   * **Evidencias fotográficas:** Muestra la sección de fotos del pedido (preparación, comprobantes de pago o fotos de empaque) almacenadas en Supabase Storage privado.
   * **Despacho y Repartidores:** Haz clic en el botón de estado para despachar y selecciona al repartidor asignado de la lista del equipo.
   * **Notificaciones por WhatsApp:** Muestra cómo el botón de WhatsApp pre-redacta un mensaje personalizado con el estado actual y datos del chofer.
4. **Pedidos extra para la demo:** el **#6** está en camino sin repartidor (pool) y el **#7** es un pedido pendiente creado desde el checkout con un mensaje del cliente en el chat.
5. **Cambios de estado importantes:** al pulsar **Aceptar y Confirmar**, **Empezar a Preparar** o **Confirmar Entrega**, se abre un modal con el estado actual → nuevo, el impacto en stock y una nota opcional. Al confirmar, el éxito permite **Notificar al cliente por WhatsApp**.
6. **Revertir un estado:** en el detalle o en la lista, pulsa **Revertir estado**. Elige el estado anterior, escribe el motivo (obligatorio) y confirma. El modal muestra si se devuelve stock o si el repartidor queda desasignado; el evento queda en el historial.
7. **Reactivar un pedido cancelado:** en un pedido cancelado aparece **Reactivar pedido**; vuelve a `pendiente` y se limpia el motivo de cancelación.

---

### Acto 4: La Vista del Repartidor (`repartidor@mibodega.app`)
1. **Iniciar Sesión:** Entra en una ventana de incógnito o simulador móvil a [`/login`](https://unitec-bodega.vercel.app/login) con `repartidor@mibodega.app` / `demo123456`.
2. **Puntos clave a mostrar:**
   * La interfaz cambia automáticamente: el repartidor **no ve productos, no ve finanzas ni clientes ajenos**.
   * Solo ve las **Entregas en camino** asignadas a él o en el pool disponible: el **#4** aparece asignado y el **#6** como **Disponible** con el botón **Tomar entrega**.
   * Acceso rápido a llamada telefónica o chat de WhatsApp directo con el cliente.
   * **Foto de entrega:** Botón para tomar foto con la cámara como comprobante de entrega en puerta.
   * Botón **Confirmar entrega**: abre un modal de confirmación; al aceptar, el pedido pasa a entregado y se actualiza el seguimiento del cliente. La bodega puede revertirlo con motivo si fue un error.

---

### Acto 5: Back-office y Finanzas de la Bodega
*(Volviendo a la sesión del dueño)*
1. **Inventario ([`/panel/productos`](http://localhost:3000/panel/productos)):**
   * Edición rápida de stock y precios.
   * Exportación e importación masiva de catálogo mediante Excel (`.xlsx`).
2. **Tasa de Cambio ([`/panel/tienda`](http://localhost:3000/panel/tienda)):**
   * Botón de actualización de tasa BCV en 1 clic que consulta la API de DolarAPI en tiempo real.
3. **Contabilidad y Cierre ([`/panel/cierre`](http://localhost:3000/panel/cierre) y [`/panel/fiados`](http://localhost:3000/panel/fiados)):**
   * Control de cuentas por cobrar ("Fiados") con abonos parciales en divisas o bolívares.
   * Cuadre de caja diario con discriminación por método de pago (Efectivo $, Efectivo Bs, Pago Móvil, Zelle, Binance).
