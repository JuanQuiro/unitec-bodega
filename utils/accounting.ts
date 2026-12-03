import { PAYMENT_METHODS } from '@/types/bodega';
import { todayInStoreTZ } from './format';

export const toNum = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

export const round2 = (v: number): number => Math.round(v * 100) / 100;

// Normaliza métodos libres al catálogo canónico (patrón cocolu).
export function normalizeMethod(raw: unknown): string {
  const m = String(raw || 'efectivo').toLowerCase().trim();
  if ((PAYMENT_METHODS as readonly string[]).includes(m)) return m;
  if (m.startsWith('pago_movil')) return 'pago_movil';
  return 'efectivo';
}

// Reglas de moneda por método (patrón cocolu): hay métodos que solo
// mueven USD, otros solo Bs., y efectivo acepta ambas.
export const USD_ONLY_METHODS = ['zelle', 'paypal', 'binance', 'usdt'];
export const VES_ONLY_METHODS = [
  'efectivo_bs',
  'pago_movil',
  'transferencia',
  'tarjeta',
];

export function monedasForMethod(metodo: string): ('VES' | 'USD')[] {
  const m = normalizeMethod(metodo);
  if (USD_ONLY_METHODS.includes(m)) return ['USD'];
  if (VES_ONLY_METHODS.includes(m)) return ['VES'];
  return ['VES', 'USD'];
}

// Convierte montos VES a su equivalente USD con la tasa del día.
export function usdEq(monto: number, moneda: string, tasaBcv: number): number {
  if (moneda === 'USD') return toNum(monto);
  return tasaBcv > 0 ? toNum(monto) / tasaBcv : 0;
}

// Convierte un monto a bolívares con la tasa del día (los totales de pedidos
// están en Bs.). Es la unidad base de los KPIs y del arqueo.
export function vesEq(monto: number, moneda: string, tasaBcv: number): number {
  if (moneda === 'USD') return toNum(monto) * toNum(tasaBcv);
  return toNum(monto);
}

export interface ArqueoRow {
  metodo: string;
  count: number;
  total: number;
  usdEq: number;
}

export interface OrderLike {
  id?: string;
  total: number;
  estado: string;
  metodo_pago: string;
  tasa_bcv: number;
  pago_anticipado?: boolean;
  origen?: string;
}

// Una venta es caja cuando ya se entregó, se cobró anticipado o es de mostrador.
function isCollectedOrder(o: OrderLike): boolean {
  return (
    o.estado === 'entregado' ||
    o.pago_anticipado === true ||
    o.origen === 'mostrador'
  );
}

export interface PaymentLike {
  metodo: string;
  monto: number;
  moneda: string;
  tasa_bcv: number;
  order_id?: string | null;
}

export interface ExpenseLike {
  monto: number;
  moneda: string;
  tipo: string;
  tasa_bcv: number;
}

// Arqueo por método de pago sobre pedidos + pagos extra.
// Los pedidos fiados NO son caja: se cobran cuando se registran sus abonos.
// Un pago atado a un pedido no fiado tampoco se suma dos veces.
export function buildArqueo(
  orders: OrderLike[],
  payments: PaymentLike[],
  tasaBcv: number,
): ArqueoRow[] {
  const map = new Map<string, { count: number; total: number; usdEq: number }>();
  const add = (metodoRaw: unknown, monto: number, moneda: string, tasa: number) => {
    const metodo = normalizeMethod(metodoRaw);
    const row = map.get(metodo) || { count: 0, total: 0, usdEq: 0 };
    const effectiveTasa = tasa > 0 ? tasa : tasaBcv;
    const montoVes = vesEq(monto, moneda, effectiveTasa);
    row.count += 1;
    row.total += montoVes;
    row.usdEq += effectiveTasa > 0 ? montoVes / effectiveTasa : 0;
    map.set(metodo, row);
  };
  const nonFiadoIds = new Set(
    orders
      .filter((o) => o.estado !== 'cancelado' && o.metodo_pago !== 'fiado')
      .map((o) => o.id)
      .filter((id): id is string => Boolean(id)),
  );
  for (const o of orders) {
    if (
      o.estado === 'cancelado' ||
      o.metodo_pago === 'fiado' ||
      !isCollectedOrder(o)
    ) {
      continue;
    }
    add(o.metodo_pago, o.total, 'VES', o.tasa_bcv);
  }
  for (const p of payments) {
    if (p.order_id && nonFiadoIds.has(p.order_id)) continue;
    add(p.metodo, p.monto, p.moneda, p.tasa_bcv);
  }
  return Array.from(map.entries())
    .map(([metodo, v]) => ({
      metodo,
      count: v.count,
      total: round2(v.total),
      usdEq: round2(v.usdEq),
    }))
    .sort((a, b) => b.usdEq - a.usdEq);
}

