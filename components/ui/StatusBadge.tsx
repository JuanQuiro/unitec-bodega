import { OrderStatus } from '@/types/bodega';
import { cn } from '@/utils/cn';
import {
  Clock,
  CheckCircle2,
  Package,
  Bike,
  Check,
  XCircle,
  ShoppingBag,
} from 'lucide-react';

const statusConfig: Record<
  OrderStatus,
  { label: string; className: string; dotColor: string; icon: typeof Clock }
> = {
  pendiente: {
    label: 'Pendiente',
    className: 'bg-amber-50 text-amber-800 border-amber-200',
    dotColor: 'bg-amber-500',
    icon: Clock,
  },
  confirmado: {
    label: 'Confirmado',
    className: 'bg-sky-50 text-sky-800 border-sky-200',
    dotColor: 'bg-sky-500',
    icon: Check,
  },
  preparando: {
    label: 'Preparando',
    className: 'bg-purple-50 text-purple-800 border-purple-200',
    dotColor: 'bg-purple-500',
    icon: Package,
  },
  listo: {
    label: 'Listo para retiro',
    className: 'bg-teal-50 text-teal-800 border-teal-200',
    dotColor: 'bg-teal-500',
    icon: ShoppingBag,
  },
  en_camino: {
    label: 'En camino',
    className: 'bg-orange-50 text-orange-800 border-orange-200',
    dotColor: 'bg-orange-500',
    icon: Bike,
  },
  entregado: {
    label: 'Entregado',
    className: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    dotColor: 'bg-emerald-500',
    icon: CheckCircle2,
  },
  cancelado: {
    label: 'Cancelado',
    className: 'bg-rose-50 text-rose-800 border-rose-200',
    dotColor: 'bg-rose-500',
    icon: XCircle,
  },
};

interface StatusBadgeProps {
  status: OrderStatus;
  className?: string;
  showIcon?: boolean;
}

export function StatusBadge({
  status,
  className,
  showIcon = true,
}: StatusBadgeProps) {
  const config = statusConfig[status] || {
    label: status,
    className: 'bg-gray-100 text-gray-800 border-gray-200',
    dotColor: 'bg-gray-400',
    icon: Clock,
  };

  const Icon = config.icon;

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold shadow-xs transition-colors',
        config.className,
        className
      )}
    >
      {showIcon && <Icon className="h-3.5 w-3.5" />}
      {config.label}
    </span>
  );
}
