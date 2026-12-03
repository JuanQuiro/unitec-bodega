'use client';

import { useState } from 'react';
import Link from 'next/link';
import {
  Order,
  Zone,
  ORDER_STATUSES,
  OrderStatus,
  RepartidorOption,
} from '@/types/bodega';
import {
  formatPrice,
  formatDate,
  formatDateOnly,
  formatRelativeTime,
  isOrderDelayed,
  todayInStoreTZ,
} from '@/utils/format';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { Button } from '@/components/ui/Button/Button';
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
  Search,
  Bike,
  Store,
  Clock,
  CheckCircle2,
  Package,
  XCircle,
  MessageCircle,
  Phone,
  MapPin,
  FileText,
  ChevronRight,
  AlertTriangle,
  User,
  CreditCard,
  Ban,
  Check,
  Calendar,
  AlertCircle,
  ArrowUpDown,
  Undo2,
} from 'lucide-react';

interface OrdersClientProps {
  orders: Order[];
  zones: Zone[];
  storeName?: string;
  storeTasa?: number;
  drivers?: RepartidorOption[];
  unreadByOrder?: Record<string, number>;
}

const CANCEL_REASONS = [
  'Sin existencias / producto agotado',
  'Cliente solicitó cancelar',
  'Dirección fuera de cobertura',
  'Cliente no contesta llamadas ni WhatsApp',
  'Error en el pedido / duplicado',
  'Otro motivo',
];

type PeriodFilter = 'todos' | 'hoy' | 'semana' | 'mes';

