'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  Bike,
  Check,
  CheckCircle2,
  Clock,
  MapPin,
  MessageCircle,
  Package,
  Phone,
  RefreshCw,
  Send,
  ShoppingBag,
  Store,
  XCircle,
  Copy,
} from 'lucide-react';
import type {
  ChatMessage,
  OrderStatus,
  SeguimientoData,
} from '@/types/bodega';
import { formatDate, formatPrice, STORE_TIME_ZONE } from '@/utils/format';
import { metodoLabel, normalizeVePhone } from '@/utils/whatsapp';
import { createClient } from '@/utils/supabase/client';
import { cn } from '@/utils/cn';

interface SeguimientoClientProps {
  orderId: string;
  token: string;
  initial: SeguimientoData;
}

const STATUS_LABEL: Record<OrderStatus, string> = {
  pendiente: 'Recibido',
  confirmado: 'Confirmado',
  preparando: 'Preparando',
  listo: 'Listo para retirar',
  en_camino: 'En camino',
  entregado: 'Entregado',
  cancelado: 'Cancelado',
};

const STATUS_TONE: Record<OrderStatus, string> = {
  pendiente: 'bg-amber-50 text-amber-800 border-amber-200',
  confirmado: 'bg-sky-50 text-sky-800 border-sky-200',
  preparando: 'bg-violet-50 text-violet-800 border-violet-200',
  listo: 'bg-teal-50 text-teal-800 border-teal-200',
  en_camino: 'bg-orange-50 text-orange-800 border-orange-200',
  entregado: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  cancelado: 'bg-rose-50 text-rose-800 border-rose-200',
};

function deliverySteps(tipo: 'delivery' | 'retiro') {
  if (tipo === 'retiro') {
    return [
      { key: 'pendiente', label: 'Recibido' },
      { key: 'confirmado', label: 'Confirmado' },
      { key: 'preparando', label: 'Preparando' },
      { key: 'listo', label: 'Listo' },
      { key: 'entregado', label: 'Entregado' },
    ];
  }
  return [
    { key: 'pendiente', label: 'Recibido' },
    { key: 'confirmado', label: 'Confirmado' },
    { key: 'preparando', label: 'Preparando' },
    { key: 'en_camino', label: 'En camino' },
    { key: 'entregado', label: 'Entregado' },
  ];
}

function timeOf(value: string) {
  return new Date(value).toLocaleTimeString('es-VE', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: STORE_TIME_ZONE,
  });
}

function friendlyError(message: string | undefined) {
  if (!message) return 'No pudimos completar la acción. Intentá de nuevo.';
  if (message.includes('Demasiados mensajes')) {
    return 'Enviaste muchos mensajes seguidos. Esperá unos minutos.';
  }
  if (message.includes('cancelado')) {
    return 'El pedido está cancelado y ya no admite mensajes.';
  }
  if (message.includes('no autorizado')) {
    return 'El enlace del pedido no es válido.';
  }
  return message;
}

