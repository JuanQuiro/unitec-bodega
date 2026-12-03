'use client';

import { useState } from 'react';
import { Order, Payment, PAYMENT_METHODS } from '@/types/bodega';
import { formatPrice, formatDate, formatDateOnly, todayInStoreTZ } from '@/utils/format';
import { fiadoBalance, monedasForMethod, toNum } from '@/utils/accounting';
import { Button } from '@/components/ui/Button/Button';
import { Input } from '@/components/ui/Input/Input';
import { createClient } from '@/utils/supabase/client';
import { buildWhatsAppUrl } from '@/utils/whatsapp';

interface FiadosClientProps {
  storeId: string;
  storeTasa: number;
  orders: Order[];
  payments: Pick<Payment, 'order_id' | 'monto' | 'moneda' | 'metodo' | 'tasa_bcv'>[];
}

export default function FiadosClient({ storeId, storeTasa, orders, payments: initialPayments }: FiadosClientProps) {
  const [payments, setPayments] = useState(initialPayments);
  const [abonarId, setAbonarId] = useState<string | null>(null);
  const [monto, setMonto] = useState('');
  const [moneda, setMoneda] = useState<'VES' | 'USD'>('VES');
  const [metodo, setMetodo] = useState('efectivo');
  const [referencia, setReferencia] = useState('');
  const [payError, setPayError] = useState<string | null>(null);
  const today = todayInStoreTZ();

  const paymentsOf = (orderId: string) => payments.filter((p) => p.order_id === orderId);
  const saldoOf = (order: Order) =>
    Math.max(0, fiadoBalance(order.total, paymentsOf(order.id), storeTasa));
  const totalVencido = orders.reduce((s, o) => {
    const saldo = saldoOf(o);
    if (
      saldo > 0 &&
      o.fiado_vencimiento &&
      o.fiado_vencimiento < today
    ) {
      return s + saldo;
    }
    return s;
  }, 0);
  const sortedOrders = [...orders].sort((a, b) => {
    const sa = saldoOf(a);
    const sb = saldoOf(b);
    if ((sa > 0) !== (sb > 0)) return sa > 0 ? -1 : 1;
    return (a.fiado_vencimiento || '9999-12-31').localeCompare(
      b.fiado_vencimiento || '9999-12-31',
    );
  });
  const pickMetodo = (m: string) => {
    setMetodo(m);
    const allowed = monedasForMethod(m);
    if (!allowed.includes(moneda)) setMoneda(allowed[0]);
  };
  const totalVivo = orders.reduce((s, o) => s + saldoOf(o), 0);

  const handleAbonar = async (e: React.FormEvent, order: Order) => {
    e.preventDefault();
    setPayError(null);
    const montoNum = parseFloat(monto);
    if (!Number.isFinite(montoNum) || montoNum <= 0) {
      setPayError('Ingresá un monto mayor a cero.');
      return;
    }
    const montoVes =
      moneda === 'USD'
        ? montoNum * (storeTasa > 0 ? storeTasa : 0)
        : montoNum;
    if (moneda === 'USD' && storeTasa <= 0) {
      setPayError('Configurá la tasa Bs./USD para abonar en dólares.');
      return;
    }
    if (montoVes > saldoOf(order) + 0.01) {
      setPayError('El abono no puede superar el saldo pendiente.');
      return;
    }

    const supabase = createClient();
    const { data: inserted, error } = await supabase
      .from('bodega_payments')
      .insert({
        store_id: storeId,
        order_id: order.id,
        cliente_nombre: order.cliente_nombre,
        monto: montoNum,
        moneda,
        metodo,
        referencia,
        tasa_bcv: storeTasa,
      })
      .select('*')
      .single();
    const data = inserted as unknown as Pick<Payment, 'order_id' | 'monto' | 'moneda' | 'metodo' | 'tasa_bcv'> | null;
    if (!error && data) {
      setPayments((prev) => [...prev, data]);
      setAbonarId(null);
      setMonto('');
      setReferencia('');
      setPayError(null);
    }
  };

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-2xl font-bold">Fiados</h2>
          <p className="text-sm text-gray-500">
            Créditos con vencimiento, inicial y abonos.
          </p>
        </div>
        <div className="flex gap-2 text-right">
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5">
            <p className="text-xs text-amber-700">Por cobrar</p>
            <p className="text-lg font-bold text-amber-800">{formatPrice(totalVivo)}</p>
          </div>
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5">
            <p className="text-xs text-rose-700">Vencido</p>
            <p className="text-lg font-bold text-rose-800">{formatPrice(totalVencido)}</p>
          </div>
        </div>
      </div>

      {orders.length === 0 && (
        <p className="py-12 text-center text-gray-500">
          Sin fiados abiertos. Los pedidos con método “fiado” aparecen aquí.
        </p>
      )}

      <div className="space-y-4">
        {sortedOrders.map((order) => {
          const saldo = saldoOf(order);
          const cerrado = saldo <= 0;
          const venc = order.fiado_vencimiento;
          const dias = venc
            ? Math.ceil(
                (new Date(`${venc}T00:00:00-04:00`).getTime() -
                  new Date(`${today}T00:00:00-04:00`).getTime()) /
                  86400000,
              )
            : null;
          const vencido = !cerrado && dias !== null && dias < 0;
          return (
            <div key={order.id} className="rounded-lg border bg-white p-4 shadow-sm">
              <div className="flex items-start justify-between">
                <div>
                  <h3 className="font-semibold">{order.cliente_nombre}</h3>
                  <p className="text-sm text-gray-500">{order.cliente_telefono}</p>
                  <p className="text-sm text-gray-500">{formatDate(order.created_at)}</p>
                  {venc && (
                    <p
                      className={`mt-1 inline-flex rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                        vencido
                          ? 'border-rose-200 bg-rose-50 text-rose-700'
                          : 'border-gray-200 bg-gray-50 text-gray-600'
                      }`}
                    >
                      {vencido
                        ? `Vencido hace ${Math.abs(dias || 0)} día(s)`
                        : dias === 0
                          ? 'Vence hoy'
                          : `Vence en ${dias} día(s)`}{' '}
                      · {formatDateOnly(venc)}
                    </p>
                  )}
                </div>
                <div className="text-right">
                  <p className="text-sm text-gray-500">
                    Total: {formatPrice(order.total)}
                  </p>
                  {Number(order.fiado_inicial || 0) > 0 && (
                    <p className="text-xs text-gray-500">
                      Inicial: {formatPrice(Number(order.fiado_inicial))}
                    </p>
                  )}
                  <p className={`text-lg font-bold ${cerrado ? 'text-green-700' : vencido ? 'text-rose-700' : 'text-amber-600'}`}>
                    {cerrado ? 'Pagado' : `Debe: ${formatPrice(saldo)}`}
                  </p>
                </div>
              </div>

              {paymentsOf(order.id).length > 0 && (
                <div className="mt-3 rounded-md bg-gray-50 p-3 text-sm">
                  {paymentsOf(order.id).map((p, i) => (
                    <div key={i} className="flex justify-between">
                      <span className="capitalize">{p.metodo}</span>
                      <span>
                        {p.moneda === 'USD'
                          ? `$${p.monto.toFixed(2)}`
                          : formatPrice(p.monto)}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {!cerrado && (
                <div className="mt-3">
                  {abonarId === order.id ? (
                    <form onSubmit={(e) => handleAbonar(e, order)} className="flex flex-wrap items-end gap-2">
                      <div>
                        <label className="mb-1 block text-xs font-medium">Monto</label>
                        <Input type="number" step="0.01" min="0.01" value={monto} onChange={(e) => setMonto(e.target.value)} required className="w-28" />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-medium">Moneda</label>
                        <select value={moneda} onChange={(e) => setMoneda(e.target.value as 'VES' | 'USD')} className="h-10 rounded-md border px-2 text-sm">
                          {monedasForMethod(metodo).map((mo) => (
                            <option key={mo} value={mo}>{mo === 'VES' ? 'Bs.' : 'USD'}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-medium">Método</label>
                        <select value={metodo} onChange={(e) => pickMetodo(e.target.value)} className="h-10 rounded-md border px-2 text-sm">
                          {PAYMENT_METHODS.filter((m) => m !== 'fiado').map((m) => (
                            <option key={m} value={m}>{m}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-medium">Referencia</label>
                        <Input value={referencia} onChange={(e) => setReferencia(e.target.value)} placeholder="Opcional" className="w-36" />
                      </div>
                      <Button type="submit" size="sm">Abonar</Button>
                      <Button type="button" size="sm" variant="outline" onClick={() => setAbonarId(null)}>
                        Cerrar
                      </Button>
                      {payError && (
                        <p className="w-full text-xs font-medium text-rose-600">
                          {payError}
                        </p>
                      )}
                    </form>
                  ) : (
                    <div className="flex gap-2">
                      <Button size="sm" onClick={() => { setAbonarId(order.id); setPayError(null); }}>
                        Registrar abono
                      </Button>
                      <a
                        href={buildWhatsAppUrl(
                          order.cliente_telefono,
                          `Hola ${order.cliente_nombre}, te recordamos tu saldo pendiente de ${formatPrice(saldo)}${
                            venc ? ` con vencimiento ${formatDateOnly(venc)}` : ''
                          }. ¡Gracias!`
                        )}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="rounded-lg border px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50"
                      >
                        Recordar por WhatsApp
                      </a>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
