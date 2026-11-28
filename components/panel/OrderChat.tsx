'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { MessageCircle, Send } from 'lucide-react';
import type { ChatMessage } from '@/types/bodega';
import { createClient } from '@/utils/supabase/client';
import { STORE_TIME_ZONE } from '@/utils/format';
import { cn } from '@/utils/cn';

interface OrderChatProps {
  orderId: string;
  storeId: string;
  clienteNombre: string;
  actorNombre: string;
  initialMessages?: ChatMessage[];
  canReply?: boolean;
}

function timeOf(value: string) {
  return new Date(value).toLocaleTimeString('es-VE', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: STORE_TIME_ZONE,
  });
}

export default function OrderChat({
  orderId,
  storeId,
  clienteNombre,
  actorNombre,
  initialMessages = [],
  canReply = true,
}: OrderChatProps) {
  const [messages, setMessages] = useState<ChatMessage[]>(initialMessages);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const busyRef = useRef(false);

  const load = useCallback(async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    try {
      const supabase = createClient();
      const { data, error: loadError } = await supabase
        .from('bodega_messages')
        .select('*')
        .eq('order_id', orderId)
        .order('created_at', { ascending: true });

      if (!loadError && data) {
        setMessages(data as ChatMessage[]);
      }

      if (canReply) {
        await supabase.rpc('chat_marcar_leido', { p_order_id: orderId });
      }
    } finally {
      busyRef.current = false;
    }
  }, [canReply, orderId]);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, 15000);

    const onVisible = () => {
      if (document.visibilityState === 'visible') void load();
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [load]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [messages.length]);

  const send = async () => {
    const body = text.trim();
    if (!body || sending || !canReply) return;

    setSending(true);
    setError(null);
    const supabase = createClient();
    const { error: insertError } = await supabase
      .from('bodega_messages')
      .insert({
        store_id: storeId,
        order_id: orderId,
        autor: 'bodega',
        autor_nombre: actorNombre,
        body,
      } as never);

    if (insertError) {
      setError('No pudimos enviar el mensaje. Intentá de nuevo.');
      setSending(false);
      return;
    }

    setText('');
    await load();
    setSending(false);
  };

  return (
    <div className="rounded-xl border bg-white shadow-xs">
      <div className="flex items-center justify-between border-b border-gray-100 p-4">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-bold text-gray-900">
            <MessageCircle className="h-4 w-4 text-emerald-700" />
            Chat con {clienteNombre}
          </h3>
          <p className="mt-0.5 text-[11px] text-gray-500">
            {canReply
              ? 'Respondé dudas del pedido sin salir del panel.'
              : 'Solo lectura para repartidores.'}
          </p>
        </div>
        <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-semibold text-gray-600">
          {messages.length} {messages.length === 1 ? 'mensaje' : 'mensajes'}
        </span>
      </div>

      <div className="max-h-72 space-y-2 overflow-y-auto bg-gray-50/60 p-4">
        {messages.length === 0 ? (
          <p className="py-6 text-center text-xs text-gray-400">
            Todavía no hay mensajes con el cliente.
          </p>
        ) : (
          messages.map((message) => {
            const mine = message.autor === 'bodega';
            return (
              <div
                key={message.id}
                className={cn('flex', mine ? 'justify-end' : 'justify-start')}
              >
                <div
                  className={cn(
                    'max-w-[85%] rounded-2xl px-3 py-2 text-sm',
                    mine
                      ? 'rounded-br-md bg-emerald-700 text-white'
                      : 'rounded-bl-md border border-gray-200 bg-white text-gray-800'
                  )}
                >
                  {!mine && (
                    <p className="mb-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-700">
                      {message.autor_nombre || 'Cliente'}
                    </p>
                  )}
                  <p className="whitespace-pre-wrap break-words">{message.body}</p>
                  <p
                    className={cn(
                      'mt-1 text-right text-[10px]',
                      mine ? 'text-emerald-100' : 'text-gray-400'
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

      {error && (
        <p className="border-t border-rose-100 bg-rose-50 px-4 py-2 text-[11px] text-rose-700">
          {error}
        </p>
      )}

      {canReply ? (
        <div className="flex items-end gap-2 border-t border-gray-100 p-3">
          <textarea
            value={text}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                void send();
              }
            }}
            rows={1}
            maxLength={1000}
            placeholder="Escribile al cliente…"
            className="max-h-24 min-h-[40px] flex-1 resize-none rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => void send()}
            disabled={sending || !text.trim()}
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-700 text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:bg-gray-300"
            aria-label="Enviar mensaje"
          >
            <Send className="h-4 w-4" />
          </button>
        </div>
      ) : (
        <p className="border-t border-gray-100 p-3 text-center text-[11px] text-gray-500">
          El repartidor no puede escribir en el chat.
        </p>
      )}
    </div>
  );
}