export default function SeguimientoClient({
  orderId,
  token,
  initial,
}: SeguimientoClientProps) {
  const [data, setData] = useState<SeguimientoData>(initial);
  const [messages, setMessages] = useState<ChatMessage[]>(initial.messages);
  const [chatText, setChatText] = useState('');
  const [sending, setSending] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [showCancel, setShowCancel] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [chatError, setChatError] = useState<string | null>(null);
  const [lastSync, setLastSync] = useState<Date>(new Date());
  const [linkCopied, setLinkCopied] = useState(false);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const busyRef = useRef(false);

  const order = data.order;
  const store = data.store;
  const steps = deliverySteps(order.tipo);
  const currentIndex =
    order.estado === 'cancelado'
      ? -1
      : steps.findIndex((step) => step.key === order.estado);
  const isClosed = order.estado === 'cancelado';
  const isDone = order.estado === 'entregado';

  const scrollToBottom = useCallback(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, []);

  const refreshOrder = useCallback(async () => {
    const supabase = createClient();
    const { data: next, error: rpcError } = await supabase.rpc(
      'pedido_seguimiento',
      { p_order: orderId, p_token: token }
    );
    if (rpcError || !next) return;
    setData(next as unknown as SeguimientoData);
    setLastSync(new Date());
  }, [orderId, token]);

  const refreshChat = useCallback(
    async (markRead = false) => {
      const supabase = createClient();
      const { data: rows, error: rpcError } = await supabase.rpc(
        'pedido_chat_leer',
        { p_order: orderId, p_token: token }
      );
      if (rpcError) return;
      const next = (rows || []) as ChatMessage[];
      setMessages(next);
      if (markRead) setLastSync(new Date());
    },
    [orderId, token]
  );

  const refreshAll = useCallback(async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    try {
      await Promise.all([refreshOrder(), refreshChat()]);
    } finally {
      busyRef.current = false;
    }
  }, [refreshChat, refreshOrder]);

  useEffect(() => {
    void refreshChat(true);
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void refreshAll();
      }
    }, 15000);

    const onVisible = () => {
      if (document.visibilityState === 'visible') void refreshAll();
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [refreshAll, refreshChat]);

  useEffect(() => {
    scrollToBottom();
  }, [messages.length, scrollToBottom]);

  const sendMessage = async () => {
    const body = chatText.trim();
    if (!body || sending || isClosed) return;

    setSending(true);
    setChatError(null);
    const supabase = createClient();
    const { error: rpcError } = await supabase.rpc('pedido_chat_enviar', {
      p_order: orderId,
      p_token: token,
      p_nombre: order.cliente_nombre,
      p_body: body,
      p_photo: null,
    });

    if (rpcError) {
      setChatError(friendlyError(rpcError.message));
      setSending(false);
      return;
    }

    setChatText('');
    await refreshChat(true);
    setSending(false);
  };

  const handleSend = (event: React.FormEvent) => {
    event.preventDefault();
    void sendMessage();
  };

  const handleCancel = async () => {
    setCancelling(true);
    setError(null);
    const supabase = createClient();
    const { error: rpcError } = await supabase.rpc('pedido_cancelar_cliente', {
      p_order: orderId,
      p_token: token,
    });

    if (rpcError) {
      setError(friendlyError(rpcError.message));
      setCancelling(false);
      return;
    }

    setShowCancel(false);
    setCancelling(false);
    await refreshOrder();
  };

  const waUrl = `https://wa.me/${normalizeVePhone(store.whatsapp)}?text=${encodeURIComponent(
    `Hola ${store.nombre}, consulto por mi pedido #${order.numero ?? order.id.slice(0, 6)}.`
  )}`;

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setLinkCopied(true);
      window.setTimeout(() => setLinkCopied(false), 2000);
    } catch {
      window.prompt('Copiá este enlace:', window.location.href);
    }
  };

  return (
    <div className="min-h-screen bg-stone-50">
      <header className="border-b border-stone-200 bg-white">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            <div
              className="h-11 w-11 shrink-0 rounded-xl border border-stone-200 bg-emerald-50 bg-cover bg-center"
              style={
                store.logo_url
                  ? { backgroundImage: `url(${store.logo_url})` }
                  : undefined
              }
            >
              {!store.logo_url && (
                <span className="flex h-full w-full items-center justify-center text-lg font-black text-emerald-700">
                  {store.nombre.slice(0, 1).toUpperCase()}
                </span>
              )}
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">
                Seguimiento de pedido
              </p>
              <h1 className="text-lg font-bold text-stone-900">{store.nombre}</h1>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span
              className={cn(
                'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold',
                STATUS_TONE[order.estado]
              )}
              aria-live="polite"
            >
              {order.estado === 'en_camino' ? (
                <Bike className="h-3.5 w-3.5" />
              ) : order.estado === 'entregado' ? (
                <CheckCircle2 className="h-3.5 w-3.5" />
              ) : order.estado === 'cancelado' ? (
                <XCircle className="h-3.5 w-3.5" />
              ) : (
                <Clock className="h-3.5 w-3.5" />
              )}
              {STATUS_LABEL[order.estado]}
            </span>
            <a
              href={waUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-800 hover:bg-emerald-100"
            >
              <MessageCircle className="h-3.5 w-3.5" />
              Escribir a la bodega
            </a>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-5 px-4 py-6 sm:px-6">
        <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm sm:p-6">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">
                Pedido
              </p>
              <h2 className="font-mono text-3xl font-black tracking-tight text-stone-900">
                #{order.numero ?? order.id.slice(0, 6)}
              </h2>
              <p className="mt-1 text-sm text-stone-500">
                Creado el {formatDate(order.created_at)}
              </p>
            </div>
            <div className="text-right">
              <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">
                Total confirmado
              </p>
              <p className="text-2xl font-black text-stone-900">
                {formatPrice(order.total)}
              </p>
              <p className="text-xs text-stone-500">
                {metodoLabel(order.metodo_pago)}
              </p>
            </div>
          </div>

          {order.estado === 'cancelado' ? (
            <div className="mt-5 flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
              <div>
                <p className="text-sm font-bold text-rose-900">
                  Este pedido fue cancelado
                </p>
                <p className="mt-0.5 text-xs text-rose-700">
                  {order.motivo_cancelacion ||
                    'La bodega canceló el pedido. Escribinos si necesitás ayuda.'}
                </p>
              </div>
            </div>
          ) : (
            <ol className="mt-6 grid grid-cols-5 gap-1.5">
              {steps.map((step, index) => {
                const complete = index <= currentIndex;
                const current = index === currentIndex;
                return (
                  <li key={step.key} className="min-w-0">
                    <div
                      className={cn(
                        'h-1.5 rounded-full transition-colors',
                        complete ? 'bg-emerald-600' : 'bg-stone-200'
                      )}
                    />
                    <p
                      className={cn(
                        'mt-2 truncate text-[11px] font-semibold sm:text-xs',
                        current
                          ? 'text-emerald-800'
                          : complete
                          ? 'text-stone-700'
                          : 'text-stone-400'
                      )}
                    >
                      {step.label}
                    </p>
                  </li>
                );
              })}
            </ol>
          )}

          {order.estado === 'en_camino' && order.repartidor_nombre && (
            <p className="mt-4 inline-flex items-center gap-2 rounded-lg bg-orange-50 px-3 py-2 text-xs font-semibold text-orange-900">
              <Bike className="h-4 w-4" />
              Tu pedido va con {order.repartidor_nombre}
            </p>
          )}

          {error && (
            <p className="mt-4 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
              {error}
            </p>
          )}

          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-stone-100 pt-4">
            <p className="inline-flex items-center gap-1.5 text-[11px] text-stone-400">
              <RefreshCw className="h-3 w-3" />
              Actualizado {timeOf(lastSync.toISOString())}
              <span className="ml-1 inline-block h-1.5 w-1.5 rounded-full bg-emerald-500" />
              En vivo
            </p>

            <div className="flex flex-wrap gap-2">
              {order.estado === 'pendiente' && (
                <button
                  type="button"
                  onClick={() => setShowCancel(true)}
                  className="rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                >
                  Cancelar pedido
                </button>
              )}
              <Link
                href={`/s/${store.slug}`}
                className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 px-3 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-50"
              >
                <Store className="h-3.5 w-3.5" />
                Volver a la tienda
              </Link>
            </div>
          </div>
        </section>

        <div className="grid gap-5 lg:grid-cols-[1.15fr_0.85fr]">
          <div className="space-y-5">
            <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
              <h3 className="flex items-center gap-2 text-sm font-bold text-stone-900">
                <ShoppingBag className="h-4 w-4 text-emerald-700" />
                Tu pedido
              </h3>
              <ul className="mt-3 divide-y divide-stone-100">
                {order.items.map((item, index) => (
                  <li
                    key={`${item.product_id}-${index}`}
                    className="flex items-start justify-between gap-3 py-2.5 text-sm"
                  >
                    <span className="text-stone-700">
                      <strong className="text-stone-900">{item.cantidad}x</strong>{' '}
                      {item.nombre}
                    </span>
                    <span className="shrink-0 font-mono text-xs font-semibold text-stone-700">
                      {formatPrice(item.subtotal)}
                    </span>
                  </li>
                ))}
              </ul>
              <div className="mt-3 flex justify-between border-t border-stone-200 pt-3 text-sm font-bold text-stone-900">
                <span>Total</span>
                <span>{formatPrice(order.total)}</span>
              </div>
              {order.notas && (
                <p className="mt-3 rounded-lg bg-amber-50 p-3 text-xs text-amber-900">
                  <strong>Nota:</strong> {order.notas}
                </p>
              )}
            </section>

            <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
              <h3 className="flex items-center gap-2 text-sm font-bold text-stone-900">
                <MapPin className="h-4 w-4 text-emerald-700" />
                {order.tipo === 'retiro' ? 'Retiro en bodega' : 'Entrega'}
              </h3>
              <p className="mt-2 text-sm text-stone-700">
                {order.tipo === 'retiro'
                  ? 'Retirá tu pedido en el mostrador de la bodega.'
                  : order.cliente_direccion}
              </p>
              {order.zona && (
                <p className="mt-1 text-xs text-stone-500">Zona: {order.zona}</p>
              )}
              <p className="mt-3 text-xs text-stone-500">
                Titular: {order.cliente_nombre}
              </p>
            </section>

            <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
              <h3 className="flex items-center gap-2 text-sm font-bold text-stone-900">
                <Clock className="h-4 w-4 text-emerald-700" />
                Historial
              </h3>
              <ol className="mt-4 space-y-4">
                {data.events.map((event, index) => {
                  const isLast = index === data.events.length - 1;
                  return (
                    <li key={`${event.estado}-${event.created_at}`} className="relative pl-6">
                      {index < data.events.length - 1 && (
                        <span className="absolute left-[5px] top-3 h-full w-px bg-stone-200" />
                      )}
                      <span
                        className={cn(
                          'absolute left-0 top-1 h-3 w-3 rounded-full border-2 border-white',
                          isLast ? 'bg-emerald-600' : 'bg-stone-300'
                        )}
                      />
                      <p className="text-sm font-semibold text-stone-800">
                        {STATUS_LABEL[(event.estado as OrderStatus) ?? 'pendiente'] ??
                          event.estado}
                      </p>
                      <p className="text-[11px] text-stone-500">
                        {formatDate(event.created_at)} · {timeOf(event.created_at)}
                      </p>
                      {event.motivo && (
                        <p className="mt-1 text-xs italic text-stone-500">
                          «{event.motivo}»
                        </p>
                      )}
                    </li>
                  );
                })}
              </ol>
            </section>
          </div>

          <section className="flex h-[520px] flex-col rounded-2xl border border-stone-200 bg-white shadow-sm lg:sticky lg:top-5 lg:h-[calc(100vh-40px)] lg:max-h-[640px]">
            <div className="flex items-center justify-between border-b border-stone-100 p-4">
              <div>
                <h3 className="flex items-center gap-2 text-sm font-bold text-stone-900">
                  <MessageCircle className="h-4 w-4 text-emerald-700" />
                  Chat con la bodega
                </h3>
                <p className="mt-0.5 text-[11px] text-stone-500">
                  Escribinos si tenés una duda sobre el pedido.
                </p>
              </div>
              {isDone && (
                <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                  Entregado
                </span>
              )}
            </div>

            <div className="flex-1 space-y-3 overflow-y-auto bg-stone-50/60 p-4">
              {messages.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center text-center">
                  <MessageCircle className="h-10 w-10 text-stone-300" />
                  <p className="mt-2 text-sm font-semibold text-stone-600">
                    Todavía no hay mensajes
                  </p>
                  <p className="mt-1 max-w-[220px] text-xs text-stone-400">
                    Podés escribirle a la bodega por acá. Te responderán a la
                    brevedad.
                  </p>
                </div>
              ) : (
                messages.map((message) => {
                  const mine = message.autor === 'cliente';
                  return (
                    <div
                      key={message.id}
                      className={cn('flex', mine ? 'justify-end' : 'justify-start')}
                    >
                      <div
                        className={cn(
                          'max-w-[85%] rounded-2xl px-3.5 py-2 text-sm shadow-sm',
                          mine
                            ? 'rounded-br-md bg-emerald-700 text-white'
                            : 'rounded-bl-md border border-stone-200 bg-white text-stone-800'
                        )}
                      >
                        {!mine && (
                          <p className="mb-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-700">
                            {message.autor_nombre || 'Bodega'}
                          </p>
                        )}
                        <p className="whitespace-pre-wrap break-words">{message.body}</p>
                        <p
                          className={cn(
                            'mt-1 text-right text-[10px]',
                            mine ? 'text-emerald-100' : 'text-stone-400'
                          )}
                        >
                          {timeOf(message.created_at)}
                        </p>
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={bottomRef} />
            </div>

            {chatError && (
              <p className="border-t border-rose-100 bg-rose-50 px-4 py-2 text-[11px] text-rose-700">
                {chatError}
              </p>
            )}

            {isClosed ? (
              <p className="border-t border-stone-100 p-4 text-center text-xs text-stone-500">
                El pedido está cancelado. El chat quedó cerrado.
              </p>
            ) : (
              <form
                onSubmit={handleSend}
                className="flex items-end gap-2 border-t border-stone-100 p-3"
              >
                <textarea
                  value={chatText}
                  onChange={(event) => setChatText(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && !event.shiftKey) {
                      event.preventDefault();
                      void sendMessage();
                    }
                  }}
                  rows={1}
                  maxLength={1000}
                  placeholder="Escribí un mensaje…"
                  className="max-h-28 min-h-[42px] flex-1 resize-none rounded-xl border border-stone-300 px-3 py-2.5 text-sm focus:border-emerald-600 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={sending || !chatText.trim()}
                  className="inline-flex h-[42px] w-[42px] items-center justify-center rounded-xl bg-emerald-700 text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:bg-stone-300"
                  aria-label="Enviar mensaje"
                >
                  <Send className="h-4 w-4" />
                </button>
              </form>
            )}
          </section>
        </div>

        <div className="flex flex-col items-center gap-2 pb-6">
          <button
            type="button"
            onClick={() => void copyLink()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-[11px] font-semibold text-stone-600 hover:bg-stone-50"
          >
            {linkCopied ? (
              <Check className="h-3.5 w-3.5 text-emerald-600" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
            {linkCopied ? 'Enlace copiado' : 'Copiar enlace de seguimiento'}
          </button>
          <p className="text-center text-[11px] text-stone-400">
            Guardá este enlace: es privado y te permite seguir tu pedido y
            chatear con la bodega.
          </p>
        </div>
      </main>

      {showCancel && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl">
            <h3 className="flex items-center gap-2 text-lg font-bold text-stone-900">
              <AlertTriangle className="h-5 w-5 text-rose-600" />
              Cancelar pedido
            </h3>
            <p className="mt-2 text-sm text-stone-600">
              ¿Seguro que querés cancelar el pedido? Esta acción no se puede
              deshacer. Si ya pagaste, coordiná con la bodega por el chat.
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCancel(false)}
                className="rounded-lg border border-stone-300 px-3 py-2 text-sm font-semibold text-stone-700 hover:bg-stone-50"
              >
                Volver
              </button>
              <button
                type="button"
                onClick={() => void handleCancel()}
                disabled={cancelling}
                className="rounded-lg bg-rose-600 px-3 py-2 text-sm font-bold text-white hover:bg-rose-700 disabled:bg-rose-300"
              >
                {cancelling ? 'Cancelando…' : 'Sí, cancelar'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
