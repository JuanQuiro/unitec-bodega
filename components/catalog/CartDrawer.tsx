'use client';

import { useState } from 'react';
import { Product, Zone, OrderItem, CreatedOrderResult } from '@/types/bodega';
import { formatPrice } from '@/utils/format';
import { Button } from '@/components/ui/Button/Button';
import { Input } from '@/components/ui/Input/Input';
import { X, Plus, Minus, ShoppingCart, CheckCircle2, Bike, Store } from 'lucide-react';
import { buildWhatsAppUrl, formatOrderForWhatsApp } from '@/utils/whatsapp';
import { cn } from '@/utils/cn';

interface CartDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  items: OrderItem[];
  products: Product[];
  zones: Zone[];
  storeName: string;
  storeWhatsapp: string;
  soloRetiro?: boolean;
  onUpdateQuantity: (productId: string, quantity: number) => void;
  onRemove: (productId: string) => void;
  onSubmitOrder: (orderData: {
    cliente_nombre: string;
    cliente_telefono: string;
    cliente_direccion: string;
    zone_id: string | null;
    tipo?: 'delivery' | 'retiro';
    notas: string;
    metodo_pago: string;
  }) => Promise<CreatedOrderResult>;
}

export function CartDrawer({
  isOpen,
  onClose,
  items,
  products,
  zones,
  storeName,
  storeWhatsapp,
  soloRetiro = false,
  onUpdateQuantity,
  onRemove,
  onSubmitOrder,
}: CartDrawerProps) {
  const [tipo, setTipo] = useState<'delivery' | 'retiro'>(
    soloRetiro ? 'retiro' : 'delivery',
  );
  const [clienteNombre, setClienteNombre] = useState('');
  const [clienteTelefono, setClienteTelefono] = useState('');
  const [clienteDireccion, setClienteDireccion] = useState('');
  const [zoneId, setZoneId] = useState<string>('');
  const [metodoPago, setMetodoPago] = useState<string>('efectivo');
  const [notas, setNotas] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [sent, setSent] = useState<{
    waUrl: string;
    total: number;
    count: number;
    numero: number | null;
    trackingUrl: string | null;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const close = () => {
    setSent(null);
    setError(null);
    onClose();
  };

  const isRetiro = soloRetiro || tipo === 'retiro';
  const selectedZone = isRetiro ? null : zones.find((z) => z.id === zoneId);
  const subtotal = items.reduce((sum, item) => sum + item.subtotal, 0);
  const deliveryCost = selectedZone?.costo ?? 0;
  const total = subtotal + deliveryCost;
  const meetsMinimum = isRetiro || !selectedZone || subtotal >= selectedZone.minimo;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (items.length === 0 || submitting) return;

    const cleanNombre = clienteNombre.trim();
    const cleanTelefono = clienteTelefono.replace(/[^\d]/g, '');
    const cleanDireccion = clienteDireccion.trim();

    if (cleanNombre.length < 2) {
      setError('Por favor completá tu nombre y apellido (al menos 2 caracteres).');
      return;
    }

    if (cleanTelefono.length < 10) {
      setError('Ingresá un teléfono válido de al menos 10 dígitos (ej: 04121234567).');
      return;
    }

    if (!isRetiro && cleanDireccion.length < 5) {
      setError('Por favor indicá una dirección detallada (calle, número de casa o punto de referencia).');
      return;
    }

    if (!isRetiro && selectedZone && !meetsMinimum) {
      setError(
        `El pedido mínimo para ${selectedZone.nombre} es ${formatPrice(selectedZone.minimo)}`
      );
      return;
    }

    setSubmitting(true);
    setError(null);

    // Abrimos la pestaña dentro del gesto del usuario para evitar bloqueador de popups
    const waWin = window.open('', '_blank');

    try {
      const direccionFinal = isRetiro ? 'Retiro en bodega' : clienteDireccion;
      const created = await onSubmitOrder({
        cliente_nombre: clienteNombre,
        cliente_telefono: clienteTelefono,
        cliente_direccion: direccionFinal,
        zone_id: isRetiro ? null : zoneId || null,
        tipo: isRetiro ? 'retiro' : 'delivery',
        notas,
        metodo_pago: metodoPago,
      });

      const trackingUrl =
        created.chat_token && typeof window !== 'undefined'
          ? `${window.location.origin}/pedido/${created.id}?token=${created.chat_token}`
          : null;

      const baseMessage = formatOrderForWhatsApp(
        {
          cliente_nombre: clienteNombre,
          cliente_telefono: clienteTelefono,
          cliente_direccion: direccionFinal,
          tipo: isRetiro ? 'retiro' : 'delivery',
          items: created.items,
          total: created.total,
          notas,
          metodo_pago: metodoPago,
          ref: created.numero
            ? `#${created.numero}`
            : created.id.slice(0, 8).toUpperCase(),
        },
        storeName,
        selectedZone ?? null
      );
      const message = trackingUrl
        ? `${baseMessage}\n\nSeguí tu pedido en vivo: ${trackingUrl}`
        : baseMessage;
      const waUrl = buildWhatsAppUrl(storeWhatsapp, message);

      setSent({
        waUrl,
        total: created.total,
        count: created.items.reduce((sum, item) => sum + item.cantidad, 0),
        numero: created.numero,
        trackingUrl,
      });

      try {
        if (waWin) waWin.location.href = waUrl;
      } catch {
        // En caso de fallo queda el botón de éxito
      }
    } catch (err) {
      if (waWin) waWin.close();
      setError(
        err instanceof Error && err.message
          ? err.message
          : 'No pudimos enviar tu pedido. Revisá tu conexión e intentá de nuevo.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const getProductStock = (productId: string) => {
    return products.find((p) => p.id === productId)?.stock ?? 0;
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className="absolute inset-0 bg-black/50"
        onClick={close}
      />

      <div className="relative flex h-full w-full max-w-md flex-col bg-white shadow-xl">
        <div className="flex items-center justify-between border-b p-4">
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <ShoppingCart className="h-5 w-5" />
            Tu pedido
          </h2>
          <button onClick={close} className="rounded-full p-1 hover:bg-gray-100" aria-label="Cerrar carrito">
            <X className="h-5 w-5" />
          </button>
        </div>

        {sent ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
            <div className="flex h-16 w-16 items-center justify-center rounded-full bg-green-100">
              <CheckCircle2 className="h-9 w-9 text-green-600" />
            </div>
            <h3 className="text-xl font-bold">
              ¡Pedido{sent.numero ? ` #${sent.numero}` : ''} enviado!
            </h3>
            <p className="text-sm text-gray-600">
              {sent.count} {sent.count === 1 ? 'producto' : 'productos'} ·{' '}
              {formatPrice(sent.total)}
            </p>
            <p className="text-xs text-gray-400">
              Total confirmado por la bodega
            </p>
            <p className="text-sm text-gray-500">
              Se abrió WhatsApp con el detalle de tu pedido para enviárselo a la
              bodega. Si no se abrió, tocá el botón.
            </p>

            {sent.trackingUrl && (
              <a
                href={sent.trackingUrl}
                className="mt-2 inline-flex h-12 w-full items-center justify-center gap-2 rounded-md bg-emerald-700 px-6 text-sm font-bold text-white hover:bg-emerald-800"
              >
                Seguir mi pedido en vivo
              </a>
            )}

            <a
              href={sent.waUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={
                sent.trackingUrl
                  ? 'inline-flex h-11 w-full items-center justify-center rounded-md border border-green-300 bg-green-50 px-6 text-sm font-semibold text-green-800 hover:bg-green-100'
                  : 'mt-2 inline-flex h-12 w-full items-center justify-center rounded-md bg-green-600 px-6 text-sm font-medium text-white hover:bg-green-700'
              }
            >
              Abrir WhatsApp
            </a>

            {sent.trackingUrl && (
              <p className="text-[11px] text-gray-400">
                Guardá el enlace de seguimiento: es privado y te permite ver el
                estado y chatear con la bodega.
              </p>
            )}

            <button
              onClick={close}
              className="text-sm text-gray-500 underline hover:text-gray-700"
            >
              Volver al catálogo
            </button>
          </div>
        ) : items.length === 0 ? (
          <div className="flex flex-1 items-center justify-center p-6 text-gray-500">
            Tu carrito está vacío
          </div>
        ) : (
          <>
            <div className="flex-1 overflow-y-auto p-4">
              {/* Modalidad: Delivery o Retiro */}
              <div className="mb-4">
                <label className="mb-1.5 block text-xs font-semibold text-gray-600 uppercase tracking-wide">
                  Modalidad de entrega
                </label>
                {soloRetiro ? (
                  <div className="flex items-center gap-2 rounded-lg border border-purple-200 bg-purple-50 px-3 py-2 text-xs font-semibold text-purple-800">
                    <Store className="h-4 w-4" />
                    Solo retiro en el local. No hay delivery.
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-2 rounded-lg bg-gray-100 p-1">
                    <button
                      type="button"
                      onClick={() => setTipo('delivery')}
                      className={cn(
                        'flex items-center justify-center gap-2 rounded-md py-2 text-xs font-semibold transition-all',
                        tipo === 'delivery'
                          ? 'bg-white text-gray-900 shadow-2xs'
                          : 'text-gray-600 hover:text-gray-900'
                      )}
                    >
                      <Bike className="h-4 w-4 text-green-700" />
                      Delivery
                    </button>
                    <button
                      type="button"
                      onClick={() => setTipo('retiro')}
                      className={cn(
                        'flex items-center justify-center gap-2 rounded-md py-2 text-xs font-semibold transition-all',
                        tipo === 'retiro'
                          ? 'bg-white text-gray-900 shadow-2xs'
                          : 'text-gray-600 hover:text-gray-900'
                      )}
                    >
                      <Store className="h-4 w-4 text-green-700" />
                      Retiro en bodega
                    </button>
                  </div>
                )}
              </div>

              {/* Lista de productos */}
              <div className="divide-y">
                {items.map((item, itemIdx) => {
                  const stock = item.product_id ? getProductStock(item.product_id) : 0;
                  return (
                    <div key={`${item.product_id ?? 'libre'}-${itemIdx}`} className="flex items-center justify-between py-3">
                      <div className="flex-1">
                        <p className="text-sm font-medium">{item.nombre}</p>
                        <p className="text-xs text-gray-500">
                          {formatPrice(item.precio)} / {products.find((p) => p.id === item.product_id)?.unidad}
                        </p>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => item.product_id && onUpdateQuantity(item.product_id, item.cantidad - 1)}
                          className="flex h-7 w-7 items-center justify-center rounded-full border hover:bg-gray-100"
                        >
                          <Minus className="h-3 w-3" />
                        </button>
                        <span className="w-8 text-center text-sm font-medium">
                          {item.cantidad}
                        </span>
                        <button
                          onClick={() => item.product_id && onUpdateQuantity(item.product_id, item.cantidad + 1)}
                          disabled={item.cantidad >= stock}
                          className="flex h-7 w-7 items-center justify-center rounded-full border hover:bg-gray-100 disabled:opacity-50"
                        >
                          <Plus className="h-3 w-3" />
                        </button>
                        <button
                          onClick={() => item.product_id && onRemove(item.product_id)}
                          className="ml-2 text-red-500 hover:text-red-700"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>

                      <p className="ml-3 w-20 text-right text-sm font-bold">
                        {formatPrice(item.subtotal)}
                      </p>
                    </div>
                  );
                })}
              </div>

              {/* Zonas de entrega (solo si es delivery) */}
              {!isRetiro && zones.length > 0 && (
                <div className="mt-6">
                  <label className="mb-2 block text-sm font-medium">
                    Zona de entrega
                  </label>
                  <select
                    value={zoneId}
                    onChange={(e) => setZoneId(e.target.value)}
                    className="w-full rounded-md border px-3 py-2 text-sm"
                  >
                    <option value="">Seleccionar zona</option>
                    {zones.map((zone) => (
                      <option key={zone.id} value={zone.id}>
                        {zone.nombre} - {formatPrice(zone.costo)} (mínimo: {formatPrice(zone.minimo)})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Formulario de cliente */}
              <form id="checkout-form" onSubmit={handleSubmit} className="mt-6 space-y-3">
                <div>
                  <label className="mb-1 block text-sm font-medium">Nombre</label>
                  <Input
                    value={clienteNombre}
                    onChange={(e) => setClienteNombre(e.target.value)}
                    required
                    placeholder="Tu nombre completo"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-sm font-medium">Teléfono</label>
                  <Input
                    value={clienteTelefono}
                    onChange={(e) => setClienteTelefono(e.target.value)}
                    required
                    placeholder="0412-1234567"
                  />
                </div>
                {!isRetiro && (
                  <div>
                    <label className="mb-1 block text-sm font-medium">Dirección de entrega</label>
                    <Input
                      value={clienteDireccion}
                      onChange={(e) => setClienteDireccion(e.target.value)}
                      required={!isRetiro}
                      placeholder="Calle, número de casa, punto de referencia"
                    />
                  </div>
                )}
                <div>
                  <label className="mb-1 block text-sm font-medium">Método de pago</label>
                  <select
                    value={metodoPago}
                    onChange={(e) => setMetodoPago(e.target.value)}
                    className="w-full rounded-md border px-3 py-2 text-sm"
                  >
                    <option value="efectivo">Efectivo ($ / Bs.)</option>
                    <option value="pago_movil">Pago móvil</option>
                    <option value="transferencia">Transferencia</option>
                    <option value="tarjeta">Punto / Tarjeta</option>
                    <option value="zelle">Zelle</option>
                    <option value="usdt">USDT</option>
                    <option value="binance">Binance Pay</option>
                    <option value="paypal">PayPal</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-sm font-medium">Notas (opcional)</label>
                  <textarea
                    value={notas}
                    onChange={(e) => setNotas(e.target.value)}
                    rows={2}
                    className="w-full rounded-md border px-3 py-2 text-sm"
                    placeholder="Indicaciones adicionales..."
                  />
                </div>
              </form>
            </div>

            <div className="border-t p-4">
              <div className="mb-2 space-y-1 text-sm">
                <div className="flex justify-between">
                  <span>Subtotal</span>
                  <span>{formatPrice(subtotal)}</span>
                </div>
                {!isRetiro && selectedZone && (
                  <div className="flex justify-between">
                    <span>Delivery ({selectedZone.nombre})</span>
                    <span>{formatPrice(deliveryCost)}</span>
                  </div>
                )}
                <div className="flex justify-between border-t pt-2 text-base font-bold">
                  <span>Total estimado</span>
                  <span>{formatPrice(total)}</span>
                </div>
                <p className="text-[11px] text-gray-500">
                  El total final lo confirma el servidor al enviar el pedido.
                </p>
              </div>

              {!isRetiro && selectedZone && !meetsMinimum && (
                <p className="mb-2 text-xs text-red-600">
                  El pedido mínimo para {selectedZone.nombre} es {formatPrice(selectedZone.minimo)}
                </p>
              )}

              {error && <p className="mb-2 text-xs text-red-600">{error}</p>}

              <Button
                type="submit"
                form="checkout-form"
                disabled={
                  submitting ||
                  (!isRetiro && !meetsMinimum) ||
                  !clienteNombre ||
                  !clienteTelefono ||
                  (!isRetiro && !clienteDireccion)
                }
                className="w-full bg-green-600 hover:bg-green-700 text-white font-bold"
                size="lg"
              >
                {submitting ? 'Enviando...' : `Pedir por WhatsApp`}
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
