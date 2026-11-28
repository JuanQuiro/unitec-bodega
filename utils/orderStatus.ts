import type { Order, OrderStatus } from '@/types/bodega';

/**
 * Estados en los que el pedido ya comprometió stock.
 * Al entrar en uno de ellos se descuenta; al salir, se devuelve.
 */
export const COMMITTED_STATUSES: OrderStatus[] = [
  'confirmado',
  'preparando',
  'listo',
  'en_camino',
  'entregado',
];

export const STATUS_LABELS: Record<OrderStatus, string> = {
  pendiente: 'Pendiente',
  confirmado: 'Confirmado',
  preparando: 'Preparando',
  listo: 'Listo para retiro',
  en_camino: 'En camino',
  entregado: 'Entregado',
  cancelado: 'Cancelado',
};

export type StockImpact = 'none' | 'commit' | 'restore';

export function stockImpact(from: OrderStatus, to: OrderStatus): StockImpact {
  const wasCommitted = COMMITTED_STATUSES.includes(from);
  const willBeCommitted = COMMITTED_STATUSES.includes(to);
  if (!wasCommitted && willBeCommitted) return 'commit';
  if (wasCommitted && !willBeCommitted) return 'restore';
  return 'none';
}

export function stockImpactText(impact: StockImpact): string {
  switch (impact) {
    case 'commit':
      return 'Se descontará del inventario el stock de los productos del pedido.';
    case 'restore':
      return 'Se devolverá al inventario el stock de los productos del pedido.';
    default:
      return 'No se mueve el inventario.';
  }
}

export function stockImpactDoneText(impact: StockImpact): string {
  switch (impact) {
    case 'commit':
      return 'Se descontó el stock de los productos del pedido.';
    case 'restore':
      return 'Se devolvió el stock de los productos del pedido.';
    default:
      return 'No se movió el inventario.';
  }
}

/**
 * Reversos permitidos por estado actual. El servidor valida exactamente
 * esta misma matriz en `revertir_estado_pedido`.
 */
export function reverseOptionsFor(order: Order): OrderStatus[] {
  const isRetiro = (order.tipo || 'delivery') === 'retiro';

  switch (order.estado) {
    case 'confirmado':
      return ['pendiente'];
    case 'preparando':
      return ['confirmado', 'pendiente'];
    case 'listo':
      return ['preparando', 'confirmado', 'pendiente'];
    case 'en_camino':
      return ['preparando', 'confirmado', 'pendiente'];
    case 'entregado':
      return isRetiro
        ? ['listo', 'preparando', 'confirmado', 'pendiente']
        : ['en_camino', 'preparando', 'confirmado', 'pendiente'];
    case 'cancelado':
      return ['pendiente'];
    default:
      return [];
  }
}

export function reverseImpactNotes(
  order: Order,
  target: OrderStatus
): string[] {
  const notes: string[] = [
    stockImpactText(stockImpact(order.estado, target)),
  ];

  if (order.estado === 'cancelado') {
    notes.push(
      'Se limpia el motivo de cancelación y el pedido vuelve al flujo normal.'
    );
  }

  if (target === 'pendiente' && order.estado !== 'cancelado') {
    notes.push('El pedido vuelve al inicio del flujo.');
  }

  if (
    order.repartidor_user_id &&
    target !== 'en_camino' &&
    target !== 'entregado'
  ) {
    notes.push('El repartidor asignado quedará desasignado.');
  }

  if (target === 'en_camino' && order.estado === 'entregado') {
    notes.push('El repartidor asignado se mantiene.');
  }

  return notes;
}