export default function OrdersClient({
  orders: initialOrders,
  zones,
  storeName = 'Mi Bodega',
  storeTasa = 0,
  drivers = [],
  unreadByOrder = {},
}: OrdersClientProps) {
  const [orders, setOrders] = useState<Order[]>(initialOrders);
  const [actionError, setActionError] = useState<string | null>(null);
  const [filter, setFilter] = useState<OrderStatus | 'todos'>('todos');
  const [typeFilter, setTypeFilter] = useState<'todos' | 'delivery' | 'retiro'>('todos');
  const [periodFilter, setPeriodFilter] = useState<PeriodFilter>('todos');
  const [prioritizePending, setPrioritizePending] = useState(true);
  const [search, setSearch] = useState('');

  // Modales interactivos
  const [cancelingOrder, setCancelingOrder] = useState<Order | null>(null);
  const [cancelReason, setCancelReason] = useState(CANCEL_REASONS[0]);
  const [customReason, setCustomReason] = useState('');
  const [dispatchOrder, setDispatchOrder] = useState<Order | null>(null);
  const [driverUserId, setDriverUserId] = useState('');
  const [driverName, setDriverName] = useState('');
  const [driverPhone, setDriverPhone] = useState('');
  const [loadingAction, setLoadingAction] = useState<string | null>(null);

  // Cambio de estado con confirmación y reversos
  const [statusModal, setStatusModal] = useState<{
    order: Order;
    from: OrderStatus;
    to: OrderStatus;
  } | null>(null);
  const [statusModalLoading, setStatusModalLoading] = useState(false);
  const [statusModalError, setStatusModalError] = useState<string | null>(null);
  const [statusModalSuccess, setStatusModalSuccess] = useState(false);
  const [statusModalResult, setStatusModalResult] = useState<Order | null>(null);
  const [reverseModal, setReverseModal] = useState<Order | null>(null);
  const [reverseLoading, setReverseLoading] = useState(false);
  const [reverseError, setReverseError] = useState<string | null>(null);
  const [reverseSuccess, setReverseSuccess] = useState(false);
  const [reverseResult, setReverseResult] = useState<Order | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const today = todayInStoreTZ();

  // Conteo por estado para los badges
  const counts = orders.reduce(
    (acc, o) => {
      acc[o.estado] = (acc[o.estado] || 0) + 1;
      return acc;
    },
    {} as Record<OrderStatus, number>
  );

  const isWithinPeriod = (dateStr: string, period: PeriodFilter) => {
    if (period === 'todos') return true;
    const d = new Date(dateStr);
    const now = new Date();
    if (period === 'hoy') {
      return (
        d.getDate() === now.getDate() &&
        d.getMonth() === now.getMonth() &&
        d.getFullYear() === now.getFullYear()
      );
    }
    if (period === 'semana') {
      const diffDays = (now.getTime() - d.getTime()) / (1000 * 3600 * 24);
      return diffDays <= 7;
    }
    if (period === 'mes') {
      return (
        d.getMonth() === now.getMonth() &&
        d.getFullYear() === now.getFullYear()
      );
    }
    return true;
  };

  const filteredOrders = orders
    .filter((o) => {
      if (filter !== 'todos' && o.estado !== filter) return false;
      if (typeFilter !== 'todos') {
        const orderType = o.tipo || 'delivery';
        if (orderType !== typeFilter) return false;
      }
      if (!isWithinPeriod(o.created_at, periodFilter)) return false;

      if (search) {
        const q = search.toLowerCase();
        const numStr = o.numero ? `#${o.numero}` : '';
        return (
          o.cliente_nombre.toLowerCase().includes(q) ||
          o.cliente_telefono.toLowerCase().includes(q) ||
          o.cliente_direccion.toLowerCase().includes(q) ||
          numStr.includes(q)
        );
      }
      return true;
    })
    .sort((a, b) => {
      if (prioritizePending) {
        // Pedidos pendientes demorados y pendientes primero
        const aIsPending = a.estado === 'pendiente' ? 1 : 0;
        const bIsPending = b.estado === 'pendiente' ? 1 : 0;
        if (aIsPending !== bIsPending) return bIsPending - aIsPending;
      }
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });

  const getZoneName = (zoneId: string | null) => {
    if (!zoneId) return null;
    return zones.find((z) => z.id === zoneId)?.nombre ?? null;
  };

  // Transición de estado resolutiva
  const buildOrderWaUrl = (order: Order, status: OrderStatus) =>
    buildStatusWhatsAppUrl({
      phone: order.cliente_telefono,
      clienteNombre: order.cliente_nombre,
      orderNumber: order.numero || order.id.slice(0, 5),
      status,
      storeName,
      tipo: order.tipo || 'delivery',
      repartidorNombre: order.repartidor_nombre,
      repartidorTelefono: order.repartidor_telefono,
      motivo: order.motivo_cancelacion,
    });

  const performStatusTransition = async ({
    orderId,
    newStatus,
    motivo,
    repartidor,
    repartidorUserId,
  }: {
    orderId: string;
    newStatus: OrderStatus;
    motivo?: string;
    repartidor?: { nombre: string; telefono: string };
    repartidorUserId?: string | null;
  }): Promise<{ data: Order | null; error: string | null }> => {
    const supabase = createClient();

    // Estado, stock, asignación y evento se mueven en una sola transacción.
    const { data, error } =
      newStatus === 'en_camino' && repartidorUserId
        ? await supabase.rpc('despachar_pedido', {
            p_order_id: orderId,
            p_user_id: repartidorUserId,
            p_nombre: repartidor?.nombre ?? null,
            p_telefono: repartidor?.telefono ?? null,
          })
        : await supabase.rpc('cambiar_estado_pedido', {
            p_order_id: orderId,
            p_next: newStatus,
            p_motivo: motivo ?? null,
            p_repartidor_nombre: repartidor?.nombre ?? null,
            p_repartidor_telefono: repartidor?.telefono ?? null,
          });

    if (error) return { data: null, error: error.message };

    const updated = data as Order;
    setOrders((prevOrders) =>
      prevOrders.map((o) => (o.id === updated.id ? updated : o))
    );
    return { data: updated, error: null };
  };

  const executeStatusTransition = async (args: {
    orderId: string;
    newStatus: OrderStatus;
    motivo?: string;
    repartidor?: { nombre: string; telefono: string };
    repartidorUserId?: string | null;
  }) => {
    setLoadingAction(args.orderId);
    setActionError(null);
    const result = await performStatusTransition(args);
    if (result.error) {
      setActionError(result.error);
    } else if (result.data) {
      setFlash(
        `Pedido ${
          result.data.numero ? `#${result.data.numero}` : ''
        } actualizado a ${STATUS_LABELS[result.data.estado]}.`
      );
    }
    setLoadingAction(null);
    return result;
  };

  const executeAssign = async ({
    orderId,
    userId,
    nombre,
    telefono,
  }: {
    orderId: string;
    userId: string | null;
    nombre: string;
    telefono: string;
  }) => {
    setLoadingAction(orderId);
    setActionError(null);
    const supabase = createClient();

    const { data, error } = await supabase.rpc('asignar_repartidor', {
      p_order_id: orderId,
      p_user_id: userId,
      p_nombre: nombre || null,
      p_telefono: telefono || null,
    });

    if (error) {
      setActionError(error.message);
      setLoadingAction(null);
      return;
    }

    const updated = data as Order;
    setOrders((prevOrders) =>
      prevOrders.map((o) => (o.id === orderId ? updated : o))
    );
    setFlash(
      `Repartidor actualizado para el pedido ${
        updated.numero ? `#${updated.numero}` : ''
      }.`
    );
    setLoadingAction(null);
  };

  const openStatusModal = (order: Order, to: OrderStatus) => {
    setStatusModal({ order, from: order.estado, to });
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
    const result = await performStatusTransition({
      orderId: statusModal.order.id,
      newStatus: statusModal.to,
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
      `Pedido ${
        result.data?.numero ? `#${result.data.numero}` : ''
      } actualizado a ${STATUS_LABELS[statusModal.to]}.`
    );
  };

  const openReverseModal = (order: Order) => {
    setReverseModal(order);
    setReverseLoading(false);
    setReverseError(null);
    setReverseSuccess(false);
    setReverseResult(null);
  };

  const closeReverseModal = () => {
    setReverseModal(null);
    setReverseLoading(false);
    setReverseError(null);
    setReverseSuccess(false);
    setReverseResult(null);
  };

  const handleConfirmReverse = async (
    target: OrderStatus,
    motivo: string
  ) => {
    if (!reverseModal) return;
    setReverseLoading(true);
    setReverseError(null);
    const supabase = createClient();

    const { data, error } = await supabase.rpc('revertir_estado_pedido', {
      p_order_id: reverseModal.id,
      p_prev: target,
      p_motivo: motivo,
    });

    if (error) {
      setReverseError(error.message);
      setReverseLoading(false);
      return;
    }

    const updated = data as Order;
    setOrders((prevOrders) =>
      prevOrders.map((o) => (o.id === updated.id ? updated : o))
    );
    setReverseResult(updated);
    setReverseSuccess(true);
    setReverseLoading(false);
    setFlash(
      `Pedido ${
        updated.numero ? `#${updated.numero}` : ''
      } revertido a ${STATUS_LABELS[target]}.`
    );
  };

  const openDispatch = (order: Order) => {
    setDispatchOrder(order);
    setDriverUserId(order.repartidor_user_id ?? '');
    setDriverName(order.repartidor_nombre ?? '');
    setDriverPhone(order.repartidor_telefono ?? '');
  };

  const getNextAction = (order: Order) => {
    const isRetiro = order.tipo === 'retiro';

    switch (order.estado) {
      case 'pendiente':
        return {
          nextStatus: 'confirmado' as OrderStatus,
          label: 'Aceptar y Confirmar',
          icon: Check,
          colorClass: 'bg-sky-600 hover:bg-sky-700 text-white shadow-xs',
        };
      case 'confirmado':
        return {
          nextStatus: 'preparando' as OrderStatus,
          label: 'Empezar a Preparar',
          icon: Package,
          colorClass: 'bg-purple-600 hover:bg-purple-700 text-white shadow-xs',
        };
      case 'preparando':
        if (isRetiro) {
          return {
            nextStatus: 'listo' as OrderStatus,
            label: 'Marcar Listo para Retiro',
            icon: Store,
            colorClass: 'bg-teal-600 hover:bg-teal-700 text-white shadow-xs',
          };
        }
        return {
          nextStatus: 'en_camino' as OrderStatus,
          label: 'Despachar (En camino)',
          icon: Bike,
          colorClass: 'bg-orange-600 hover:bg-orange-700 text-white shadow-xs',
          requiresDispatchModal: true,
        };
      case 'listo':
        return {
          nextStatus: 'entregado' as OrderStatus,
          label: 'Entregar en Mostrador',
          icon: CheckCircle2,
          colorClass: 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs',
        };
      case 'en_camino':
        return {
          nextStatus: 'entregado' as OrderStatus,
          label: 'Confirmar Entrega',
          icon: CheckCircle2,
          colorClass: 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs',
        };
      default:
        return null;
    }
  };

  const getSteps = (order: Order) => {
    const isRetiro = order.tipo === 'retiro';
    if (isRetiro) {
      return [
        { key: 'pendiente', label: 'Pendiente' },
        { key: 'confirmado', label: 'Confirmado' },
        { key: 'preparando', label: 'Preparando' },
        { key: 'listo', label: 'Listo para retiro' },
        { key: 'entregado', label: 'Entregado' },
      ];
    }
    return [
      { key: 'pendiente', label: 'Pendiente' },
      { key: 'confirmado', label: 'Confirmado' },
      { key: 'preparando', label: 'Preparando' },
      { key: 'en_camino', label: 'En camino' },
      { key: 'entregado', label: 'Entregado' },
    ];
  };

  const getStepIndex = (order: Order, steps: { key: string }[]) => {
    if (order.estado === 'cancelado') return -1;
    return steps.findIndex((s) => s.key === order.estado);
  };

  const handleConfirmCancel = async () => {
    if (!cancelingOrder) return;
    const finalReason =
      cancelReason === 'Otro motivo' && customReason.trim()
        ? customReason.trim()
        : cancelReason;

    await executeStatusTransition({
      orderId: cancelingOrder.id,
      newStatus: 'cancelado',
      motivo: finalReason,
    });
    setCancelingOrder(null);
    setCustomReason('');
  };

  const handleConfirmDispatch = async () => {
    if (!dispatchOrder) return;

    const repartidor = driverName.trim()
      ? { nombre: driverName.trim(), telefono: driverPhone.trim() }
      : undefined;

    if (dispatchOrder.estado === 'en_camino') {
      await executeAssign({
        orderId: dispatchOrder.id,
        userId: driverUserId || null,
        nombre: driverName.trim(),
        telefono: driverPhone.trim(),
      });
    } else {
      await executeStatusTransition({
        orderId: dispatchOrder.id,
        newStatus: 'en_camino',
        repartidor,
        repartidorUserId: driverUserId || null,
      });
    }

    setDispatchOrder(null);
    setDriverUserId('');
    setDriverName('');
    setDriverPhone('');
  };

  return (
    <div className="space-y-6">
      {flash && (
        <div className="flex items-start justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900 shadow-2xs">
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

      {/* Cabecera y estadísticas rápidas */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-gray-900">
            Pedidos
          </h2>
          <p className="text-sm text-gray-600">
            Control de pedidos, despacho paso a paso y atención rápida por WhatsApp.
          </p>
        </div>

        {/* Resumen numérico */}
        <div className="flex items-center gap-2">
          <div className="rounded-lg border bg-white px-3 py-1.5 shadow-2xs">
            <span className="text-xs text-gray-600 font-medium">Por atender</span>
            <p className="text-lg font-bold text-amber-700">
              {(counts.pendiente || 0) + (counts.confirmado || 0)}
            </p>
          </div>
          <div className="rounded-lg border bg-white px-3 py-1.5 shadow-2xs">
            <span className="text-xs text-gray-600 font-medium">En preparación/ruta</span>
            <p className="text-lg font-bold text-sky-700">
              {(counts.preparando || 0) + (counts.en_camino || 0) + (counts.listo || 0)}
            </p>
          </div>
          <div className="rounded-lg border bg-white px-3 py-1.5 shadow-2xs">
            <span className="text-xs text-gray-600 font-medium">Completados</span>
            <p className="text-lg font-bold text-emerald-700">
              {counts.entregado || 0}
            </p>
          </div>
        </div>
      </div>

      {actionError && (
        <div className="flex items-start justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
          <span>{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="text-xs font-semibold underline"
          >
            Cerrar
          </button>
        </div>
      )}

      {/* Buscador, Filtro por Período y Modalidad */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative w-full lg:max-w-md">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-gray-500" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por cliente, teléfono, # o dirección..."
            className="h-10 w-full rounded-md border border-gray-300 bg-white pl-9 pr-3 text-sm text-gray-900 placeholder:text-gray-500 focus:border-green-600 focus:outline-hidden focus:ring-1 focus:ring-green-600"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Filtro por Fecha / Período */}
          <div className="inline-flex rounded-lg border border-gray-200 bg-gray-100 p-1">
            {(
              [
                { id: 'todos', label: 'Todo' },
                { id: 'hoy', label: 'Hoy' },
                { id: 'semana', label: '7 días' },
                { id: 'mes', label: 'Este mes' },
              ] as const
            ).map((p) => (
              <button
                key={p.id}
                onClick={() => setPeriodFilter(p.id)}
                className={cn(
                  'rounded-md px-2.5 py-1 text-xs font-semibold transition-colors',
                  periodFilter === p.id
                    ? 'bg-white text-gray-900 shadow-2xs'
                    : 'text-gray-600 hover:text-gray-900'
                )}
              >
                {p.label}
              </button>
            ))}
          </div>

          {/* Filtro Canal: Delivery vs Retiro */}
          <div className="inline-flex rounded-lg border border-gray-200 bg-gray-100 p-1">
            <button
              onClick={() => setTypeFilter('todos')}
              className={cn(
                'rounded-md px-2.5 py-1 text-xs font-semibold transition-colors',
                typeFilter === 'todos'
                  ? 'bg-white text-gray-900 shadow-2xs'
                  : 'text-gray-600 hover:text-gray-900'
              )}
            >
              Todos
            </button>
            <button
              onClick={() => setTypeFilter('delivery')}
              className={cn(
                'inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors',
                typeFilter === 'delivery'
                  ? 'bg-white text-gray-900 shadow-2xs'
                  : 'text-gray-600 hover:text-gray-900'
              )}
            >
              <Bike className="h-3.5 w-3.5" />
              Delivery
            </button>
            <button
              onClick={() => setTypeFilter('retiro')}
              className={cn(
                'inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors',
                typeFilter === 'retiro'
                  ? 'bg-white text-gray-900 shadow-2xs'
                  : 'text-gray-600 hover:text-gray-900'
              )}
            >
              <Store className="h-3.5 w-3.5" />
              Retiro
            </button>
          </div>

          {/* Botón de orden / priorizar pendientes */}
          <button
            onClick={() => setPrioritizePending(!prioritizePending)}
            title="Alternar entre ver pedidos pendientes primero o cronológico estricto"
            className={cn(
              'inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors',
              prioritizePending
                ? 'border-amber-300 bg-amber-50 text-amber-900 font-semibold'
                : 'border-gray-200 bg-white text-gray-600 hover:bg-gray-50'
            )}
          >
            <ArrowUpDown className="h-3 w-3" />
            {prioritizePending ? 'Pendientes primero' : 'Más recientes'}
          </button>
        </div>
      </div>

      {/* Filtros de Estado con Contador */}
      <div className="flex flex-wrap gap-2">
        <button
          onClick={() => setFilter('todos')}
          className={cn(
            'inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors',
            filter === 'todos'
              ? 'border-gray-900 bg-gray-900 text-white font-bold'
              : 'border-gray-300 bg-white text-gray-700 hover:border-gray-400'
          )}
        >
          Todos
          <span
            className={cn(
              'ml-1 rounded-full px-1.5 py-0.2 text-[10px] font-bold',
              filter === 'todos' ? 'bg-gray-800 text-gray-100' : 'bg-gray-100 text-gray-700'
            )}
          >
            {orders.length}
          </span>
        </button>

        {ORDER_STATUSES.map((status) => {
          const count = counts[status] || 0;
          const isActive = filter === status;
          const isPendingHighlight = status === 'pendiente' && count > 0;

          return (
            <button
              key={status}
              onClick={() => setFilter(status)}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors',
                isActive
                  ? 'border-green-700 bg-green-700 text-white font-bold'
                  : isPendingHighlight
                  ? 'border-amber-400 bg-amber-50 text-amber-950 font-semibold hover:bg-amber-100'
                  : 'border-gray-300 bg-white text-gray-700 hover:border-gray-400'
              )}
            >
              {status === 'listo'
                ? 'Listos para retiro'
                : status.charAt(0).toUpperCase() + status.slice(1).replace('_', ' ')}
              <span
                className={cn(
                  'rounded-full px-1.5 py-0.2 text-[10px] font-bold',
                  isActive
                    ? 'bg-green-800 text-white'
                    : isPendingHighlight
                    ? 'bg-amber-200 text-amber-950 font-extrabold'
                    : 'bg-gray-100 text-gray-700'
                )}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Lista de Pedidos */}
      {filteredOrders.length === 0 ? (
        <div className="rounded-xl border border-dashed border-gray-300 bg-white py-14 text-center">
          <Package className="mx-auto h-12 w-12 text-gray-400" />
          <h3 className="mt-2 text-sm font-semibold text-gray-900">
            No se encontraron pedidos
          </h3>
          <p className="mt-1 text-sm text-gray-600">
            {search || periodFilter !== 'todos' || filter !== 'todos'
              ? 'Intenta limpiar los filtros o buscar con otro término.'
              : 'Los nuevos pedidos aparecerán aquí automáticamente.'}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredOrders.map((order) => {
            const isRetiro = order.tipo === 'retiro';
            const isMostrador = order.origen === 'mostrador';
            const hasPhone = order.cliente_telefono.replace(/\D/g, '').length >= 6;
            const action = getNextAction(order);
            const steps = getSteps(order);
            const currentStepIdx = getStepIndex(order, steps);
            const orderNum = order.numero ? `#${order.numero}` : `#${order.id.slice(0, 5)}`;
            const zoneName = getZoneName(order.zone_id);

            // Cálculos precisos de subtotal víveres vs delivery
            const itemsSubtotal = order.items.reduce((s, i) => s + (i.subtotal || 0), 0);
            const deliveryFee = Math.max(0, order.total - itemsSubtotal);

            // Detección de pedido demorado (+25 min en pendiente)
            const isDelayed = order.estado === 'pendiente' && isOrderDelayed(order.created_at, 25);

            // Detección de datos de prueba
            const isDummyData =
              !isMostrador &&
              (order.cliente_nombre.trim().length <= 1 ||
                order.cliente_telefono.trim().length <= 1);

            const waStatusUrl = buildStatusWhatsAppUrl({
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

            return (
              <div
                key={order.id}
                className={cn(
                  'relative rounded-xl border bg-white p-5 shadow-xs transition-shadow hover:shadow-md',
                  isDelayed && 'border-rose-400 ring-2 ring-rose-200/60',
                  order.estado === 'pendiente' && !isDelayed && 'border-amber-300 ring-2 ring-amber-100',
                  order.estado === 'cancelado' && 'border-gray-200 bg-gray-50/70 opacity-90'
                )}
              >
                {/* Cabecera de la Tarjeta */}
                <div className="flex flex-col gap-3 pb-3 border-b border-gray-100 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex flex-wrap items-center gap-2">
                    {/* Número de pedido */}
                    <span className="font-mono text-sm font-bold bg-gray-900 text-white px-2.5 py-0.5 rounded-md">
                      {orderNum}
                    </span>

                    {/* Badge Canal: Mostrador, Delivery o Retiro */}
                    {isMostrador ? (
                      <span className="inline-flex items-center gap-1 rounded-md bg-emerald-100 border border-emerald-200 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
                        <Store className="h-3 w-3" />
                        Mostrador
                      </span>
                    ) : isRetiro ? (
                      <span className="inline-flex items-center gap-1 rounded-md bg-purple-100 border border-purple-200 px-2.5 py-0.5 text-xs font-semibold text-purple-800">
                        <Store className="h-3 w-3" />
                        Retiro en Tienda
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-md bg-blue-100 border border-blue-200 px-2.5 py-0.5 text-xs font-semibold text-blue-800">
                        <Bike className="h-3 w-3" />
                        Delivery {zoneName ? `· ${zoneName}` : ''}
                      </span>
                    )}

                    {/* Método de pago */}
                    <span className="inline-flex items-center gap-1 rounded-md bg-gray-100 border border-gray-200 px-2.5 py-0.5 text-xs font-medium text-gray-800">
                      <CreditCard className="h-3 w-3 text-gray-600" />
                      {metodoLabel(order.metodo_pago)}
                      {order.pago_anticipado && (
                        <span className="ml-1 text-emerald-700 font-bold">✓ Pagado</span>
                      )}
                    </span>

                    {order.metodo_pago === 'fiado' && order.fiado_vencimiento && (
                      <span
                        className={cn(
                          'inline-flex items-center gap-1 rounded-md border px-2.5 py-0.5 text-xs font-medium',
                          order.fiado_vencimiento < today
                            ? 'border-rose-200 bg-rose-50 text-rose-700'
                            : 'border-amber-200 bg-amber-50 text-amber-800',
                        )}
                      >
                        Vence {formatDateOnly(order.fiado_vencimiento)}
                      </span>
                    )}

                    {/* Mensajes sin leer del cliente */}
                    {(unreadByOrder[order.id] || 0) > 0 && (
                      <span className="inline-flex items-center gap-1 rounded-md border border-emerald-300 bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-800">
                        <MessageCircle className="h-3 w-3" />
                        {unreadByOrder[order.id]}{' '}
                        {unreadByOrder[order.id] === 1 ? 'mensaje' : 'mensajes'}
                      </span>
                    )}

                    {/* Aviso si es dato de prueba */}
                    {isDummyData && (
                      <span className="inline-flex items-center gap-1 rounded-md bg-gray-200 text-gray-600 px-2 py-0.5 text-[10px] font-semibold">
                        Dato de prueba
                      </span>
                    )}

                    {/* Alerta de Pedido Atrasado */}
                    {isDelayed && (
                      <span className="inline-flex items-center gap-1 rounded-md bg-rose-100 border border-rose-300 px-2 py-0.5 text-xs font-bold text-rose-800 animate-pulse">
                        <AlertCircle className="h-3.5 w-3.5 text-rose-600" />
                        Demorado (+25 min)
                      </span>
                    )}
                  </div>

                  {/* Estado y Fecha con Alto Contraste y Formato Relativo */}
                  <div className="flex items-center gap-3">
                    <StatusBadge status={order.estado} />
                    <div className="text-right">
                      <span className="inline-flex items-center gap-1 text-xs font-bold text-gray-800">
                        <Clock className="h-3 w-3 text-gray-500" />
                        {formatRelativeTime(order.created_at)}
                      </span>
                      <p className="text-[11px] text-gray-600">
                        {formatDate(order.created_at)}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Stepper Visual (Paso a Paso del Pedido) */}
                {order.estado !== 'cancelado' && (
                  <div className="py-3.5 border-b border-gray-100">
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
                                  'flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold transition-all',
                                  isCompleted
                                    ? 'bg-green-600 text-white'
                                    : isCurrent
                                    ? 'bg-green-600 text-white ring-4 ring-green-100 font-extrabold'
                                    : 'bg-gray-100 text-gray-500 border border-gray-300'
                                )}
                              >
                                {isCompleted ? (
                                  <Check className="h-4 w-4" />
                                ) : (
                                  <span>{idx + 1}</span>
                                )}
                              </div>
                              <span
                                className={cn(
                                  'mt-1 text-[11px] text-center font-medium max-w-[80px]',
                                  isCurrent
                                    ? 'text-gray-900 font-bold'
                                    : isCompleted
                                    ? 'text-gray-700'
                                    : 'text-gray-500'
                                )}
                              >
                                {step.label}
                              </span>
                            </div>

                            {idx < steps.length - 1 && (
                              <div
                                className={cn(
                                  'mx-2 h-0.5 flex-1 mb-5 transition-colors',
                                  idx < currentStepIdx ? 'bg-green-600' : 'bg-gray-200'
                                )}
                              />
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Banner de Cancelación */}
                {order.estado === 'cancelado' && (
                  <div className="my-3 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900">
                    <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600" />
                    <div>
                      <p className="font-semibold">Pedido Cancelado</p>
                      <p className="mt-0.5 text-rose-800">
                        {order.motivo_cancelacion
                          ? `Motivo: ${order.motivo_cancelacion}`
                          : 'No se especificó un motivo.'}
                      </p>
                    </div>
                  </div>
                )}

                {/* Contenido: Cliente y Productos con desglose claro */}
                <div className="grid grid-cols-1 gap-4 py-4 md:grid-cols-2">
                  {/* Datos del Cliente y Botones Operativos Rápidos */}
                  <div className="space-y-2.5 text-sm">
                    <div className="flex items-center gap-2">
                      <User className="h-4 w-4 text-gray-600" />
                      <Link
                        href={`/panel/pedidos/${order.id}`}
                        className="font-bold text-gray-900 hover:text-green-700 hover:underline"
                      >
                        {order.cliente_nombre}
                      </Link>
                    </div>

                    {/* Teléfono con botones directos de acción: Llamar y WhatsApp */}
                    {hasPhone ? (
                      <div className="flex items-center gap-2">
                        <Phone className="h-4 w-4 text-gray-600" />
                        <a
                          href={`tel:${order.cliente_telefono}`}
                          className="font-mono text-xs font-semibold text-gray-800 hover:underline hover:text-green-700"
                        >
                          {order.cliente_telefono}
                        </a>

                        <div className="inline-flex items-center gap-1 ml-1">
                          <a
                            href={`tel:${order.cliente_telefono}`}
                            className="rounded-md border border-gray-200 bg-gray-50 px-2 py-0.5 text-[11px] font-medium text-gray-700 hover:bg-gray-100 transition-colors"
                            title="Llamar al cliente"
                          >
                            Llamar
                          </a>
                          <a
                            href={`https://wa.me/${normalizeVePhone(order.cliente_telefono)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 rounded-md border border-green-200 bg-green-50 px-2 py-0.5 text-[11px] font-semibold text-green-700 hover:bg-green-100 transition-colors"
                            title="Abrir chat en WhatsApp"
                          >
                            <MessageCircle className="h-3 w-3 text-green-600" />
                            Chat
                          </a>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2 text-xs text-gray-500">
                        <Phone className="h-4 w-4 text-gray-400" />
                        Sin teléfono (venta en mostrador)
                      </div>
                    )}

                    {!isRetiro && !isMostrador && (
                      <div className="flex items-start gap-2 text-gray-700">
                        <MapPin className="h-4 w-4 text-gray-600 shrink-0 mt-0.5" />
                        <div>
                          <p className="text-xs text-gray-800">{order.cliente_direccion}</p>
                          {zoneName && (
                            <span className="text-[11px] font-semibold text-blue-700">
                              Zona: {zoneName}
                            </span>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Repartidor si está en camino */}
                    {order.repartidor_nombre && (
                      <div className="mt-2 inline-flex items-center gap-1.5 rounded-md bg-orange-50 border border-orange-200 px-2.5 py-1 text-xs text-orange-900">
                        <Bike className="h-3.5 w-3.5 text-orange-600" />
                        <span>
                          Repartidor: <strong>{order.repartidor_nombre}</strong>
                          {order.repartidor_telefono && ` (${order.repartidor_telefono})`}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Resumen de Productos con PRECIO UNITARIO y DESGLOSE DE DELIVERY */}
                  <div>
                    <div className="rounded-lg bg-gray-50 border border-gray-200 p-3 text-xs">
                      {/* Líneas de productos con precio unitario */}
                      <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                        {order.items.map((item, idx) => (
                          <div
                            key={idx}
                            className="flex items-center justify-between text-gray-800"
                          >
                            <span className="truncate pr-2">
                              <strong className="text-gray-900 font-bold mr-1">
                                {item.cantidad}x
                              </strong>
                              {item.nombre}
                              <span className="ml-1.5 font-normal text-gray-600">
                                (@ {formatPrice(item.precio)})
                              </span>
                            </span>
                            <span className="font-mono font-semibold text-gray-900 shrink-0">
                              {formatPrice(item.subtotal)}
                            </span>
                          </div>
                        ))}
                      </div>

                      {/* Desglose de Subtotal y Delivery explícito */}
                      <div className="mt-2.5 pt-2 border-t border-gray-200 space-y-1">
                        {/* Subtotal de víveres */}
                        <div className="flex justify-between text-gray-600 text-[11px]">
                          <span>Subtotal productos</span>
                          <span className="font-mono">{formatPrice(itemsSubtotal)}</span>
                        </div>

                        {/* Línea explicativa de Delivery (Resuelve el Punto 1 del reporte) */}
                        {!isRetiro && deliveryFee > 0 && (
                          <div className="flex justify-between text-blue-700 font-medium text-[11px]">
                            <span>Delivery {zoneName ? `(${zoneName})` : ''}</span>
                            <span className="font-mono font-bold">+{formatPrice(deliveryFee)}</span>
                          </div>
                        )}

                        {/* Total Final en Bs y USD */}
                        <div className="pt-1.5 border-t border-gray-300 flex items-baseline justify-between font-bold text-gray-900">
                          <span className="text-sm">Total</span>
                          <div className="text-right">
                            <span className="text-base text-gray-900 font-extrabold">
                              {formatPrice(order.total)}
                            </span>
                            {storeTasa > 0 && (
                              <p className="text-[11px] font-semibold text-gray-600">
                                ~ ${(order.total / storeTasa).toFixed(2)} USD{' '}
                                <span className="font-normal text-[10px]">
                                  (Tasa: {storeTasa} Bs/$)
                                </span>
                              </p>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Notas del cliente */}
                    {order.notas && (
                      <div className="mt-2 flex items-start gap-1.5 rounded-md bg-amber-50 border border-amber-300 p-2 text-xs text-amber-950">
                        <FileText className="h-3.5 w-3.5 text-amber-700 shrink-0 mt-0.5" />
                        <div>
                          <strong>Nota del cliente:</strong> {order.notas}
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Barra de Acciones Resolutivas */}
                <div className="mt-2 pt-3 border-t border-gray-100 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    {/* Botón de acción principal del siguiente estado */}
                    {action && (
                      <Button
                        size="sm"
                        disabled={loadingAction === order.id}
                        className={cn('inline-flex items-center gap-1.5 font-bold', action.colorClass)}
                        onClick={() => {
                          if (action.requiresDispatchModal) {
                            openDispatch(order);
                          } else {
                            openStatusModal(order, action.nextStatus);
                          }
                        }}
                      >
                        <action.icon className="h-4 w-4" />
                        {action.label}
                      </Button>
                    )}

                    {/* Revertir estado (solo si hay un paso anterior válido) */}
                    {reverseOptionsFor(order).length > 0 && (
                      <button
                        type="button"
                        disabled={loadingAction === order.id}
                        onClick={() => openReverseModal(order)}
                        className="inline-flex items-center gap-1.5 rounded-md border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-50 transition-colors shadow-2xs"
                        title="Volver a un estado anterior con motivo"
                      >
                        <Undo2 className="h-3.5 w-3.5" />
                        {order.estado === 'cancelado'
                          ? 'Reactivar pedido'
                          : 'Revertir estado'}
                      </button>
                    )}

                    {/* Reasignar repartidor en camino */}
                    {order.estado === 'en_camino' && order.tipo !== 'retiro' && (
                      <button
                        type="button"
                        disabled={loadingAction === order.id}
                        onClick={() => openDispatch(order)}
                        className="inline-flex items-center gap-1.5 rounded-md border border-orange-300 bg-orange-50 px-3 py-1.5 text-xs font-bold text-orange-800 hover:bg-orange-100 transition-colors shadow-2xs"
                      >
                        <Bike className="h-3.5 w-3.5" />
                        {order.repartidor_nombre
                          ? 'Cambiar repartidor'
                          : 'Asignar repartidor'}
                      </button>
                    )}

                    {/* Botón rápido de Notificar por WhatsApp */}
                    <a
                      href={waStatusUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-md border border-green-300 bg-green-50 px-3 py-1.5 text-xs font-bold text-green-800 hover:bg-green-100 hover:border-green-400 transition-colors shadow-2xs"
                      title="Enviar mensaje de estado al WhatsApp del cliente"
                    >
                      <MessageCircle className="h-3.5 w-3.5 text-green-600" />
                      Notificar por WhatsApp
                    </a>

                    {/* Ver Detalle / Cobro */}
                    <Link
                      href={`/panel/pedidos/${order.id}`}
                      className="inline-flex items-center gap-1 rounded-md border border-gray-300 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 transition-colors shadow-2xs"
                    >
                      Ver detalle
                      <ChevronRight className="h-3.5 w-3.5 text-gray-500" />
                    </Link>
                  </div>

                  {/* Botón Cancelar (solo si está activo) */}
                  {order.estado !== 'cancelado' && order.estado !== 'entregado' && (
                    <button
                      type="button"
                      disabled={loadingAction === order.id}
                      onClick={() => {
                        setCancelingOrder(order);
                        setCancelReason(CANCEL_REASONS[0]);
                        setCustomReason('');
                      }}
                      className="inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 transition-colors"
                    >
                      <Ban className="h-3.5 w-3.5" />
                      Cancelar pedido
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal Despachar con Repartidor */}
      {dispatchOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between pb-3 border-b border-gray-200">
              <h3 className="text-lg font-bold text-gray-900 flex items-center gap-2">
                <Bike className="h-5 w-5 text-orange-600" />
                {dispatchOrder.estado === 'en_camino'
                  ? 'Asignar Repartidor'
                  : 'Despachar Pedido'}{' '}
                {dispatchOrder.numero ? `#${dispatchOrder.numero}` : ''}
              </h3>
              <button
                onClick={() => setDispatchOrder(null)}
                className="rounded-full p-1 text-gray-400 hover:bg-gray-100"
              >
                <XCircle className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 space-y-3">
              <p className="text-xs text-gray-700">
                {dispatchOrder.estado === 'en_camino' ? (
                  <>
                    El pedido ya está <strong>En camino</strong>. Podés cambiar el
                    repartidor asignado sin alterar el estado.
                  </>
                ) : (
                  <>
                    El pedido pasará al estado <strong>En camino</strong>. Asigná
                    un repartidor del equipo para que lo vea en su panel.
                  </>
                )}
              </p>

              {drivers.length > 0 ? (
                <div>
                  <label className="block text-xs font-semibold text-gray-700">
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
                    className="mt-1 h-9 w-full rounded-md border border-gray-300 px-2 text-sm text-gray-900 focus:border-green-600 focus:outline-hidden"
                  >
                    <option value="">Sin asignar (solo datos manuales)</option>
                    {drivers.map((d) => (
                      <option key={d.user_id} value={d.user_id}>
                        {d.nombre}
                        {d.telefono ? ` · ${d.telefono}` : ''}
                      </option>
                    ))}
                  </select>
                  <p className="mt-1 text-[10px] text-gray-500">
                    El repartidor solo verá esta entrega y podrá confirmarla.
                  </p>
                </div>
              ) : (
                <p className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-[11px] text-amber-900">
                  Todavía no hay repartidores en el equipo.{' '}
                  <Link href="/panel/equipo" className="font-semibold underline">
                    Invitá uno desde Equipo
                  </Link>{' '}
                  para asignarle la entrega.
                </p>
              )}

              <div>
                <label className="block text-xs font-semibold text-gray-700">
                  Nombre del repartidor (opcional)
                </label>
                <input
                  type="text"
                  value={driverName}
                  onChange={(e) => setDriverName(e.target.value)}
                  placeholder="Ej: Manuel González"
                  className="mt-1 h-9 w-full rounded-md border border-gray-300 px-3 text-sm text-gray-900 focus:border-green-600 focus:outline-hidden"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700">
                  Teléfono del repartidor (opcional)
                </label>
                <input
                  type="tel"
                  value={driverPhone}
                  onChange={(e) => setDriverPhone(e.target.value)}
                  placeholder="Ej: 04121234567"
                  className="mt-1 h-9 w-full rounded-md border border-gray-300 px-3 text-sm text-gray-900 focus:border-green-600 focus:outline-hidden"
                />
              </div>
            </div>

            <div className="mt-6 flex justify-end gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setDispatchOrder(null)}
              >
                Volver
              </Button>
              <Button
                size="sm"
                className="bg-orange-600 hover:bg-orange-700 text-white font-bold"
                onClick={handleConfirmDispatch}
                disabled={loadingAction === dispatchOrder.id}
              >
                {dispatchOrder.estado === 'en_camino'
                  ? 'Guardar Repartidor'
                  : 'Confirmar y Despachar'}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Cancelar con Motivo */}
      {cancelingOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between pb-3 border-b border-gray-200">
              <h3 className="text-lg font-bold text-gray-900 flex items-center gap-2">
                <AlertTriangle className="h-5 w-5 text-rose-600" />
                Cancelar Pedido {cancelingOrder.numero ? `#${cancelingOrder.numero}` : ''}
              </h3>
              <button
                onClick={() => setCancelingOrder(null)}
                className="rounded-full p-1 text-gray-400 hover:bg-gray-100"
              >
                <XCircle className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 space-y-3">
              <p className="text-xs text-gray-700">
                Selecciona la razón de cancelación para mantener el registro contable y notificar correctamente:
              </p>

              <div className="space-y-1.5">
                {CANCEL_REASONS.map((reason) => (
                  <label
                    key={reason}
                    className="flex items-center gap-2 text-xs text-gray-800 cursor-pointer rounded-md p-1.5 hover:bg-gray-100"
                  >
                    <input
                      type="radio"
                      name="cancel_reason"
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
                    placeholder="Escribe el motivo de la cancelación..."
                    rows={2}
                    className="w-full rounded-md border border-gray-300 p-2 text-xs text-gray-900 focus:border-rose-500 focus:outline-hidden"
                  />
                </div>
              )}
            </div>

            <div className="mt-6 flex justify-end gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setCancelingOrder(null)}
              >
                No cancelar
              </Button>
              <Button
                size="sm"
                className="bg-rose-600 hover:bg-rose-700 text-white font-bold"
                onClick={handleConfirmCancel}
              >
                Confirmar Cancelación
              </Button>
            </div>
          </div>
        </div>
      )}

      {statusModal && (
        <StatusChangeModal
          key={`${statusModal.order.id}-${statusModal.from}-${statusModal.to}`}
          open
          order={statusModal.order}
          from={statusModal.from}
          to={statusModal.to}
          loading={statusModalLoading}
          error={statusModalError}
          success={statusModalSuccess}
          result={statusModalResult}
          waUrl={
            statusModalSuccess
              ? buildOrderWaUrl(
                  statusModalResult ?? statusModal.order,
                  statusModalResult?.estado ?? statusModal.to
                )
              : null
          }
          onClose={closeStatusModal}
          onConfirm={handleConfirmStatus}
        />
      )}

      {reverseModal && (
        <ReverseStatusModal
          key={`${reverseModal.id}-${reverseModal.estado}`}
          open
          order={reverseModal}
          options={reverseOptionsFor(reverseModal)}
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
