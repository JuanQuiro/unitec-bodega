'use client';

import { useState } from 'react';
import Link from 'next/link';
import {
  Order,
  Payment,
  OrderStatus,
  OrderEvent,
  PAYMENT_METHODS,
  ChatMessage,
  OrderPhotoView,
  RepartidorOption,
} from '@/types/bodega';
import OrderChat from '@/components/panel/OrderChat';
import OrderPhotos from '@/components/panel/OrderPhotos';
import { formatPrice, formatDate, formatDateOnly, todayInStoreTZ } from '@/utils/format';
import {
  fiadoBalance,
  monedasForMethod,
  vesEq,
} from '@/utils/accounting';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { Button } from '@/components/ui/Button/Button';
import { Input } from '@/components/ui/Input/Input';
import {
  StatusChangeModal,
  ReverseStatusModal,
} from '@/components/panel/StatusChangeModal';
import { createClient } from '@/utils/supabase/client';
import { cn } from '@/utils/cn';
import {
  reverseOptionsFor,
  STATUS_LABELS,
} from '@/utils/orderStatus';
import {
  metodoLabel,
  buildStatusWhatsAppUrl,
  normalizeVePhone,
} from '@/utils/whatsapp';
import {
  ArrowLeft,
  Printer,
  Bike,
  Store,
  CreditCard,
  User,
  Phone,
  MapPin,
  Clock,
  CheckCircle2,
  Package,
  AlertTriangle,
  MessageCircle,
  FileText,
  Check,
  Ban,
  XCircle,
  History,
  Send,
  Edit2,
  Link2,
  Undo2,
} from 'lucide-react';

interface PedidoDetailClientProps {
  storeId: string;
  storeName?: string;
  storeTasa: number;
  order: Order;
  payments: Payment[];
  events?: OrderEvent[];
  zoneName: string | null;
  canManagePayments?: boolean;
  readOnly?: boolean;
  drivers?: RepartidorOption[];
  messages?: ChatMessage[];
  photos?: OrderPhotoView[];
  actorNombre?: string;
  canReplyChat?: boolean;
  canUploadPhotos?: boolean;
  canDeletePhotos?: boolean;
}

const CANCEL_REASONS = [
  'Sin existencias / producto agotado',
  'Cliente solicitó cancelar',
  'Dirección fuera de cobertura',
  'Cliente no contesta llamadas ni WhatsApp',
  'Error en el pedido / duplicado',
  'Otro motivo',
];