export interface Kpis {
  pedidos: number;
  vendido: number;
  cobrado: number;
  fiado: number;
  gastosOperativos: number;
  retiros: number;
  utilidad: number;
  ticketPromedio: number;
  margenPct: number;
}

// Utilidad = cobrado − gastos operativos. Retiros mueven caja, no utilidad.
// Cobrado = ventas de contado (no fiadas) + abonos de fiados.
// Los pedidos fiados se reconocen como vendido, pero no como caja hasta cobrarse.
export function buildKpis(
  orders: OrderLike[],
  payments: PaymentLike[],
  expenses: ExpenseLike[],
  tasaBcv: number,
): Kpis {
  const valid = orders.filter((o) => o.estado !== 'cancelado');
  const vendido = valid.reduce((s, o) => s + toNum(o.total), 0);
  const fiado = valid
    .filter((o) => o.metodo_pago === 'fiado')
    .reduce((s, o) => s + toNum(o.total), 0);
  const contado = valid
    .filter((o) => o.metodo_pago !== 'fiado' && isCollectedOrder(o))
    .reduce((s, o) => s + toNum(o.total), 0);

  // Un pago puede ser un abono de un fiado de otro día: se cuenta.
  // Si está atado a un pedido no fiado del período, ya está en `contado`.
  const nonFiadoIds = new Set(
    valid
      .filter((o) => o.metodo_pago !== 'fiado')
      .map((o) => o.id)
      .filter((id): id is string => Boolean(id)),
  );
  const abonos = payments
    .filter((p) => !p.order_id || !nonFiadoIds.has(p.order_id))
    .reduce(
      (s, p) =>
        s + vesEq(p.monto, p.moneda, p.tasa_bcv > 0 ? p.tasa_bcv : tasaBcv),
      0,
    );

  let gastosOperativos = 0;
  let retiros = 0;
  for (const g of expenses) {
    const eq = vesEq(g.monto, g.moneda, tasaBcv);
    if (g.tipo === 'retiro') retiros += eq;
    else gastosOperativos += eq;
  }
  const cobrado = round2(contado + abonos);
  const utilidad = round2(cobrado - gastosOperativos);
  return {
    pedidos: valid.length,
    vendido: round2(vendido),
    cobrado,
    fiado: round2(fiado),
    gastosOperativos: round2(gastosOperativos),
    retiros: round2(retiros),
    utilidad,
    ticketPromedio: valid.length > 0 ? round2(vendido / valid.length) : 0,
    margenPct: cobrado > 0 ? round2((utilidad / cobrado) * 100) : 0,
  };
}

// Saldo vivo de un fiado: total − pagos registrados.
export function fiadoBalance(
  orderTotal: number,
  payments: PaymentLike[],
  tasaBcv: number,
): number {
  const pagado = payments.reduce(
    (s, p) =>
      s + vesEq(p.monto, p.moneda, p.tasa_bcv > 0 ? p.tasa_bcv : tasaBcv),
    0,
  );
  return round2(toNum(orderTotal) - pagado);
}

export function toCsv(rows: (string | number)[][]): string {
  const esc = (v: string | number) => {
    const s = String(v);
    return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return rows.map((r) => r.map(esc).join(',')).join('\n');
}

export function todayStr(d = new Date()): string {
  return todayInStoreTZ(d);
}

// Precio final con descuento (oferta). Base para carrito y totales.
export function precioFinal(precio: number, descuentoPct: number): number {
  const d = Math.min(100, Math.max(0, toNum(descuentoPct)));
  return round2(toNum(precio) * (1 - d / 100));
}

// Bs. calculados desde referencia USD y tasa del día.
export function bsFromUsd(precioUsd: number, tasaBcv: number): number {
  return round2(toNum(precioUsd) * toNum(tasaBcv));
}

// Precio de venta: Bs. directo, o calculado desde USD si no hay precio en Bs.
export function precioVenta(
  p: { precio: number; precio_usd: number; descuento_pct: number },
  tasaBcv: number
): number {
  const base =
    toNum(p.precio) > 0 ? toNum(p.precio) : bsFromUsd(p.precio_usd, tasaBcv);
  return precioFinal(base, p.descuento_pct);
}
