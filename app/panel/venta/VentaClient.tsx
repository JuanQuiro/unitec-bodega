'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Order,
  Product,
  PAYMENT_METHODS,
  PaymentMethod,
  MemberRole,
} from '@/types/bodega';
import { formatPrice, formatDateOnly, formatRelativeTime } from '@/utils/format';
import { metodoLabel, buildWhatsAppUrl } from '@/utils/whatsapp';
import { precioVenta } from '@/utils/accounting';
import { createClient } from '@/utils/supabase/client';
import { Button } from '@/components/ui/Button/Button';
import { Input } from '@/components/ui/Input/Input';
import { cn } from '@/utils/cn';
import {
  Search,
  Plus,
  Minus,
  Trash2,
  ShoppingBag,
  CheckCircle2,
  Printer,
  ShieldCheck,
  MessageCircle,
  X,
  Package,
  ArrowRight,
  Sparkles,
  History,
  AlertCircle,
} from 'lucide-react';

interface CartLine {
  key: string;
  productId: string | null;
  nombre: string;
  precio: number;
  cantidad: number;
  stock: number | null;
  unidad: string;
}

interface TodayStats {
  tickets: number;
  total: number;
  fiado: number;
  efectivo: number;
}

interface VentaClientProps {
  storeId: string;
  storeName: string;
  storeTasa: number;
  storeFiadoPlazo: number;
  initialProducts: Product[];
  today: string;
  stats: TodayStats;
  ultimas: Order[];
  rol: MemberRole;
}

const PAYMENT_OPTIONS: PaymentMethod[] = PAYMENT_METHODS.filter(
  (m) => m !== 'fiado',
);

function moneyUsd(amount: number, tasa: number): string | null {
  if (!tasa || tasa <= 0) return null;
  return `$${(amount / tasa).toFixed(2)}`;
}

function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}


