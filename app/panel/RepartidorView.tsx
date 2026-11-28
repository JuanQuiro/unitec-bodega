'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Order, Zone } from '@/types/bodega';
import { formatDate, formatPrice } from '@/utils/format';
import { normalizeVePhone } from '@/utils/whatsapp';
import { createClient } from '@/utils/supabase/client';
import {
  Bike,
  CheckCircle2,
  MapPin,
  MessageCircle,
  Phone,
  Store,
} from 'lucide-react';
import DeliveryPhotoButton from './DeliveryPhotoButton';

interface RepartidorViewProps {
  orders: Order[];
  zones: Zone[];
  storeName: string;
  userId: string;
}

export default function RepartidorView({
  orders,
  zones,
  storeName,
  userId,
}: RepartidorViewProps) {
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const deliveries = orders
    .filter(
      (order) =>
        order.tipo !== 'retiro' &&
        order.estado === 'en_camino' &&
        (!order.repartidor_user_id || order.repartidor_user_id === userId)
    )
    .sort((a, b) => {
      const aMine = a.repartidor_user_id === userId ? 0 : 1;
      const bMine = b.repartidor_user_id === userId ? 0 : 1;
      if (aMine !== bMine) return aMine - bMine;
      return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
    });

  const zoneName = (zoneId: string | null) =>
    zoneId ? zones.find((zone) => zone.id === zoneId)?.nombre ?? null : null;

  const claim = async (orderId: string) => {
    setBusyId(orderId);
    setError(null);
    const supabase = createClient();
    const { error: rpcError } = await supabase.rpc('reclamar_entrega', {
      p_order_id: orderId,
    });

    if (rpcError) {
      setError(rpcError.message);
      setBusyId(null);
      return;
    }

    setBusyId(null);
    router.refresh();
  };

  const deliver = async (orderId: string) => {
    setBusyId(orderId);
    setError(null);
    const supabase = createClient();
    const { error: rpcError } = await supabase.rpc('cambiar_estado_pedido', {
      p_order_id: orderId,
      p_next: 'entregado',
      p_motivo: null,
      p_repartidor_nombre: null,
      p_repartidor_telefono: null,
    });

    if (rpcError) {
      setError(rpcError.message);
      setBusyId(null);
      return;
    }

    setBusyId(null);
    router.refresh();
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h2 className="text-2xl font-bold tracking-tight text-gray-900">
          Entregas en camino
        </h2>
        <p className="text-sm text-gray-600">
          {storeName} · tomá una entrega disponible o confirmá las que tenés
          asignadas.
        </p>
      </div>

      {error && (
        <div className="flex items-start justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            className="text-xs font-semibold underline"
          >
            Cerrar
          </button>
        </div>
      )}

      {deliveries.length === 0 ? (
        <div className="rounded-xl border border-dashed border-gray-300 bg-white py-14 text-center">
          <Bike className="mx-auto h-12 w-12 text-gray-400" />
          <h3 className="mt-2 text-sm font-semibold text-gray-900">
            No hay entregas en camino
          </h3>
          <p className="mt-1 text-sm text-gray-600">
            Cuando la bodega despache un pedido, aparecerá acá con la dirección y
            el contacto del cliente.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {deliveries.map((order) => {
            const zone = zoneName(order.zone_id);
            const mine = order.repartidor_user_id === userId;
            const busy = busyId === order.id;

            return (
              <article
                key={order.id}
                className={`rounded-xl border bg-white p-5 shadow-xs ${
                  mine ? 'border-emerald-300' : 'border-blue-200'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 pb-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-md bg-gray-900 px-2.5 py-0.5 font-mono text-sm font-bold text-white">
                      {order.numero ? `#${order.numero}` : `#${order.id.slice(0, 5)}`}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-0.5 text-xs font-semibold ${
                        mine
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                          : 'border-blue-200 bg-blue-50 text-blue-800'
                      }`}
                    >
                      <Bike className="h-3 w-3" />
                      {mine ? 'Asignada a vos' : 'Disponible'}
                    </span>
                    {zone && (
                      <span className="text-xs font-semibold text-blue-700">
                        Zona: {zone}
                      </span>
                    )}
                  </div>
                  <span className="text-xs text-gray-500">
                    {formatDate(order.created_at)}
                  </span>
                </div>

                <div className="mt-4 grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2 text-sm">
                    <p className="font-bold text-gray-900">
                      {order.cliente_nombre}
                    </p>
                    <div className="flex items-center gap-2">
                      <Phone className="h-4 w-4 text-gray-500" />
                      <a
                        href={`tel:${order.cliente_telefono}`}
                        className="font-mono text-xs font-semibold text-gray-800 hover:underline"
                      >
                        {order.cliente_telefono}
                      </a>
                    </div>
                    <div className="flex items-start gap-2 text-gray-700">
                      <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-gray-500" />
                      <p className="text-xs">{order.cliente_direccion}</p>
                    </div>
                    {order.notas && (
                      <p className="rounded-md border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900">
                        <strong>Nota:</strong> {order.notas}
                      </p>
                    )}
                  </div>

                  <div className="space-y-2 text-sm">
                    <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                      Productos
                    </p>
                    <ul className="space-y-1 text-xs text-gray-700">
                      {order.items.map((item, index) => (
                        <li key={index} className="flex justify-between gap-2">
                          <span>
                            {item.cantidad}x {item.nombre}
                          </span>
                          <span className="font-mono">{formatPrice(item.subtotal)}</span>
                        </li>
                      ))}
                    </ul>
                    <p className="border-t pt-2 text-right text-sm font-bold text-gray-900">
                      Total: {formatPrice(order.total)}
                    </p>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-gray-100 pt-3">
                  {mine ? (
                    <>
                      <button
                        type="button"
                        onClick={() => void deliver(order.id)}
                        disabled={busy}
                        className="inline-flex items-center gap-1.5 rounded-md bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-800 disabled:bg-emerald-300"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {busy ? 'Confirmando…' : 'Marcar entregado'}
                      </button>
                      <DeliveryPhotoButton
                        orderId={order.id}
                        storeId={order.store_id}
                      />
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void claim(order.id)}
                      disabled={busy}
                      className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-blue-800 disabled:bg-blue-300"
                    >
                      <Bike className="h-3.5 w-3.5" />
                      {busy ? 'Tomando…' : 'Tomar entrega'}
                    </button>
                  )}

                  <a
                    href={`tel:${order.cliente_telefono}`}
                    className="inline-flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50"
                  >
                    <Phone className="h-3.5 w-3.5" />
                    Llamar
                  </a>
                  <a
                    href={`https://wa.me/${normalizeVePhone(order.cliente_telefono)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-md border border-green-300 bg-green-50 px-3 py-1.5 text-xs font-bold text-green-800 hover:bg-green-100"
                  >
                    <MessageCircle className="h-3.5 w-3.5" />
                    WhatsApp
                  </a>
                  <Link
                    href={`/panel/pedidos/${order.id}`}
                    className="inline-flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50"
                  >
                    <Store className="h-3.5 w-3.5" />
                    Ver detalle
                  </Link>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