export default function PedidoDetailClient({
  storeId,
  storeName = 'Mi Bodega',
  storeTasa,
  order: initialOrder,
  payments: initialPayments,
  events: initialEvents = [],
  zoneName,
  canManagePayments = false,
  readOnly = false,
  drivers = [],
  messages = [],
  photos = [],
  actorNombre = 'Bodega',
  canReplyChat = true,
  canUploadPhotos = false,
  canDeletePhotos = false,
}: PedidoDetailClientProps) {
  const [order, setOrder] = useState<Order>(initialOrder);
  const [payments, setPayments] = useState<Payment[]>(initialPayments);
  const [events, setEvents] = useState<OrderEvent[]>(initialEvents);

  // Formulario de pagos
  const [monto, setMonto] = useState('');
  const [moneda, setMoneda] = useState<'VES' | 'USD'>('VES');
  const [metodo, setMetodo] = useState('efectivo');
  const [referencia, setReferencia] = useState('');
  const [isSubmittingPayment, setIsSubmittingPayment] = useState(false);

  // Modales
  const [showCancelModal, setShowCancelModal] = useState(false);
  const [cancelReason, setCancelReason] = useState(CANCEL_REASONS[0]);
  const [customReason, setCustomReason] = useState('');
  const [showDriverModal, setShowDriverModal] = useState(false);
  const [driverUserId, setDriverUserId] = useState(
    order.repartidor_user_id || ''
  );
  const [driverName, setDriverName] = useState(order.repartidor_nombre || '');
  const [driverPhone, setDriverPhone] = useState(order.repartidor_telefono || '');
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [linkCopied, setLinkCopied] = useState(false);

  // Cambio de estado con confirmación y reversos
  const [statusModal, setStatusModal] = useState<{
    from: OrderStatus;
    to: OrderStatus;
  } | null>(null);
  const [statusModalLoading, setStatusModalLoading] = useState(false);
  const [statusModalError, setStatusModalError] = useState<string | null>(null);
  const [statusModalSuccess, setStatusModalSuccess] = useState(false);
  const [statusModalResult, setStatusModalResult] = useState<Order | null>(null);
  const [reverseOrder, setReverseOrder] = useState<Order | null>(null);
  const [reverseLoading, setReverseLoading] = useState(false);
  const [reverseError, setReverseError] = useState<string | null>(null);
  const [reverseSuccess, setReverseSuccess] = useState(false);
  const [reverseResult, setReverseResult] = useState<Order | null>(null);
  const [flash, setFlash] = useState<string | null>(null);

  const isRetiro = order.tipo === 'retiro';
  const esMostrador = order.origen === 'mostrador';
  const esFiado = order.metodo_pago === 'fiado';
  const hasPhone = order.cliente_telefono.replace(/\D/g, '').length >= 6;
  const orderNum = order.numero ? `#${order.numero}` : `#${order.id.slice(0, 6)}`;

  // Pasos de progreso
  const steps = isRetiro
    ? [
        { key: 'pendiente', label: '1. Pendiente', desc: 'Revisar existencias' },
        { key: 'confirmado', label: '2. Confirmado', desc: 'Aceptado por bodega' },
        { key: 'preparando', label: '3. Preparando', desc: 'Armando el paquete' },
        { key: 'listo', label: '4. Listo para retiro', desc: 'En mostrador' },
        { key: 'entregado', label: '5. Entregado', desc: 'Finalizado' },
      ]
    : [
        { key: 'pendiente', label: '1. Pendiente', desc: 'Revisar existencias' },
        { key: 'confirmado', label: '2. Confirmado', desc: 'Aceptado por bodega' },
        { key: 'preparando', label: '3. Preparando', desc: 'Armando el paquete' },
        { key: 'en_camino', label: '4. En camino', desc: 'Con repartidor' },
        { key: 'entregado', label: '5. Entregado', desc: 'Finalizado' },
      ];

  const currentStepIdx =
    order.estado === 'cancelado'
      ? -1
      : steps.findIndex((s) => s.key === order.estado);

  const pagado = esFiado
    ? payments.reduce(
        (s, p) =>
          s +
          vesEq(
            p.monto,
            p.moneda,
            p.tasa_bcv > 0 ? p.tasa_bcv : storeTasa,
          ),
        0,
      )
    : order.total;
  const saldo = esFiado
    ? fiadoBalance(order.total, payments, order.tasa_bcv || storeTasa)
    : 0;
  const fiadoVencido =
    esFiado &&
    Boolean(order.fiado_vencimiento) &&
    String(order.fiado_vencimiento) < todayInStoreTZ();

  const pickMetodo = (m: string) => {
    setMetodo(m);
    const allowed = monedasForMethod(m);
    if (!allowed.includes(moneda)) setMoneda(allowed[0]);
  };

  // Transición de estado
  const buildOrderWaUrl = (o: Order, status: OrderStatus) =>
    buildStatusWhatsAppUrl({
      phone: o.cliente_telefono,
      clienteNombre: o.cliente_nombre,
      orderNumber: o.numero || o.id.slice(0, 5),
      status,
      storeName,
      tipo: o.tipo || 'delivery',
      repartidorNombre: o.repartidor_nombre,
      repartidorTelefono: o.repartidor_telefono,
      motivo: o.motivo_cancelacion,
    });

  const reloadEvents = async (orderId: string) => {
    const supabase = createClient();
    const { data } = await supabase
      .from('order_events')
      .select('*')
      .eq('order_id', orderId)
      .order('created_at', { ascending: true });
    if (data) setEvents(data as OrderEvent[]);
  };

  const performUpdateStatus = async (
    newStatus: OrderStatus,
    extraUpdates?: {
      motivo?: string;
      repartidor_nombre?: string;
      repartidor_telefono?: string;
      repartidor_user_id?: string | null;
    }
  ): Promise<{ data: Order | null; error: string | null }> => {
    const supabase = createClient();

    // La RPC valida rol, transición y modalidad; mueve stock, asigna
    // repartidor y registra el evento en la misma transacción.
    const { data, error } =
      newStatus === 'en_camino' && extraUpdates?.repartidor_user_id
        ? await supabase.rpc('despachar_pedido', {
            p_order_id: order.id,
            p_user_id: extraUpdates.repartidor_user_id,
            p_nombre: extraUpdates.repartidor_nombre ?? null,
            p_telefono: extraUpdates.repartidor_telefono ?? null,
          })
        : await supabase.rpc('cambiar_estado_pedido', {
            p_order_id: order.id,
            p_next: newStatus,
            p_motivo: extraUpdates?.motivo ?? null,
            p_repartidor_nombre: extraUpdates?.repartidor_nombre ?? null,
            p_repartidor_telefono: extraUpdates?.repartidor_telefono ?? null,
          });

    if (error) return { data: null, error: error.message };

    const updated = data as Order;
    setOrder(updated);
    await reloadEvents(updated.id);
    return { data: updated, error: null };
  };

  const updateStatus = async (
    newStatus: OrderStatus,
    extraUpdates?: {
      motivo?: string;
      repartidor_nombre?: string;
      repartidor_telefono?: string;
      repartidor_user_id?: string | null;
    }
  ) => {
    setIsUpdatingStatus(true);
    setStatusError(null);
    const result = await performUpdateStatus(newStatus, extraUpdates);
    if (result.error) {
      setStatusError(result.error);
    } else if (result.data) {
      setFlash(
        `Pedido ${orderNum} actualizado a ${STATUS_LABELS[result.data.estado]}.`
      );
    }
    setIsUpdatingStatus(false);
    return result;
  };

  const assignDriver = async () => {
    setIsUpdatingStatus(true);
    setStatusError(null);
    const supabase = createClient();

    const { data, error } = await supabase.rpc('asignar_repartidor', {
      p_order_id: order.id,
      p_user_id: driverUserId || null,
      p_nombre: driverName.trim() || null,
      p_telefono: driverPhone.trim() || null,
    });

    if (error) {
      setStatusError(error.message);
      setIsUpdatingStatus(false);
      return;
    }

    const updated = data as Order;
    setOrder(updated);
    await reloadEvents(updated.id);
    setFlash(`Repartidor actualizado para el pedido ${orderNum}.`);
    setIsUpdatingStatus(false);
  };

  const openStatusModal = (to: OrderStatus) => {
    setStatusModal({ from: order.estado, to });
    setStatusModalLoading(false);
    setStatusModalError(null);
    setStatusModalSuccess(false);
    setStatusModalResult(null);
  };

  const closeStatusModal = () => {
    setStatusModal(null);
    setStatusModalLoading(false);
    setStatusModalError(null);
    setStatusModalSuccess(false);
    setStatusModalResult(null);
  };

  const handleConfirmStatus = async (motivo: string) => {
    if (!statusModal) return;
    setStatusModalLoading(true);
    setStatusModalError(null);
    const result = await performUpdateStatus(statusModal.to, {
      motivo: motivo || undefined,
    });

    if (result.error) {
      setStatusModalError(result.error);
      setStatusModalLoading(false);
      return;
    }

    setStatusModalResult(result.data);
    setStatusModalSuccess(true);
    setStatusModalLoading(false);
    setFlash(
      `Pedido ${orderNum} actualizado a ${STATUS_LABELS[statusModal.to]}.`
    );
  };

  const openReverseModal = () => {
    setReverseOrder(order);
    setReverseLoading(false);
    setReverseError(null);
    setReverseSuccess(false);
    setReverseResult(null);
  };

  const closeReverseModal = () => {
    setReverseOrder(null);
    setReverseLoading(false);
    setReverseError(null);
    setReverseSuccess(false);
    setReverseResult(null);
  };

  const handleConfirmReverse = async (
    target: OrderStatus,
    motivo: string
  ) => {
    if (!reverseOrder) return;
    setReverseLoading(true);
    setReverseError(null);
    const supabase = createClient();

    const { data, error } = await supabase.rpc('revertir_estado_pedido', {
      p_order_id: reverseOrder.id,
      p_prev: target,
      p_motivo: motivo,
    });

    if (error) {
      setReverseError(error.message);
      setReverseLoading(false);
      return;
    }

    const updated = data as Order;
    setOrder(updated);
    await reloadEvents(updated.id);
    setReverseResult(updated);
    setReverseSuccess(true);
    setReverseLoading(false);
    setFlash(`Pedido ${orderNum} revertido a ${STATUS_LABELS[target]}.`);
  };

  // Siguiente acción
  const getNextAction = () => {
    switch (order.estado) {
      case 'pendiente':
        return {
          nextStatus: 'confirmado' as OrderStatus,
          label: 'Aceptar y Confirmar Pedido',
          icon: Check,
          colorClass: 'bg-sky-600 hover:bg-sky-700 text-white',
        };
      case 'confirmado':
        return {
          nextStatus: 'preparando' as OrderStatus,
          label: 'Comenzar a Preparar',
          icon: Package,
          colorClass: 'bg-purple-600 hover:bg-purple-700 text-white',
        };
      case 'preparando':
        if (isRetiro) {
          return {
            nextStatus: 'listo' as OrderStatus,
            label: 'Marcar Listo para Retiro',
            icon: Store,
            colorClass: 'bg-teal-600 hover:bg-teal-700 text-white',
          };
        }
        return {
          nextStatus: 'en_camino' as OrderStatus,
          label: 'Despachar / En camino',
          icon: Bike,
          colorClass: 'bg-orange-600 hover:bg-orange-700 text-white',
          requiresDriverModal: true,
        };
      case 'listo':
        return {
          nextStatus: 'entregado' as OrderStatus,
          label: 'Confirmar Entrega en Mostrador',
          icon: CheckCircle2,
          colorClass: 'bg-emerald-600 hover:bg-emerald-700 text-white',
        };
      case 'en_camino':
        return {
          nextStatus: 'entregado' as OrderStatus,
          label: 'Confirmar Entrega al Cliente',
          icon: CheckCircle2,
          colorClass: 'bg-emerald-600 hover:bg-emerald-700 text-white',
        };
      default:
        return null;
    }
  };

  const nextAction = getNextAction();

  // Registro de pago
  const handlePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!monto || isNaN(parseFloat(monto))) return;

    setIsSubmittingPayment(true);
    const supabase = createClient();
    const { data, error } = await supabase
      .from('bodega_payments')
      .insert({
        store_id: storeId,
        order_id: order.id,
        cliente_nombre: order.cliente_nombre,
        monto: parseFloat(monto),
        moneda,
        metodo,
        referencia: referencia.trim() || undefined,
        tasa_bcv: storeTasa,
      } as never)
      .select()
      .single();

    if (!error && data) {
      setPayments((prev) => [...prev, data as Payment]);
      setMonto('');
      setReferencia('');
    }
    setIsSubmittingPayment(false);
  };

  // WhatsApp de notificación al cliente
  const waUrl = buildStatusWhatsAppUrl({
    phone: order.cliente_telefono,
    clienteNombre: order.cliente_nombre,
    orderNumber: order.numero || order.id.slice(0, 5),
    status: order.estado,
    storeName,
    tipo: order.tipo || 'delivery',
    repartidorNombre: order.repartidor_nombre,
    repartidorTelefono: order.repartidor_telefono,
    motivo: order.motivo_cancelacion,
  });

  const copyTrackingLink = async () => {
    if (!order.chat_token) return;
    const url = `${window.location.origin}/pedido/${order.id}?token=${order.chat_token}`;
    try {
      await navigator.clipboard.writeText(url);
      setLinkCopied(true);
      window.setTimeout(() => setLinkCopied(false), 2000);
    } catch {
      window.prompt('Copiá el enlace de seguimiento:', url);
    }
  };

  return (
    <div className="space-y-6 max-w-5xl mx-auto pb-12">
      {/* Barra de navegación superior y botón de impresión */}
      <div className="flex items-center justify-between print:hidden">
        <Link
          href="/panel"
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-gray-600 hover:text-green-700 transition-colors"
        >
          <ArrowLeft className="h-4 w-4" />
          Volver a Pedidos
        </Link>

        <div className="flex items-center gap-2">
          {!esMostrador && (
            <a
              href={waUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-green-300 bg-green-50 px-3.5 py-2 text-xs font-semibold text-green-700 hover:bg-green-100 transition-colors shadow-2xs"
            >
              <MessageCircle className="h-4 w-4 text-green-600" />
              Notificar por WhatsApp
            </a>
          )}

          {!esMostrador && order.chat_token && (
            <button
              type="button"
              onClick={() => void copyTrackingLink()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3.5 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50 transition-colors shadow-2xs"
            >
              {linkCopied ? (
                <Check className="h-4 w-4 text-green-600" />
              ) : (
                <Link2 className="h-4 w-4 text-gray-500" />
              )}
              {linkCopied ? 'Enlace copiado' : 'Copiar enlace'}
            </button>
          )}

          <Button
            size="sm"
            variant="outline"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5"
          >
            <Printer className="h-4 w-4" />
            Imprimir Comanda
          </Button>
        </div>
      </div>

      {flash && (
        <div className="flex items-start justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900 shadow-2xs print:hidden">
          <div className="flex items-start gap-2">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
            <span>{flash}</span>
          </div>
          <button
            type="button"
            onClick={() => setFlash(null)}
            className="shrink-0 text-xs font-semibold underline"
          >
            Cerrar
          </button>
        </div>
      )}

      {/* Cabecera Principal del Pedido */}
      <div className="rounded-xl border bg-white p-6 shadow-xs print:border-none print:shadow-none print:p-0">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5 flex-wrap">
              <span className="font-mono text-base font-bold bg-gray-900 text-white px-3 py-1 rounded-md">
                {orderNum}
              </span>

              {esMostrador ? (
                <span className="inline-flex items-center gap-1.5 rounded-md bg-emerald-50 border border-emerald-200 px-3 py-1 text-xs font-semibold text-emerald-700">
                  <Store className="h-4 w-4" />
                  Venta en mostrador
                </span>
              ) : isRetiro ? (
                <span className="inline-flex items-center gap-1.5 rounded-md bg-purple-50 border border-purple-200 px-3 py-1 text-xs font-semibold text-purple-700">
                  <Store className="h-4 w-4" />
                  Retiro en Bodega
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded-md bg-blue-50 border border-blue-200 px-3 py-1 text-xs font-semibold text-blue-700">
                  <Bike className="h-4 w-4" />
                  Entrega a Domicilio {zoneName ? `· ${zoneName}` : ''}
                </span>
              )}

              <span className="inline-flex items-center gap-1.5 rounded-md bg-gray-100 border border-gray-200 px-2.5 py-1 text-xs font-medium text-gray-700">
                <CreditCard className="h-3.5 w-3.5 text-gray-500" />
                {metodoLabel(order.metodo_pago)}
              </span>
            </div>

            <h1 className="text-2xl font-bold text-gray-900 pt-2">
              Pedido de {order.cliente_nombre}
            </h1>
            <p className="text-xs text-gray-500">
              Registrado el {formatDate(order.created_at)}
            </p>
          </div>

          <div className="text-right">
            <StatusBadge status={order.estado} className="text-sm px-3.5 py-1" />
            <p className="mt-2 text-xs text-gray-500">
              Última actualización: {formatDate(order.updated_at || order.created_at)}
            </p>
          </div>
        </div>

        {/* Stepper Visual Interactivo */}
        {order.estado !== 'cancelado' ? (
          <div className="mt-8 pt-6 border-t border-gray-100">
            <div className="flex items-center justify-between">
              {steps.map((step, idx) => {
                const isCompleted = idx < currentStepIdx;
                const isCurrent = idx === currentStepIdx;

                return (
                  <div
                    key={step.key}
                    className="flex flex-1 items-center last:flex-none"
                  >
                    <div className="flex flex-col items-center">
                      <div
                        className={cn(
                          'flex h-9 w-9 items-center justify-center rounded-full text-sm font-bold transition-all shadow-2xs',
                          isCompleted
                            ? 'bg-green-600 text-white'
                            : isCurrent
                            ? 'bg-green-600 text-white ring-4 ring-green-100 font-extrabold'
                            : 'bg-gray-100 text-gray-400 border border-gray-200'
                        )}
                      >
                        {isCompleted ? (
                          <Check className="h-5 w-5" />
                        ) : (
                          <span>{idx + 1}</span>
                        )}
                      </div>
                      <span
                        className={cn(
                          'mt-2 text-xs font-semibold text-center',
                          isCurrent
                            ? 'text-gray-900 font-bold'
                            : isCompleted
                            ? 'text-gray-700'
                            : 'text-gray-400'
                        )}
                      >
                        {step.label}
                      </span>
                      <span className="text-[10px] text-gray-400 hidden sm:block">
                        {step.desc}
                      </span>
                    </div>

                    {idx < steps.length - 1 && (
                      <div
                        className={cn(
                          'mx-3 h-1 flex-1 mb-8 rounded-full transition-colors',
                          idx < currentStepIdx ? 'bg-green-600' : 'bg-gray-200'
                        )}
                      />
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="mt-6 flex items-start gap-3 rounded-lg border border-rose-200 bg-rose-50 p-4 text-rose-900">
            <AlertTriangle className="h-5 w-5 shrink-0 text-rose-600" />
            <div>
              <h4 className="font-bold text-sm">Este pedido fue cancelado</h4>
              <p className="text-xs text-rose-700 mt-0.5">
                {order.motivo_cancelacion
                  ? `Motivo: ${order.motivo_cancelacion}`
                  : 'Sin motivo registrado.'}
              </p>
            </div>
          </div>
        )}

        {!readOnly && (
          <div className="mt-6 pt-5 border-t border-gray-100 print:hidden">
            {statusError && (
              <div className="mb-3 flex items-start justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
                <span>{statusError}</span>
                <button
                  type="button"
                  onClick={() => setStatusError(null)}
                  className="font-semibold underline"
                >
                  Cerrar
                </button>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                {nextAction && (
                  <Button
                    disabled={isUpdatingStatus}
                    onClick={() => {
                      if (nextAction.requiresDriverModal) {
                        setShowDriverModal(true);
                      } else {
                        openStatusModal(nextAction.nextStatus);
                      }
                    }}
                    className={cn(
                      'inline-flex items-center gap-2 px-5 py-2.5 font-bold',
                      nextAction.colorClass
                    )}
                  >
                    <nextAction.icon className="h-5 w-5" />
                    {nextAction.label}
                  </Button>
                )}

                {!isRetiro && order.estado === 'en_camino' && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setShowDriverModal(true)}
                    className="inline-flex items-center gap-1.5"
                  >
                    <Edit2 className="h-3.5 w-3.5" />
                    {order.repartidor_nombre
                      ? 'Cambiar Repartidor'
                      : 'Asignar Repartidor'}
                  </Button>
                )}

                {reverseOptionsFor(order).length > 0 && (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={isUpdatingStatus}
                    onClick={openReverseModal}
                    className="inline-flex items-center gap-1.5 text-stone-700"
                  >
                    <Undo2 className="h-3.5 w-3.5" />
                    {order.estado === 'cancelado'
                      ? 'Reactivar pedido'
                      : 'Revertir estado'}
                  </Button>
                )}
              </div>

              {order.estado !== 'cancelado' && order.estado !== 'entregado' && (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={isUpdatingStatus}
                  onClick={() => setShowCancelModal(true)}
                  className="text-rose-600 border-rose-200 hover:bg-rose-50 hover:text-rose-700"
                >
                  <Ban className="h-4 w-4 mr-1" />
                  Cancelar Pedido
                </Button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Grid: Cliente, Repartidor y Productos */}
      <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
        {/* Columna Izquierda: Información del Cliente y Entrega */}
        <div className="space-y-6 md:col-span-1">
          {/* Tarjeta Cliente */}
          <div className="rounded-xl border bg-white p-5 shadow-xs">
            <h3 className="text-sm font-bold text-gray-900 flex items-center gap-2 mb-3">
              <User className="h-4 w-4 text-green-700" />
              Datos del Cliente
            </h3>

            <div className="space-y-3 text-sm">
              <div>
                <span className="text-xs text-gray-400">Nombre</span>
                <p className="font-semibold text-gray-800">{order.cliente_nombre}</p>
              </div>

              <div>
                <span className="text-xs text-gray-400">Teléfono</span>
                {hasPhone ? (
                  <div className="flex items-center gap-2">
                    <a
                      href={`tel:${order.cliente_telefono}`}
                      className="font-mono text-gray-900 hover:text-green-700 hover:underline"
                    >
                      {order.cliente_telefono}
                    </a>
                    <a
                      href={`https://wa.me/${normalizeVePhone(order.cliente_telefono)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-green-600 hover:text-green-700 p-1"
                      title="Chatear por WhatsApp"
                    >
                      <MessageCircle className="h-4 w-4" />
                    </a>
                  </div>
                ) : (
                  <p className="text-xs text-gray-500">Sin teléfono (venta en mostrador)</p>
                )}
              </div>

              {!isRetiro ? (
                <div>
                  <span className="text-xs text-gray-400">Dirección de Entrega</span>
                  <p className="text-xs text-gray-800">{order.cliente_direccion}</p>
                  {zoneName && (
                    <p className="text-xs font-semibold text-blue-600 mt-0.5">
                      Zona: {zoneName}
                    </p>
                  )}
                </div>
              ) : (
                <div className="rounded-md bg-purple-50 p-2 text-xs text-purple-800">
                  El cliente retirará este pedido directamente en la bodega.
                </div>
              )}

              {/* Repartidor */}
              {!isRetiro && order.repartidor_nombre && (
                <div className="pt-2 border-t border-gray-100">
                  <span className="text-xs text-gray-400">Repartidor Asignado</span>
                  <p className="text-xs font-bold text-gray-800 flex items-center gap-1.5 mt-0.5">
                    <Bike className="h-3.5 w-3.5 text-orange-600" />
                    {order.repartidor_nombre}
                  </p>
                  {order.repartidor_telefono && (
                    <p className="text-xs text-gray-500 font-mono">
                      {order.repartidor_telefono}
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Notas del cliente */}
          {order.notas && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-xs shadow-xs">
              <h4 className="font-bold text-amber-900 flex items-center gap-1.5 mb-1">
                <FileText className="h-4 w-4 text-amber-600" />
                Instrucciones del Cliente
              </h4>
              <p className="text-amber-800 mt-1">{order.notas}</p>
            </div>
          )}

          {/* Historial de eventos / Trazabilidad */}
          <div className="rounded-xl border bg-white p-5 shadow-xs print:hidden">
            <h3 className="text-sm font-bold text-gray-900 flex items-center gap-2 mb-3">
              <History className="h-4 w-4 text-gray-500" />
              Historial del Pedido
            </h3>

            {events.length === 0 ? (
              <p className="text-xs text-gray-400">Sin eventos registrados aún.</p>
            ) : (
              <div className="space-y-3 relative before:absolute before:left-2 before:top-2 before:bottom-2 before:w-0.5 before:bg-gray-200">
                {events.map((evt) => (
                  <div key={evt.id} className="relative pl-6 text-xs">
                    <div className="absolute left-1 top-1 h-2.5 w-2.5 -translate-x-1/2 rounded-full border-2 border-white bg-green-600" />
                    <p className="font-semibold text-gray-800">
                      Cambio a <span className="capitalize">{evt.hasta?.replace('_', ' ')}</span>
                    </p>
                    {evt.motivo && (
                      <p className="text-gray-500 italic mt-0.5">
                        «{evt.motivo}»
                      </p>
                    )}
                    <span className="text-[10px] text-gray-400">
                      {formatDate(evt.created_at)} {evt.actor_nombre ? `· ${evt.actor_nombre}` : ''}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Columna Derecha: Detalle de Víveres y Caja/Pagos */}
        <div className="space-y-6 md:col-span-2">
          {/* Desglose de Productos */}
          <div className="rounded-xl border bg-white p-6 shadow-xs">
            <h3 className="text-sm font-bold text-gray-900 flex items-center justify-between mb-4">
              <span className="flex items-center gap-2">
                <Package className="h-4 w-4 text-green-700" />
                Productos Solicitados
              </span>
              <span className="text-xs font-normal text-gray-500">
                {order.items.reduce((s, i) => s + i.cantidad, 0)} artículos
              </span>
            </h3>

            <div className="divide-y divide-gray-100">
              {order.items.map((item, idx) => (
                <div key={idx} className="py-2.5 flex items-center justify-between text-sm">
                  <div className="flex items-center gap-3">
                    <span className="flex h-6 w-6 items-center justify-center rounded-md bg-green-100 text-xs font-bold text-green-800">
                      {item.cantidad}
                    </span>
                    <div>
                      <p className="font-medium text-gray-900">{item.nombre}</p>
                      <p className="text-xs text-gray-400">
                        {formatPrice(item.precio)} c/u
                      </p>
                    </div>
                  </div>
                  <span className="font-mono font-semibold text-gray-900">
                    {formatPrice(item.subtotal)}
                  </span>
                </div>
              ))}
            </div>

            {/* Subtotales y Total Final */}
            <div className="mt-4 pt-4 border-t border-gray-200 space-y-1.5 text-sm">
              <div className="flex justify-between text-gray-600">
                <span>Subtotal víveres</span>
                <span className="font-mono">
                  {formatPrice(order.items.reduce((s, i) => s + i.subtotal, 0))}
                </span>
              </div>

              {!isRetiro && zoneName && (
                <div className="flex justify-between text-gray-600">
                  <span>Costo de delivery ({zoneName})</span>
                  <span className="font-mono">
                    {formatPrice(order.total - order.items.reduce((s, i) => s + i.subtotal, 0))}
                  </span>
                </div>
              )}

              <div className="pt-2 border-t border-gray-200 flex justify-between items-baseline font-bold text-gray-900 text-lg">
                <span>Total a Cobrar</span>
                <div className="text-right">
                  <span className="text-green-700">{formatPrice(order.total)}</span>
                  {storeTasa > 0 && (
                    <p className="text-xs font-medium text-gray-500">
                      Equivalente: ~ ${(order.total / storeTasa).toFixed(2)} USD (Tasa: {storeTasa} Bs/$)
                    </p>
                  )}
                </div>
              </div>
            </div>
          </div>

          <div className="mt-6 space-y-4 print:hidden">
            <OrderChat
              orderId={order.id}
              storeId={storeId}
              clienteNombre={order.cliente_nombre}
              actorNombre={actorNombre}
              initialMessages={messages}
              canReply={canReplyChat}
            />
            <OrderPhotos
              orderId={order.id}
              storeId={storeId}
              initialPhotos={photos}
              canUpload={canUploadPhotos}
              canDelete={canDeletePhotos}
            />
          </div>

          {canManagePayments && esMostrador && !esFiado && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-5 text-sm text-emerald-900 shadow-xs print:hidden">
              <p className="font-semibold">Venta cobrada</p>
              <p className="mt-1 text-xs">
                {metodoLabel(order.metodo_pago)} · {formatPrice(order.total)}
              </p>
            </div>
          )}

          {canManagePayments && esFiado && (
            <div className="rounded-xl border bg-white p-6 shadow-xs print:hidden">
              <div className="flex items-center justify-between pb-3 border-b border-gray-100">
                <h3 className="text-sm font-bold text-gray-900 flex items-center gap-2">
                  <CreditCard className="h-4 w-4 text-green-700" />
                  Control de Pagos y Abonos
                </h3>

                <div className="text-right text-xs">
                  <span>Cobrado: </span>
                  <strong className="text-green-700">{formatPrice(pagado)}</strong>
                  <span className="mx-2 text-gray-300">|</span>
                  <span>Saldo pendiente: </span>
                  <strong className={saldo > 0 ? 'text-amber-600' : 'text-green-700'}>
                    {formatPrice(Math.max(0, saldo))}
                  </strong>
                </div>
              </div>

              {esFiado && (
                <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900">
                  <span>
                    Vence:{' '}
                    <strong>{formatDateOnly(order.fiado_vencimiento)}</strong>
                  </span>
                  {Number(order.fiado_inicial || 0) > 0 && (
                    <span>
                      Inicial:{' '}
                      <strong>
                        {formatPrice(Number(order.fiado_inicial || 0))}
                      </strong>
                    </span>
                  )}
                  <span>
                    Saldo:{' '}
                    <strong>{formatPrice(Math.max(0, saldo))}</strong>
                  </span>
                  {fiadoVencido && saldo > 0 && (
                    <span className="rounded-md bg-rose-100 px-2 py-0.5 font-bold text-rose-700">
                      Vencido
                    </span>
                  )}
                </div>
              )}

              {/* Listado de Pagos */}
              <div className="my-4 space-y-2">
                {payments.length === 0 ? (
                  <p className="text-xs text-gray-400 py-2">
                    No hay pagos registrados para este pedido.
                  </p>
                ) : (
                  payments.map((p) => (
                    <div
                      key={p.id}
                      className="flex items-center justify-between rounded-lg border border-gray-100 bg-gray-50/70 p-2.5 text-xs"
                    >
                      <div>
                        <span className="font-bold text-gray-800 capitalize">
                          {p.metodo.replace('_', ' ')}
                        </span>
                        {p.referencia && (
                          <span className="ml-2 font-mono text-gray-500">
                            Ref: {p.referencia}
                          </span>
                        )}
                        <p className="text-[10px] text-gray-400">
                          {formatDate(p.created_at)}
                        </p>
                      </div>

                      <div className="text-right font-mono font-bold text-gray-900">
                        {p.moneda === 'USD'
                          ? `$${p.monto.toFixed(2)}`
                          : formatPrice(p.monto)}
                      </div>
                    </div>
                  ))
                )}
              </div>

              {/* Formulario para Registrar Abono / Pago */}
              <form
                onSubmit={handlePayment}
                className="pt-3 border-t border-gray-100 space-y-3"
              >
                <p className="text-xs font-semibold text-gray-700">
                  Registrar cobro o abono:
                </p>

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div>
                    <label className="block text-[11px] font-medium text-gray-600 mb-1">
                      Monto
                    </label>
                    <Input
                      type="number"
                      step="0.01"
                      min="0.01"
                      value={monto}
                      onChange={(e) => setMonto(e.target.value)}
                      placeholder="0.00"
                      required
                      className="h-9 text-xs"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-gray-600 mb-1">
                      Moneda
                    </label>
                    <select
                      value={moneda}
                      onChange={(e) => setMoneda(e.target.value as 'VES' | 'USD')}
                      className="h-9 w-full rounded-md border border-gray-300 px-2 text-xs focus:border-green-500 focus:outline-hidden"
                    >
                      {monedasForMethod(metodo).map((mo) => (
                        <option key={mo} value={mo}>
                          {mo === 'VES' ? 'Bs.' : 'USD ($)'}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-gray-600 mb-1">
                      Método
                    </label>
                    <select
                      value={metodo}
                      onChange={(e) => pickMetodo(e.target.value)}
                      className="h-9 w-full rounded-md border border-gray-300 px-2 text-xs focus:border-green-500 focus:outline-hidden"
                    >
                      {PAYMENT_METHODS.filter((m) => m !== 'fiado').map((m) => (
                        <option key={m} value={m}>
                          {metodoLabel(m)}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-gray-600 mb-1">
                      Referencia (opc.)
                    </label>
                    <Input
                      type="text"
                      value={referencia}
                      onChange={(e) => setReferencia(e.target.value)}
                      placeholder="Ej: 123456"
                      className="h-9 text-xs"
                    />
                  </div>
                </div>

                <div className="flex justify-end">
                  <Button
                    type="submit"
                    size="sm"
                    disabled={isSubmittingPayment}
                    className="bg-green-700 hover:bg-green-800 text-white text-xs"
                  >
                    Confirmar Cobro
                  </Button>
                </div>
              </form>
            </div>
          )}
        </div>
      </div>

      {/* Modal Despachar / Asignar Repartidor */}
      {!readOnly && showDriverModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between pb-3 border-b">
              <h3 className="text-lg font-bold text-gray-900 flex items-center gap-2">
                <Bike className="h-5 w-5 text-orange-600" />
                {order.estado === 'en_camino'
                  ? 'Asignar Repartidor'
                  : 'Despachar Pedido'}{' '}
                {orderNum}
              </h3>
              <button
                onClick={() => setShowDriverModal(false)}
                className="rounded-full p-1 text-gray-400 hover:bg-gray-100"
              >
                <XCircle className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 space-y-3">
              <p className="text-xs text-gray-600">
                {order.estado === 'en_camino'
                  ? 'El pedido ya está en camino. Podés cambiar el repartidor asignado sin alterar el estado.'
                  : 'Asigná un repartidor del equipo para que reciba la entrega en su panel y el cliente vea quién la lleva.'}
              </p>

              {drivers.length > 0 && (
                <div>
                  <label className="block text-xs font-medium text-gray-700">
                    Repartidor del equipo
                  </label>
                  <select
                    value={driverUserId}
                    onChange={(e) => {
                      const id = e.target.value;
                      setDriverUserId(id);
                      const selected = drivers.find((d) => d.user_id === id);
                      if (selected) {
                        setDriverName(selected.nombre);
                        setDriverPhone(selected.telefono || '');
                      }
                    }}
                    className="mt-1 h-9 w-full rounded-md border border-gray-300 px-2 text-sm focus:border-green-500 focus:outline-hidden"
                  >
                    <option value="">Sin asignar (solo datos manuales)</option>
                    {drivers.map((d) => (
                      <option key={d.user_id} value={d.user_id}>
                        {d.nombre}
                        {d.telefono ? ` · ${d.telefono}` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {drivers.length === 0 && !readOnly && (
                <p className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-[11px] text-amber-900">
                  Todavía no hay repartidores en el equipo.{' '}
                  <Link href="/panel/equipo" className="font-semibold underline">
                    Invitá uno desde Equipo
                  </Link>{' '}
                  para asignarle la entrega.
                </p>
              )}

              <div>
                <label className="block text-xs font-medium text-gray-700">
                  Nombre del repartidor
                </label>
                <input
                  type="text"
                  value={driverName}
                  onChange={(e) => setDriverName(e.target.value)}
                  placeholder="Ej: Carlos Pérez"
                  className="mt-1 h-9 w-full rounded-md border border-gray-300 px-3 text-sm focus:border-green-500 focus:outline-hidden"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-700">
                  Teléfono del repartidor
                </label>
                <input
                  type="tel"
                  value={driverPhone}
                  onChange={(e) => setDriverPhone(e.target.value)}
                  placeholder="Ej: 04141234567"
                  className="mt-1 h-9 w-full rounded-md border border-gray-300 px-3 text-sm focus:border-green-500 focus:outline-hidden"
                />
              </div>
            </div>

            <div className="mt-6 flex justify-end gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowDriverModal(false)}
              >
                Cancelar
              </Button>
              <Button
                size="sm"
                className="bg-orange-600 hover:bg-orange-700 text-white"
                disabled={isUpdatingStatus}
                onClick={async () => {
                  setShowDriverModal(false);
                  if (order.estado === 'en_camino') {
                    await assignDriver();
                  } else {
                    await updateStatus('en_camino', {
                      repartidor_nombre: driverName.trim(),
                      repartidor_telefono: driverPhone.trim(),
                      repartidor_user_id: driverUserId || null,
                    });
                  }
                }}
              >
                {order.estado === 'en_camino'
                  ? 'Guardar Repartidor'
                  : 'Despachar Pedido'}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Cancelar Pedido */}
      {!readOnly && showCancelModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between pb-3 border-b border-gray-100">
              <h3 className="text-lg font-bold text-gray-900 flex items-center gap-2">
                <AlertTriangle className="h-5 w-5 text-rose-600" />
                Cancelar Pedido {orderNum}
              </h3>
              <button
                onClick={() => setShowCancelModal(false)}
                className="rounded-full p-1 text-gray-400 hover:bg-gray-100"
              >
                <XCircle className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 space-y-3">
              <p className="text-xs text-gray-600">
                Selecciona la razón de cancelación para mantener trazabilidad:
              </p>

              <div className="space-y-1.5">
                {CANCEL_REASONS.map((reason) => (
                  <label
                    key={reason}
                    className="flex items-center gap-2 text-xs text-gray-800 cursor-pointer rounded-md p-1.5 hover:bg-gray-50"
                  >
                    <input
                      type="radio"
                      name="detail_cancel_reason"
                      checked={cancelReason === reason}
                      onChange={() => setCancelReason(reason)}
                      className="text-rose-600 focus:ring-rose-500"
                    />
                    <span>{reason}</span>
                  </label>
                ))}
              </div>

              {cancelReason === 'Otro motivo' && (
                <div className="mt-2">
                  <textarea
                    value={customReason}
                    onChange={(e) => setCustomReason(e.target.value)}
                    placeholder="Escribe el motivo..."
                    rows={2}
                    className="w-full rounded-md border border-gray-300 p-2 text-xs focus:border-rose-500 focus:outline-hidden"
                  />
                </div>
              )}
            </div>

            <div className="mt-6 flex justify-end gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowCancelModal(false)}
              >
                Volver
              </Button>
              <Button
                size="sm"
                className="bg-rose-600 hover:bg-rose-700 text-white"
                onClick={async () => {
                  setShowCancelModal(false);
                  const reason =
                    cancelReason === 'Otro motivo' && customReason.trim()
                      ? customReason.trim()
                      : cancelReason;
                  await updateStatus('cancelado', { motivo: reason });
                }}
              >
                Confirmar Cancelación
              </Button>
            </div>
          </div>
        </div>
      )}

      {statusModal && (
        <StatusChangeModal
          key={`${order.id}-${statusModal.from}-${statusModal.to}`}
          open
          order={order}
          from={statusModal.from}
          to={statusModal.to}
          loading={statusModalLoading}
          error={statusModalError}
          success={statusModalSuccess}
          result={statusModalResult}
          waUrl={
            statusModalSuccess
              ? buildOrderWaUrl(
                  statusModalResult ?? order,
                  statusModalResult?.estado ?? statusModal.to
                )
              : null
          }
          onClose={closeStatusModal}
          onConfirm={handleConfirmStatus}
        />
      )}

      {reverseOrder && (
        <ReverseStatusModal
          key={`${reverseOrder.id}-${reverseOrder.estado}`}
          open
          order={reverseOrder}
          options={reverseOptionsFor(reverseOrder)}
          loading={reverseLoading}
          error={reverseError}
          success={reverseSuccess}
          result={reverseResult}
          waUrl={
            reverseSuccess && reverseResult
              ? buildOrderWaUrl(reverseResult, reverseResult.estado)
              : null
          }
          onClose={closeReverseModal}
          onConfirm={handleConfirmReverse}
        />
      )}
    </div>
  );
}