export default function VentaClient({
  storeId,
  storeName,
  storeTasa,
  storeFiadoPlazo,
  initialProducts,
  today,
  stats,
  ultimas,
  rol,
}: VentaClientProps) {
  const router = useRouter();
  const searchRef = useRef<HTMLInputElement>(null);

  const [products, setProducts] = useState<Product[]>(initialProducts);
  const [lines, setLines] = useState<CartLine[]>([]);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<string | null>(null);

  const [clienteNombre, setClienteNombre] = useState('');
  const [clienteTelefono, setClienteTelefono] = useState('');
  const [metodoPago, setMetodoPago] = useState<string>('efectivo');
  const [controlarStock, setControlarStock] = useState(true);

  const [fiadoPlazo, setFiadoPlazo] = useState<string>(
    String(storeFiadoPlazo || 7),
  );
  const [fiadoVencimiento, setFiadoVencimiento] = useState('');
  const [abonoInicial, setAbonoInicial] = useState('');
  const [monedaInicial, setMonedaInicial] = useState<'VES' | 'USD'>('VES');
  const [metodoInicial, setMetodoInicial] = useState('efectivo');

  const [customNombre, setCustomNombre] = useState('');
  const [customPrecio, setCustomPrecio] = useState('');
  const [customError, setCustomError] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [fiadoOpen, setFiadoOpen] = useState(false);
  const [unlockOpen, setUnlockOpen] = useState(false);
  const [pin, setPin] = useState('');
  const [unlockError, setUnlockError] = useState<string | null>(null);
  const [unlocking, setUnlocking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ticket, setTicket] = useState<Order | null>(null);
  const [mobileCartOpen, setMobileCartOpen] = useState(false);

  useEffect(() => {
    if (!fiadoOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, [fiadoOpen]);

  const total = lines.reduce((s, l) => s + l.precio * l.cantidad, 0);
  const itemCount = lines.reduce((s, l) => s + l.cantidad, 0);
  const totalUsd = moneyUsd(total, storeTasa);

  const inicialNum = Math.max(0, Number(abonoInicial) || 0);
  const inicialVes =
    monedaInicial === 'USD' ? inicialNum * storeTasa : inicialNum;
  const saldoFiado = Math.max(0, total - inicialVes);
  const plazoOptions = useMemo(
    () =>
      Array.from(
        new Set([storeFiadoPlazo || 7, 7, 15, 30, 45, 60]),
      ).sort((a, b) => a - b),
    [storeFiadoPlazo],
  );
  const vencimiento =
    fiadoVencimiento ||
    addDays(
      today,
      fiadoPlazo === 'custom'
        ? storeFiadoPlazo || 7
        : Number(fiadoPlazo) || storeFiadoPlazo || 7,
    );

  const categories = useMemo(
    () =>
      Array.from(new Set(products.map((p) => p.categoria))).sort((a, b) =>
        String(a).localeCompare(String(b)),
      ),
    [products],
  );

  const filteredProducts = products.filter((p) => {
    const q = search.trim().toLowerCase();
    const matchesSearch =
      !q ||
      p.nombre.toLowerCase().includes(q) ||
      String(p.categoria).toLowerCase().includes(q);
    const matchesCategory = !category || p.categoria === category;
    return matchesSearch && matchesCategory;
  });

  const addProduct = (product: Product) => {
    setError(null);
    const stock = Number(product.stock || 0);
    if (controlarStock && stock <= 0) {
      setError(`"${product.nombre}" no tiene stock. Podés desmarcar "Controlar stock" para venderlo igual.`);
      return;
    }

    const precio = precioVenta(product, storeTasa);
    setLines((prev) => {
      const existing = prev.find((l) => l.productId === product.id);
      if (existing) {
        if (controlarStock && existing.cantidad >= stock) {
          setError(`No hay más stock de "${product.nombre}".`);
          return prev;
        }
        return prev.map((l) =>
          l.key === existing.key ? { ...l, cantidad: l.cantidad + 1 } : l,
        );
      }
      return [
        ...prev,
        {
          key: `p-${product.id}`,
          productId: product.id,
          nombre: product.nombre,
          precio,
          cantidad: 1,
          stock,
          unidad: product.unidad,
        },
      ];
    });
  };

  const updateQuantity = (key: string, delta: number) => {
    setLines((prev) =>
      prev.flatMap((line) => {
        if (line.key !== key) return [line];
        const next = line.cantidad + delta;
        if (next <= 0) return [];
        if (controlarStock && line.stock !== null && next > line.stock) {
          setError(`No hay más stock de "${line.nombre}".`);
          return [line];
        }
        return [{ ...line, cantidad: next }];
      }),
    );
  };

  const removeLine = (key: string) => {
    setLines((prev) => prev.filter((l) => l.key !== key));
  };

  const addCustomLine = () => {
    setCustomError(null);
    const nombre = customNombre.trim();
    const precio = Number(customPrecio);
    if (nombre.length < 2) {
      setCustomError('Escribí el nombre de lo que vendiste.');
      return;
    }
    if (!Number.isFinite(precio) || precio <= 0) {
      setCustomError('Ingresá un precio mayor a cero.');
      return;
    }
    setLines((prev) => [
      ...prev,
      {
        key: `c-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        productId: null,
        nombre,
        precio: Math.round(precio * 100) / 100,
        cantidad: 1,
        stock: null,
        unidad: 'unidad',
      },
    ]);
    setCustomNombre('');
    setCustomPrecio('');
  };

  const resetSale = () => {
    setLines([]);
    setClienteNombre('');
    setClienteTelefono('');
    setError(null);
    setCustomError(null);
    setMetodoPago('efectivo');
    setAbonoInicial('');
    setMonedaInicial('VES');
    setMetodoInicial('efectivo');
    setFiadoVencimiento('');
    setFiadoPlazo(String(storeFiadoPlazo || 7));
    setTicket(null);
    setFiadoOpen(false);
    setUnlockOpen(false);
    setPin('');
    setUnlockError(null);
    setMobileCartOpen(false);
    requestAnimationFrame(() => searchRef.current?.focus());
  };

  const submitSale = async (mode: 'contado' | 'fiado') => {
    if (submitting) return;
    setError(null);

    if (lines.length === 0) {
      setError('Agregá al menos un producto o una línea libre.');
      return;
    }

    if (mode === 'fiado') {
      if (clienteNombre.trim().length < 2) {
        setError('Para fiar, escribí el nombre del cliente.');
        return;
      }
      if (clienteTelefono.replace(/\D/g, '').length < 10) {
        setError('Para fiar, escribí un teléfono de al menos 10 dígitos.');
        return;
      }
      if (inicialNum > 0) {
        if (monedaInicial === 'USD' && storeTasa <= 0) {
          setError('Configurá la tasa Bs./USD para cobrar un inicial en dólares.');
          return;
        }
        if (inicialVes > total) {
          setError('El pago inicial no puede superar el total de la venta.');
          return;
        }
      }
      if (fiadoPlazo === 'custom' && !fiadoVencimiento) {
        setError('Elegí la fecha de vencimiento del fiado.');
        return;
      }
    }

    setSubmitting(true);
    const supabase = createClient();
    const metodo = mode === 'fiado' ? 'fiado' : metodoPago;

    const pItems = lines.map((l) =>
      l.productId
        ? { product_id: l.productId, cantidad: l.cantidad }
        : { nombre: l.nombre, precio: l.precio, cantidad: l.cantidad },
    );

    const { data, error: rpcError } = await supabase.rpc(
      'crear_venta_mostrador',
      {
        p_store_id: storeId,
        p_items: pItems,
        p_cliente_nombre: mode === 'fiado' ? clienteNombre : '',
        p_cliente_telefono: mode === 'fiado' ? clienteTelefono : '',
        p_metodo_pago: metodo,
        p_notas: null,
        p_controlar_stock: controlarStock,
        p_fiado_plazo_dias:
          mode === 'fiado' && fiadoPlazo !== 'custom'
            ? Number(fiadoPlazo)
            : null,
        p_fiado_vencimiento:
          mode === 'fiado' && fiadoPlazo === 'custom' ? fiadoVencimiento : null,
        p_abono_inicial: mode === 'fiado' ? inicialNum : 0,
        p_metodo_abono:
          mode === 'fiado' && inicialNum > 0 ? metodoInicial : null,
        p_moneda_abono: monedaInicial,
        p_referencia_abono: null,
      } as never,
    );

    if (rpcError) {
      setError(
        rpcError.message.includes('Stock insuficiente')
          ? `${rpcError.message}. Si no manejás stock, desmarcá "Controlar stock" y reintentá.`
          : rpcError.message,
      );
      setSubmitting(false);
      return;
    }

    const order = data as unknown as Order;
    if (controlarStock) {
      const qtyByProduct = new Map<string, number>();
      for (const line of lines) {
        if (line.productId) {
          qtyByProduct.set(
            line.productId,
            (qtyByProduct.get(line.productId) || 0) + line.cantidad,
          );
        }
      }
      setProducts((prev) =>
        prev.map((p) =>
          qtyByProduct.has(p.id)
            ? {
                ...p,
                stock: Math.max(
                  0,
                  Number(p.stock || 0) - (qtyByProduct.get(p.id) || 0),
                ),
              }
            : p,
        ),
      );
    }

    setTicket(order);
    setLines([]);
    setClienteNombre('');
    setClienteTelefono('');
    setMetodoPago('efectivo');
    setAbonoInicial('');
    setMonedaInicial('VES');
    setMetodoInicial('efectivo');
    setFiadoVencimiento('');
    setFiadoPlazo(String(storeFiadoPlazo || 7));
    setCustomNombre('');
    setCustomPrecio('');
    setMobileCartOpen(false);
    if (mode === 'contado') {
      setFiadoOpen(false);
      router.refresh();
    }
    setSubmitting(false);
  };

  const ticketMessage = (order: Order) => {
    const rows = order.items
      .map(
        (i) =>
          `• ${i.cantidad} x ${i.nombre} — ${formatPrice(Number(i.subtotal || 0))}`,
      )
      .join('\n');
    const ref = order.numero ? `#${order.numero}` : order.id.slice(0, 8);
    const totalOrder = Number(order.total || 0);
    const initial = Number(order.fiado_inicial || 0);
    const balance = Math.max(0, totalOrder - initial);
    return [
      `*${storeName}*`,
      `Venta ${ref}`,
      '',
      rows,
      '',
      `*Total: ${formatPrice(totalOrder)}*`,
      `Pago: ${metodoLabel(order.metodo_pago)}`,
      order.metodo_pago === 'fiado'
        ? initial > 0
          ? `Inicial: ${formatPrice(initial)} · Saldo: ${formatPrice(balance)} · Vence: ${formatDateOnly(order.fiado_vencimiento)}`
          : `Quedó a crédito · Saldo: ${formatPrice(balance)} · Vence: ${formatDateOnly(order.fiado_vencimiento)}`
        : 'Pagado.',
    ].join('\n');
  };

  const startFiado = async () => {
    if (lines.length === 0) {
      setError('Agregá al menos un producto.');
      return;
    }
    setError(null);
    try {
      const response = await fetch('/api/modo-cliente/entrar', {
        method: 'POST',
      });
      const data = await response.json();
      if (!response.ok) {
        setError(data.error || 'No pudimos activar el modo cliente.');
        return;
      }
      setTicket(null);
      setFiadoOpen(true);
    } catch {
      setError('No pudimos activar el modo cliente. Revisá la conexión.');
    }
  };

  const unlockPanel = async () => {
    if (unlocking) return;
    setUnlockError(null);
    if (pin.length < 4) {
      setUnlockError('Ingresá el PIN del vendedor.');
      return;
    }
    setUnlocking(true);
    try {
      const response = await fetch('/api/modo-cliente/salir', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ store_id: storeId, pin }),
      });
      const data = await response.json();
      if (!response.ok) {
        setUnlockError(data.error || 'PIN incorrecto.');
        setUnlocking(false);
        return;
      }
      setUnlockOpen(false);
      setPin('');
      setFiadoOpen(false);
      resetSale();
      router.refresh();
    } catch {
      setUnlockError('No pudimos verificar el PIN. Revisá la conexión.');
      setUnlocking(false);
    }
  };

  const renderCheckout = (mobile = false) => (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="flex items-center gap-2 text-base font-bold text-gray-900">
          <ShoppingBag className="h-4 w-4 text-green-700" />
          Carrito ({itemCount})
        </h3>
        {mobile && (
          <button
            type="button"
            onClick={() => setMobileCartOpen(false)}
            className="rounded-md p-1 text-gray-500 hover:bg-gray-100"
            aria-label="Cerrar carrito"
          >
            <X className="h-5 w-5" />
          </button>
        )}
      </div>

      {lines.length === 0 ? (
        <div className="rounded-lg border border-dashed border-gray-300 bg-gray-50 py-8 text-center text-sm text-gray-500">
          <Package className="mx-auto mb-2 h-7 w-7 text-gray-400" />
          Tocá lo que te pidieron.
        </div>
      ) : (
        <div className="max-h-[38vh] space-y-2 overflow-y-auto pr-1">
          {lines.map((line) => (
            <div
              key={line.key}
              className="flex items-center justify-between gap-2 rounded-lg border border-gray-100 bg-gray-50/70 p-2.5"
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-gray-900">
                  {line.nombre}
                </p>
                <p className="text-[11px] text-gray-500">
                  {formatPrice(line.precio)} c/u
                  {line.productId ? ` · ${line.unidad}` : ' · línea libre'}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => updateQuantity(line.key, -1)}
                  className="rounded-md border bg-white p-1 text-gray-600 hover:bg-gray-100"
                  aria-label={`Quitar uno de ${line.nombre}`}
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <span className="w-7 text-center font-mono text-sm font-bold">
                  {line.cantidad}
                </span>
                <button
                  type="button"
                  onClick={() => updateQuantity(line.key, 1)}
                  className="rounded-md border bg-white p-1 text-gray-600 hover:bg-gray-100"
                  aria-label={`Agregar uno de ${line.nombre}`}
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => removeLine(line.key)}
                  className="ml-1 rounded-md p-1 text-rose-500 hover:bg-rose-50"
                  aria-label={`Eliminar ${line.nombre}`}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <details className="rounded-lg border border-dashed border-gray-300 p-3">
        <summary className="flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-gray-700">
          <Sparkles className="h-3.5 w-3.5 text-amber-500" />
          Venta libre (algo que no está cargado)
        </summary>
        <div className="mt-2 flex flex-wrap items-end gap-2">
          <div className="min-w-[140px] flex-1">
            <Input
              value={customNombre}
              onChange={(e) => setCustomNombre(e.target.value)}
              placeholder="Ej: Dona"
              className="h-9 text-xs"
            />
          </div>
          <div className="w-24">
            <Input
              type="number"
              step="0.01"
              min="0.01"
              value={customPrecio}
              onChange={(e) => setCustomPrecio(e.target.value)}
              placeholder="Bs."
              className="h-9 text-xs"
            />
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={addCustomLine}
            className="h-9"
          >
            <Plus className="h-3.5 w-3.5" />
          </Button>
        </div>
        {customError && (
          <p className="mt-1 text-[11px] text-rose-600">{customError}</p>
        )}
      </details>

      <label className="flex cursor-pointer items-start gap-2 rounded-lg bg-gray-50 p-2.5 text-xs text-gray-700">
        <input
          type="checkbox"
          checked={controlarStock}
          onChange={(e) => setControlarStock(e.target.checked)}
          className="mt-0.5 h-4 w-4 rounded border-gray-300"
        />
        <span>
          <strong className="text-gray-900">Controlar stock</strong>
          <br />
          Descuenta las unidades vendidas.
        </span>
      </label>

      {error && (
        <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-2.5 text-xs text-rose-800">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="rounded-xl border border-green-200 bg-green-50 p-3">
        <div className="flex items-baseline justify-between">
          <span className="text-sm font-semibold text-green-900">Total</span>
          <div className="text-right">
            <p className="text-2xl font-bold text-green-800">
              {formatPrice(total)}
            </p>
            {totalUsd && (
              <p className="text-[11px] text-green-700">≈ {totalUsd} USD</p>
            )}
          </div>
        </div>
      </div>

      <div className="flex items-center gap-2">
        <label className="shrink-0 text-[11px] font-medium text-gray-600">
          Cobrar con
        </label>
        <select
          value={metodoPago}
          onChange={(e) => setMetodoPago(e.target.value)}
          className="h-8 min-w-0 flex-1 rounded-md border border-gray-200 bg-white px-2 text-xs"
        >
          {PAYMENT_OPTIONS.map((m) => (
            <option key={m} value={m}>
              {metodoLabel(m)}
            </option>
          ))}
        </select>
      </div>

      <div className="space-y-2">
        <Button
          type="button"
          size="lg"
          disabled={submitting || lines.length === 0}
          onClick={() => void submitSale('contado')}
          className="w-full bg-green-700 text-base hover:bg-green-800"
        >
          {submitting ? 'Registrando...' : `Cobrar ${formatPrice(total)}`}
        </Button>
        <Button
          type="button"
          size="lg"
          disabled={submitting || lines.length === 0}
          onClick={() => {
            setMobileCartOpen(false);
            void startFiado();
          }}
          className="w-full bg-amber-600 text-base hover:bg-amber-700"
        >
          Fiar {formatPrice(total)}
        </Button>
        <p className="text-center text-[10px] leading-snug text-gray-500">
          Cobrar registra la venta al instante. Fiar abre la pantalla para que
          el cliente complete nombre, teléfono y plazo.
        </p>
      </div>
    </div>
  );

  return (
    <>
      <div className={cn('space-y-6 print:hidden', fiadoOpen && 'hidden')}>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-green-700">
              Mostrador · {today} · {rol === 'owner' ? 'Dueño' : 'Empleado'}
            </p>
            <h2 className="text-2xl font-bold tracking-tight text-gray-900">
              Venta rápida
            </h2>
            <p className="text-sm text-gray-600">
              Cobrá, fiá y dejá el historial registrado en el momento.
            </p>
          </div>
          <div className="flex flex-wrap gap-2 text-xs">
            <div className="rounded-lg border bg-white px-3 py-1.5">
              <span className="text-gray-500">Ventas</span>
              <p className="text-lg font-bold text-gray-900">{stats.tickets}</p>
            </div>
            <div className="rounded-lg border bg-white px-3 py-1.5">
              <span className="text-gray-500">Total hoy</span>
              <p className="text-lg font-bold text-green-700">
                {formatPrice(stats.total)}
              </p>
            </div>
            <div className="rounded-lg border bg-white px-3 py-1.5">
              <span className="text-gray-500">Efectivo</span>
              <p className="text-lg font-bold text-gray-900">
                {formatPrice(stats.efectivo)}
              </p>
            </div>
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5">
              <span className="text-amber-700">Fiado</span>
              <p className="text-lg font-bold text-amber-800">
                {formatPrice(stats.fiado)}
              </p>
            </div>
          </div>
        </div>

        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_390px]">
          <div className="min-w-0 space-y-4">
            <div className="rounded-xl border bg-white p-3 shadow-xs">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-gray-400" />
                <input
                  ref={searchRef}
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Buscar producto por nombre o categoría..."
                  className="h-10 w-full rounded-md border border-gray-200 bg-white pl-9 pr-3 text-sm placeholder:text-gray-400 focus:border-green-500 focus:outline-none focus:ring-1 focus:ring-green-500"
                  autoFocus
                />
              </div>
              <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
                <button
                  type="button"
                  onClick={() => setCategory(null)}
                  className={cn(
                    'whitespace-nowrap rounded-full border px-3 py-1 text-xs font-semibold',
                    category === null
                      ? 'border-green-600 bg-green-600 text-white'
                      : 'border-gray-200 bg-white text-gray-600',
                  )}
                >
                  Todos
                </button>
                {categories.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setCategory(c)}
                    className={cn(
                      'whitespace-nowrap rounded-full border px-3 py-1 text-xs font-semibold capitalize',
                      category === c
                        ? 'border-green-600 bg-green-600 text-white'
                        : 'border-gray-200 bg-white text-gray-600',
                    )}
                  >
                    {c}
                  </button>
                ))}
              </div>
            </div>

            {products.length === 0 ? (
              <div className="rounded-xl border border-dashed border-gray-300 bg-white p-10 text-center">
                <Package className="mx-auto h-10 w-10 text-gray-300" />
                <h3 className="mt-3 font-semibold text-gray-900">
                  Todavía no hay productos cargados
                </h3>
                <p className="mx-auto mt-1 max-w-md text-sm text-gray-600">
                  Podés vender igual usando “Venta libre”, o cargar tu menú para
                  que aparezca en un toque.
                </p>
                <Link
                  href="/panel/productos"
                  className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-green-600 px-4 py-2 text-sm font-semibold text-white hover:bg-green-700"
                >
                  Cargar productos
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
            ) : filteredProducts.length === 0 ? (
              <div className="rounded-xl border border-dashed border-gray-300 bg-white p-10 text-center text-sm text-gray-500">
                No encontramos productos con ese filtro.
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-4">
                {filteredProducts.map((product) => {
                  const stock = Number(product.stock || 0);
                  const soldOut = controlarStock && stock <= 0;
                  const precio = precioVenta(product, storeTasa);
                  return (
                    <button
                      key={product.id}
                      type="button"
                      onClick={() => addProduct(product)}
                      className={cn(
                        'group relative flex min-h-[116px] flex-col justify-between rounded-xl border bg-white p-3 text-left shadow-xs transition-all hover:-translate-y-0.5 hover:border-green-300 hover:shadow-md',
                        soldOut && 'opacity-60',
                      )}
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="line-clamp-2 text-sm font-bold leading-tight text-gray-900">
                            {product.nombre}
                          </h3>
                          <span className="rounded-md bg-green-600 p-1 text-white opacity-0 transition-opacity group-hover:opacity-100">
                            <Plus className="h-3.5 w-3.5" />
                          </span>
                        </div>
                        <p className="mt-1 text-[10px] font-medium uppercase tracking-wide text-gray-400">
                          {product.categoria}
                        </p>
                      </div>
                      <div>
                        <p className="mt-2 text-base font-bold text-green-700">
                          {formatPrice(precio)}
                        </p>
                        <div className="mt-0.5 flex items-center justify-between text-[10px] text-gray-500">
                          <span>
                            {soldOut
                              ? 'Agotado'
                              : controlarStock
                                ? `${stock} disp.`
                                : 'Sin control de stock'}
                          </span>
                          {product.unidad !== 'unidad' && (
                            <span>{product.unidad}</span>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <aside className="hidden lg:block">
            <div className="sticky top-4 rounded-xl border bg-white p-4 shadow-sm">
              {renderCheckout()}
            </div>
          </aside>
        </div>

        <section className="rounded-xl border bg-white p-4 shadow-xs">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="flex items-center gap-2 font-bold text-gray-900">
              <History className="h-4 w-4 text-green-700" />
              Últimas ventas de hoy
            </h3>
            <div className="flex items-center gap-3">
              {rol === 'owner' && (
                <a
                  href={`/api/export/ventas?store_id=${storeId}&from=${today}&to=${today}&format=xlsx`}
                  className="text-xs font-semibold text-green-700 hover:underline"
                >
                  Excel de hoy
                </a>
              )}
              <Link
                href="/panel"
                className="text-xs font-semibold text-green-700 hover:underline"
              >
                Ver historial completo
              </Link>
            </div>
          </div>
          {ultimas.length === 0 ? (
            <p className="text-sm text-gray-500">
              Todavía no registraste ventas hoy.
            </p>
          ) : (
            <div className="divide-y">
              {ultimas.map((o) => (
                <Link
                  key={o.id}
                  href={`/panel/pedidos/${o.id}`}
                  className="flex items-center justify-between gap-3 py-2.5 text-sm hover:bg-gray-50"
                >
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-gray-900">
                      #{o.numero ?? o.id.slice(0, 6)} · {o.cliente_nombre}
                    </p>
                    <p className="text-[11px] text-gray-500">
                      {formatRelativeTime(o.created_at)} ·{' '}
                      {metodoLabel(o.metodo_pago)}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-mono font-bold text-gray-900">
                      {formatPrice(Number(o.total || 0))}
                    </p>
                    {o.metodo_pago === 'fiado' && (
                      <span className="text-[10px] font-bold uppercase text-amber-600">
                        Fiado
                      </span>
                    )}
                  </div>
                </Link>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Barra móvil de cobro */}
      {lines.length > 0 && !ticket && !fiadoOpen && (
        <div className="fixed bottom-16 left-0 right-0 z-30 border-t bg-white p-3 shadow-[0_-4px_16px_rgba(0,0,0,0.08)] lg:hidden">
          <button
            type="button"
            onClick={() => setMobileCartOpen(true)}
            className="flex w-full items-center justify-between rounded-xl bg-green-700 px-4 py-3 text-white"
          >
            <span className="flex items-center gap-2 text-sm font-semibold">
              <ShoppingBag className="h-4 w-4" />
              {itemCount} {itemCount === 1 ? 'producto' : 'productos'}
            </span>
            <span className="flex items-center gap-2 text-base font-bold">
              {formatPrice(total)}
              <ArrowRight className="h-4 w-4" />
            </span>
          </button>
        </div>
      )}

      {/* Carrito móvil */}
      {mobileCartOpen && !fiadoOpen && (
        <div className="fixed inset-0 z-50 flex items-end bg-black/40 p-3 lg:hidden">
          <div className="max-h-[92vh] w-full overflow-y-auto rounded-2xl bg-white p-4 shadow-xl">
            {renderCheckout(true)}
          </div>
        </div>
      )}

      {/* Pantalla de fiado para el cliente (bloquea el panel) */}
      {fiadoOpen && (
        <div className="fixed inset-0 z-[100] overflow-y-auto bg-stone-100">
          <div className="mx-auto min-h-screen w-full max-w-lg bg-white p-5 sm:my-6 sm:min-h-0 sm:rounded-2xl sm:shadow-xl">
            <div className="flex items-center justify-between gap-3 border-b pb-3">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wide text-emerald-700">
                  Modo cliente protegido
                </p>
                <h3 className="text-xl font-bold text-gray-900">{storeName}</h3>
              </div>
              <ShieldCheck className="h-7 w-7 text-emerald-700" />
            </div>

            {ticket ? (
              <div className="mt-5 text-center">
                <CheckCircle2 className="mx-auto h-14 w-14 text-emerald-600" />
                <h3 className="mt-2 text-2xl font-bold text-gray-900">
                  Fiado registrado
                </h3>
                <p className="text-sm text-gray-500">
                  #{ticket.numero ?? ticket.id.slice(0, 8)} · {storeName}
                </p>

                <div className="my-5 space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-4 text-left text-sm text-amber-900">
                  <p className="flex justify-between">
                    <span>Total</span>
                    <strong>{formatPrice(Number(ticket.total || 0))}</strong>
                  </p>
                  <p className="flex justify-between">
                    <span>Inicial</span>
                    <strong>
                      {formatPrice(Number(ticket.fiado_inicial || 0))}
                    </strong>
                  </p>
                  <p className="flex justify-between text-base font-bold">
                    <span>Saldo</span>
                    <span>
                      {formatPrice(
                        Math.max(
                          0,
                          Number(ticket.total || 0) -
                            Number(ticket.fiado_inicial || 0),
                        ),
                      )}
                    </span>
                  </p>
                  <p className="flex justify-between">
                    <span>Vence</span>
                    <strong>{formatDateOnly(ticket.fiado_vencimiento)}</strong>
                  </p>
                </div>

                <p className="text-xs text-gray-500">
                  Mostrale esta pantalla al vendedor. Él va a desbloquear la
                  tablet con su PIN.
                </p>

                <Button
                  type="button"
                  size="lg"
                  className="mt-4 w-full bg-emerald-700 hover:bg-emerald-800"
                  onClick={() => {
                    setUnlockError(null);
                    setPin('');
                    setUnlockOpen(true);
                  }}
                >
                  Volver al mostrador
                </Button>
              </div>
            ) : (
              <>
                <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3">
                  <p className="text-xs font-semibold uppercase tracking-wide text-amber-700">
                    Fiado
                  </p>
                  <p className="text-2xl font-bold text-amber-900">
                    {formatPrice(total)}
                  </p>
                  <div className="mt-2 space-y-1 border-t border-amber-200 pt-2 text-xs text-amber-900">
                    {lines.map((line) => (
                      <div key={line.key} className="flex justify-between">
                        <span>
                          {line.cantidad} x {line.nombre}
                        </span>
                        <span>{formatPrice(line.precio * line.cantidad)}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="mt-4 space-y-3">
                  <div>
                    <label className="mb-1 block text-sm font-semibold text-gray-800">
                      ¿Cómo te llamás?
                    </label>
                    <Input
                      value={clienteNombre}
                      onChange={(e) => setClienteNombre(e.target.value)}
                      placeholder="Nombre y apellido"
                      className="h-11 text-base"
                      autoFocus
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-sm font-semibold text-gray-800">
                      Teléfono / WhatsApp
                    </label>
                    <Input
                      value={clienteTelefono}
                      onChange={(e) => setClienteTelefono(e.target.value)}
                      placeholder="0412-1234567"
                      inputMode="tel"
                      className="h-11 text-base"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-sm font-semibold text-gray-800">
                      ¿Cuándo vas a pagar?
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                      {plazoOptions.map((dias) => (
                        <button
                          key={dias}
                          type="button"
                          onClick={() => {
                            setFiadoPlazo(String(dias));
                            setFiadoVencimiento('');
                          }}
                          className={cn(
                            'rounded-lg border px-2 py-2 text-sm font-semibold',
                            fiadoPlazo === String(dias)
                              ? 'border-amber-500 bg-amber-50 text-amber-900'
                              : 'border-gray-200 bg-white text-gray-700',
                          )}
                        >
                          {dias} días
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => setFiadoPlazo('custom')}
                        className={cn(
                          'rounded-lg border px-2 py-2 text-sm font-semibold',
                          fiadoPlazo === 'custom'
                            ? 'border-amber-500 bg-amber-50 text-amber-900'
                            : 'border-gray-200 bg-white text-gray-700',
                        )}
                      >
                        Otra fecha
                      </button>
                    </div>
                    {fiadoPlazo === 'custom' ? (
                      <input
                        type="date"
                        min={today}
                        value={fiadoVencimiento || vencimiento}
                        onChange={(e) => setFiadoVencimiento(e.target.value)}
                        className="mt-2 h-11 w-full rounded-md border border-gray-200 bg-white px-3 text-sm"
                      />
                    ) : (
                      <p className="mt-2 text-xs text-gray-500">
                        Vence el{' '}
                        <strong className="text-gray-800">
                          {formatDateOnly(vencimiento)}
                        </strong>
                      </p>
                    )}
                  </div>

                  <div className="rounded-xl border border-amber-200 bg-amber-50 p-3">
                    <p className="text-sm font-semibold text-amber-900">
                      ¿Querés dejar un inicial? (opcional)
                    </p>
                    <div className="mt-2 grid grid-cols-2 gap-2">
                      <Input
                        type="number"
                        step="0.01"
                        min="0"
                        value={abonoInicial}
                        onChange={(e) => setAbonoInicial(e.target.value)}
                        placeholder="0.00"
                        className="h-10 border-amber-200 bg-white text-sm"
                      />
                      <select
                        value={monedaInicial}
                        onChange={(e) =>
                          setMonedaInicial(e.target.value as 'VES' | 'USD')
                        }
                        className="h-10 rounded-md border border-amber-200 bg-white px-2 text-sm"
                      >
                        <option value="VES">Bolívares</option>
                        <option value="USD">Dólares</option>
                      </select>
                    </div>
                    {inicialNum > 0 && (
                      <div className="mt-2">
                        <label className="mb-1 block text-[11px] font-medium text-amber-800">
                          ¿Con qué pagás el inicial?
                        </label>
                        <select
                          value={metodoInicial}
                          onChange={(e) => setMetodoInicial(e.target.value)}
                          className="h-9 w-full rounded-md border border-amber-200 bg-white px-2 text-xs"
                        >
                          {PAYMENT_OPTIONS.map((m) => (
                            <option key={m} value={m}>
                              {metodoLabel(m)}
                            </option>
                          ))}
                        </select>
                        {monedaInicial === 'USD' && (
                          <p className="mt-1 text-[11px] text-amber-800">
                            ${inicialNum.toFixed(2)} ≈ {formatPrice(inicialVes)}
                          </p>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-between rounded-xl bg-gray-900 px-3 py-2.5 text-white">
                    <span className="text-sm">Saldo a fiar</span>
                    <span className="text-xl font-bold">
                      {formatPrice(saldoFiado)}
                    </span>
                  </div>

                  {inicialVes > total && (
                    <p className="text-xs font-semibold text-rose-600">
                      El inicial no puede superar el total.
                    </p>
                  )}
                  {monedaInicial === 'USD' && storeTasa <= 0 && inicialNum > 0 && (
                    <p className="text-xs font-semibold text-rose-600">
                      Configurá la tasa Bs./USD para cobrar en dólares.
                    </p>
                  )}

                  {error && (
                    <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-2.5 text-xs text-rose-800">
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>{error}</span>
                    </div>
                  )}

                  <Button
                    type="button"
                    size="lg"
                    disabled={submitting || lines.length === 0}
                    onClick={() => void submitSale('fiado')}
                    className="w-full bg-amber-600 text-base hover:bg-amber-700"
                  >
                    {submitting ? 'Registrando...' : 'Confirmar fiado'}
                  </Button>
                  <button
                    type="button"
                    onClick={() => {
                      setUnlockError(null);
                      setPin('');
                      setUnlockOpen(true);
                    }}
                    className="w-full text-center text-xs font-medium text-gray-500 hover:text-gray-700"
                  >
                    Cancelar y volver al mostrador (PIN)
                  </button>
                </div>
              </>
            )}
          </div>

          {unlockOpen && (
            <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/60 p-4">
              <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl">
                <div className="text-center">
                  <ShieldCheck className="mx-auto h-10 w-10 text-emerald-600" />
                  <h3 className="mt-2 text-lg font-bold text-gray-900">
                    Desbloquear el panel
                  </h3>
                  <p className="text-xs text-gray-500">
                    Ingresá el PIN del vendedor. El cliente no lo ve.
                  </p>
                </div>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void unlockPanel();
                  }}
                  className="mt-4 space-y-3"
                >
                  <Input
                    type="password"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    maxLength={8}
                    value={pin}
                    onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
                    placeholder="••••••"
                    className="h-12 text-center text-xl tracking-[0.35em]"
                    autoFocus
                  />
                  {unlockError && (
                    <p className="rounded-lg border border-rose-200 bg-rose-50 p-2 text-xs text-rose-700">
                      {unlockError}
                    </p>
                  )}
                  <Button
                    type="submit"
                    size="lg"
                    className="w-full bg-emerald-700 hover:bg-emerald-800"
                    disabled={unlocking || pin.length < 4}
                  >
                    {unlocking ? 'Verificando...' : 'Desbloquear'}
                  </Button>
                  <button
                    type="button"
                    onClick={() => {
                      setUnlockOpen(false);
                      setPin('');
                      setUnlockError(null);
                    }}
                    className="w-full text-center text-xs text-gray-500 hover:text-gray-700"
                  >
                    Seguir en modo cliente
                  </button>
                </form>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Ticket / comprobante */}
      {ticket && !fiadoOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 print:hidden">
          <div className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-5 shadow-xl">
            <div className="text-center">
              <CheckCircle2 className="mx-auto h-12 w-12 text-green-600" />
              <h3 className="mt-2 text-xl font-bold text-gray-900">
                Venta registrada
              </h3>
              <p className="text-sm text-gray-500">
                #{ticket.numero ?? ticket.id.slice(0, 8)} ·{' '}
                {formatRelativeTime(ticket.created_at)}
              </p>
            </div>

            <div className="my-4 rounded-xl border bg-gray-50 p-3 text-sm">
              <div className="flex justify-between font-semibold">
                <span>{ticket.cliente_nombre}</span>
                <span>{metodoLabel(ticket.metodo_pago)}</span>
              </div>
              {ticket.cliente_telefono && (
                <p className="text-xs text-gray-500">{ticket.cliente_telefono}</p>
              )}
              <div className="mt-3 space-y-1 border-t pt-3">
                {ticket.items.map((item, idx) => (
                  <div
                    key={`${item.product_id ?? 'libre'}-${idx}`}
                    className="flex justify-between text-xs"
                  >
                    <span className="truncate pr-2">
                      {item.cantidad} x {item.nombre}
                    </span>
                    <span className="font-mono">
                      {formatPrice(Number(item.subtotal || 0))}
                    </span>
                  </div>
                ))}
              </div>
              <div className="mt-3 flex items-baseline justify-between border-t pt-3">
                <span className="font-semibold">Total</span>
                <span className="text-xl font-bold text-green-700">
                  {formatPrice(Number(ticket.total || 0))}
                </span>
              </div>
              {ticket.metodo_pago === 'fiado' && (
                <div className="mt-2 space-y-1 rounded-lg border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900">
                  <p className="flex justify-between">
                    <span>Inicial</span>
                    <span className="font-semibold">
                      {formatPrice(Number(ticket.fiado_inicial || 0))}
                    </span>
                  </p>
                  <p className="flex justify-between font-bold">
                    <span>Saldo</span>
                    <span>
                      {formatPrice(
                        Math.max(
                          0,
                          Number(ticket.total || 0) -
                            Number(ticket.fiado_inicial || 0),
                        ),
                      )}
                    </span>
                  </p>
                  <p className="flex justify-between">
                    <span>Vence</span>
                    <span className="font-semibold">
                      {formatDateOnly(ticket.fiado_vencimiento)}
                    </span>
                  </p>
                  <p className="pt-1">
                    Registrá el abono desde{' '}
                    <Link
                      href={rol === 'owner' ? '/panel/fiados' : '/panel'}
                      className="font-semibold underline"
                    >
                      Fiados
                    </Link>
                    .
                  </p>
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <Button type="button" variant="outline" onClick={() => window.print()}>
                <Printer className="mr-1.5 h-4 w-4" />
                Imprimir
              </Button>
              {ticket.cliente_telefono ? (
                <a
                  href={buildWhatsAppUrl(
                    ticket.cliente_telefono,
                    ticketMessage(ticket),
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-10 items-center justify-center rounded-md bg-green-600 px-4 text-sm font-medium text-white hover:bg-green-700"
                >
                  <MessageCircle className="mr-1.5 h-4 w-4" />
                  WhatsApp
                </a>
              ) : (
                <Link
                  href={`/panel/pedidos/${ticket.id}`}
                  className="inline-flex h-10 items-center justify-center rounded-md border px-4 text-sm font-medium text-gray-700 hover:bg-gray-50"
                >
                  Ver detalle
                </Link>
              )}
            </div>
            <Button
              type="button"
              className="mt-2 w-full bg-green-700 hover:bg-green-800"
              onClick={resetSale}
            >
              Nueva venta
            </Button>
          </div>
        </div>
      )}

      {/* Comprobante imprimible */}
      {ticket && (
        <div className="hidden print:block">
          <div className="mx-auto max-w-sm p-6 text-sm text-black">
            <h2 className="text-center text-lg font-bold">{storeName}</h2>
            <p className="mb-3 text-center text-xs">
              Venta #{ticket.numero ?? ticket.id.slice(0, 8)} ·{' '}
              {new Date(ticket.created_at).toLocaleString('es-VE', {
                timeZone: 'America/Caracas',
              })}
            </p>
            <p>
              Cliente: {ticket.cliente_nombre}
              {ticket.cliente_telefono ? ` · ${ticket.cliente_telefono}` : ''}
            </p>
            <p>Pago: {metodoLabel(ticket.metodo_pago)}</p>
            <table className="my-3 w-full border-collapse text-xs">
              <tbody>
                {ticket.items.map((item, idx) => (
                  <tr key={`${item.product_id ?? 'libre'}-${idx}`}>
                    <td className="py-0.5">
                      {item.cantidad} x {item.nombre}
                    </td>
                    <td className="py-0.5 text-right">
                      {formatPrice(Number(item.subtotal || 0))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="flex justify-between border-t pt-2 text-base font-bold">
              <span>Total</span>
              <span>{formatPrice(Number(ticket.total || 0))}</span>
            </p>
            {ticket.metodo_pago === 'fiado' && (
              <div className="mt-2 border-t pt-2 text-xs">
                <p className="flex justify-between">
                  <span>Inicial</span>
                  <span>{formatPrice(Number(ticket.fiado_inicial || 0))}</span>
                </p>
                <p className="flex justify-between font-bold">
                  <span>Saldo</span>
                  <span>
                    {formatPrice(
                      Math.max(
                        0,
                        Number(ticket.total || 0) -
                          Number(ticket.fiado_inicial || 0),
                      ),
                    )}
                  </span>
                </p>
                <p className="flex justify-between">
                  <span>Vence</span>
                  <span>{formatDateOnly(ticket.fiado_vencimiento)}</span>
                </p>
                <p className="mt-1 font-bold">*** VENTA A CRÉDITO ***</p>
              </div>
            )}
            <p className="mt-6 text-center text-[10px]">¡Gracias por su compra!</p>
          </div>
        </div>
      )}
    </>
  );
}
