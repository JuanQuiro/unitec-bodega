'use client';

import { useEffect, useState, type ReactNode } from 'react';
import type { Order, OrderStatus } from '@/types/bodega';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { Button } from '@/components/ui/Button/Button';
import { cn } from '@/utils/cn';
import {
  STATUS_LABELS,
  reverseImpactNotes,
  stockImpact,
  stockImpactDoneText,
  stockImpactText,
} from '@/utils/orderStatus';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  History,
  Info,
  MessageCircle,
  Undo2,
  XCircle,
} from 'lucide-react';

function orderLabel(order: Order) {
  return order.numero
    ? `#${order.numero}`
    : `#${order.id.slice(0, 6)}`;
}

function ModalFrame({
  children,
  onClose,
  icon,
  title,
  subtitle,
}: {
  children: ReactNode;
  onClose: () => void;
  icon: ReactNode;
  title: string;
  subtitle?: string;
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = previous;
    };
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white shadow-2xl animate-in fade-in zoom-in-95">
        <div className="flex items-start justify-between gap-3 border-b border-gray-100 px-6 py-4">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gray-100">
              {icon}
            </div>
            <div>
              <h3 className="text-base font-bold text-gray-900">{title}</h3>
              {subtitle && (
                <p className="mt-0.5 text-xs text-gray-500">{subtitle}</p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1.5 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-600"
            aria-label="Cerrar"
          >
            <XCircle className="h-5 w-5" />
          </button>
        </div>
        <div className="px-6 py-5">{children}</div>
      </div>
    </div>
  );
}

function TransitionRow({
  from,
  to,
}: {
  from: OrderStatus;
  to: OrderStatus;
}) {
  return (
    <div className="flex items-center justify-center gap-3 rounded-xl border border-gray-200 bg-gray-50 px-4 py-3">
      <StatusBadge status={from} />
      <ArrowRight className="h-4 w-4 text-gray-400" />
      <StatusBadge status={to} />
    </div>
  );
}

function ImpactList({
  notes,
  tone = 'neutral',
}: {
  notes: string[];
  tone?: 'neutral' | 'warning';
}) {
  return (
    <div
      className={cn(
        'rounded-xl border p-3.5 text-xs',
        tone === 'warning'
          ? 'border-amber-200 bg-amber-50 text-amber-950'
          : 'border-sky-200 bg-sky-50 text-sky-950'
      )}
    >
      <div className="mb-1.5 flex items-center gap-1.5 font-bold">
        <Info className="h-4 w-4 shrink-0" />
        Qué va a pasar
      </div>
      <ul className="space-y-1">
        {notes.map((note) => (
          <li key={note} className="flex gap-1.5">
            <span className="mt-[5px] h-1 w-1 shrink-0 rounded-full bg-current opacity-60" />
            <span>{note}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function SuccessPanel({
  order,
  from,
  to,
  motivo,
  waUrl,
  onClose,
  onNotify,
}: {
  order: Order;
  from: OrderStatus;
  to: OrderStatus;
  motivo?: string;
  waUrl: string | null;
  onClose: () => void;
  onNotify?: () => void;
}) {
  return (
    <div className="space-y-4">
      <div className="flex flex-col items-center gap-2 py-2 text-center">
        <div className="flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100">
          <CheckCircle2 className="h-8 w-8 text-emerald-600" />
        </div>
        <h4 className="text-lg font-bold text-gray-900">Cambio aplicado</h4>
        <p className="text-sm text-gray-600">
          El pedido {orderLabel(order)} quedó registrado en el historial.
        </p>
      </div>

      <TransitionRow from={from} to={to} />

      <div className="rounded-xl border border-gray-200 bg-white p-3.5 text-xs text-gray-600">
        <div className="flex items-center gap-1.5 font-semibold text-gray-800">
          <History className="h-4 w-4 text-gray-500" />
          Evento guardado
        </div>
        <p className="mt-1">
          {STATUS_LABELS[from]} → <strong>{STATUS_LABELS[to]}</strong>
          {motivo ? ` · Motivo: ${motivo}` : ''}
        </p>
        <p className="mt-1 text-gray-500">
          {stockImpactDoneText(stockImpact(from, to))}
        </p>
      </div>

      {waUrl && (
        <a
          href={waUrl}
          target="_blank"
          rel="noopener noreferrer"
          onClick={onNotify}
          className="flex w-full items-center justify-center gap-2 rounded-lg border border-green-300 bg-green-50 px-4 py-2.5 text-sm font-bold text-green-800 transition-colors hover:bg-green-100"
        >
          <MessageCircle className="h-4 w-4" />
          Notificar al cliente por WhatsApp
        </a>
      )}

      <Button
        type="button"
        variant="outline"
        className="w-full"
        onClick={onClose}
      >
        Cerrar
      </Button>
    </div>
  );
}

export interface StatusChangeModalProps {
  open: boolean;
  order: Order;
  from: OrderStatus;
  to: OrderStatus;
  loading: boolean;
  error: string | null;
  success: boolean;
  result: Order | null;
  waUrl: string | null;
  onClose: () => void;
  onConfirm: (motivo: string) => void;
}

export function StatusChangeModal({
  open,
  order,
  from,
  to,
  loading,
  error,
  success,
  result,
  waUrl,
  onClose,
  onConfirm,
}: StatusChangeModalProps) {
  const [motivo, setMotivo] = useState('');

  if (!open) return null;

  const effective = result ?? order;

  return (
    <ModalFrame
      onClose={onClose}
      icon={<ArrowRight className="h-5 w-5 text-sky-600" />}
      title={success ? 'Cambio aplicado' : 'Confirmar cambio de estado'}
      subtitle={`Pedido ${orderLabel(order)} · ${order.cliente_nombre}`}
    >
      {success ? (
        <SuccessPanel
          order={effective}
          from={from}
          to={to}
          motivo={motivo.trim() || undefined}
          waUrl={waUrl}
          onClose={onClose}
        />
      ) : (
        <div className="space-y-4">
          <TransitionRow from={from} to={to} />

          <ImpactList
            notes={[
              stockImpactText(stockImpact(from, to)),
              'El cambio queda registrado en el historial con tu usuario.',
              to === 'entregado'
                ? 'El pedido se marcará como finalizado; después podés notificar al cliente.'
                : 'Podés notificar al cliente por WhatsApp al terminar.',
            ]}
          />

          <div>
            <label className="block text-xs font-semibold text-gray-700">
              Nota para el historial (opcional)
            </label>
            <textarea
              value={motivo}
              onChange={(event) => setMotivo(event.target.value)}
              rows={2}
              maxLength={300}
              placeholder="Ej: pedido revisado por el turno de la mañana"
              className="mt-1 w-full rounded-lg border border-gray-300 p-2.5 text-sm text-gray-900 focus:border-green-600 focus:outline-hidden"
            />
          </div>

          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={loading}
            >
              Volver
            </Button>
            <Button
              type="button"
              onClick={() => onConfirm(motivo.trim())}
              disabled={loading}
              className="bg-green-700 font-bold text-white hover:bg-green-800"
            >
              {loading ? 'Confirmando…' : 'Confirmar cambio'}
            </Button>
          </div>
        </div>
      )}
    </ModalFrame>
  );
}

export interface ReverseStatusModalProps {
  open: boolean;
  order: Order;
  options: OrderStatus[];
  loading: boolean;
  error: string | null;
  success: boolean;
  result: Order | null;
  waUrl: string | null;
  onClose: () => void;
  onConfirm: (target: OrderStatus, motivo: string) => void;
}

export function ReverseStatusModal({
  open,
  order,
  options,
  loading,
  error,
  success,
  result,
  waUrl,
  onClose,
  onConfirm,
}: ReverseStatusModalProps) {
  const [target, setTarget] = useState<OrderStatus>(
    options[0] ?? 'pendiente'
  );
  const [motivo, setMotivo] = useState('');

  if (!open) return null;

  const isReactivate = order.estado === 'cancelado';
  const effective = result ?? order;
  const reasonReady = motivo.trim().length >= 3;

  return (
    <ModalFrame
      onClose={onClose}
      icon={<Undo2 className="h-5 w-5 text-orange-600" />}
      title={success ? 'Reverso aplicado' : isReactivate ? 'Reactivar pedido' : 'Revertir estado'}
      subtitle={`Pedido ${orderLabel(order)} · ${order.cliente_nombre}`}
    >
      {success ? (
        <SuccessPanel
          order={effective}
          from={order.estado}
          to={target}
          motivo={motivo.trim() || undefined}
          waUrl={waUrl}
          onClose={onClose}
        />
      ) : (
        <div className="space-y-4">
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-950">
            <div className="mb-1 flex items-center gap-1.5 font-bold">
              <AlertTriangle className="h-4 w-4" />
              Acción sensible
            </div>
            <p>
              El reverso no borra el evento anterior. Queda registrado en el
              historial con el motivo que escribas.
            </p>
          </div>

          <div>
            <span className="mb-1.5 block text-xs font-semibold text-gray-700">
              Volver a
            </span>
            <div className="space-y-2">
              {options.map((option) => {
                const selected = target === option;
                return (
                  <button
                    key={option}
                    type="button"
                    onClick={() => setTarget(option)}
                    aria-pressed={selected}
                    className={cn(
                      'w-full rounded-xl border p-3 text-left transition-colors',
                      selected
                        ? 'border-orange-400 bg-orange-50 ring-2 ring-orange-100'
                        : 'border-gray-200 bg-white hover:border-gray-300 hover:bg-gray-50'
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <StatusBadge status={option} />
                      <span
                        className={cn(
                          'h-4 w-4 rounded-full border-2',
                          selected
                            ? 'border-orange-500 bg-orange-500'
                            : 'border-gray-300 bg-white'
                        )}
                      />
                    </div>
                    <ul className="mt-2 space-y-0.5 text-[11px] text-gray-600">
                      {reverseImpactNotes(order, option).map((note) => (
                        <li key={note} className="flex gap-1.5">
                          <span className="mt-[5px] h-1 w-1 shrink-0 rounded-full bg-gray-400" />
                          <span>{note}</span>
                        </li>
                      ))}
                    </ul>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-700">
              Motivo del reverso <span className="text-rose-600">*</span>
            </label>
            <textarea
              value={motivo}
              onChange={(event) => setMotivo(event.target.value)}
              rows={2}
              maxLength={300}
              placeholder="Ej: se marcó entregado por error; el cliente aún no recibió"
              className="mt-1 w-full rounded-lg border border-gray-300 p-2.5 text-sm text-gray-900 focus:border-orange-500 focus:outline-hidden"
            />
            <p className="mt-1 text-[10px] text-gray-500">
              Mínimo 3 caracteres. Queda visible en el historial del pedido.
            </p>
          </div>

          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={loading}
            >
              Volver
            </Button>
            <Button
              type="button"
              onClick={() => onConfirm(target, motivo.trim())}
              disabled={loading || !reasonReady}
              className="bg-orange-600 font-bold text-white hover:bg-orange-700"
            >
              {loading
                ? 'Revirtiendo…'
                : isReactivate
                  ? 'Reactivar pedido'
                  : 'Confirmar reverso'}
            </Button>
          </div>
        </div>
      )}
    </ModalFrame>
  );
}
