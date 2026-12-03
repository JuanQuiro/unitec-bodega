/**
 * Zona horaria fija de la tienda. El servidor de Vercel corre en UTC y el
 * navegador del cliente en su zona local; sin esto, la fecha renderizada en
 * el HTML del servidor no coincide con la del cliente y React falla la
 * hidratación (los botones quedan sin eventos).
 */
export const STORE_TIME_ZONE = 'America/Caracas';

// Fecha YYYY-MM-DD en la zona de la tienda (no en UTC del servidor).
export function todayInStoreTZ(date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: STORE_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

// Venezuela no tiene horario de verano: UTC-04:00 todo el año.
export function storeDayStart(date: string): string {
  return `${date}T00:00:00-04:00`;
}

export function storeDayEnd(date: string): string {
  return `${date}T23:59:59.999-04:00`;
}

export function formatPrice(price: number): string {
  return `Bs. ${price.toFixed(2)}`;
}

export function formatDate(dateString: string): string {
  const date = new Date(dateString);
  return date.toLocaleDateString('es-VE', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: STORE_TIME_ZONE,
  });
}

// Fecha sin hora para columnas date (YYYY-MM-DD), sin corrimiento de zona.
export function formatDateOnly(date: string | null | undefined): string {
  if (!date) return '—';
  const [y, m, d] = date.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

export function formatDateShort(dateString: string): string {
  const date = new Date(dateString);
  return date.toLocaleDateString('es-VE', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: STORE_TIME_ZONE,
  });
}

export function formatRelativeTime(dateString: string): string {
  const date = new Date(dateString);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  if (diffMs < 0) return 'hace un momento';

  const diffSec = Math.floor(diffMs / 1000);
  const diffMin = Math.floor(diffSec / 60);
  const diffHours = Math.floor(diffMin / 60);
  const diffDays = Math.floor(diffHours / 24);

  if (diffSec < 45) return 'hace unos segundos';
  if (diffMin < 60) return `hace ${diffMin} min`;
  if (diffHours === 1) return 'hace 1 hora';
  if (diffHours < 24) return `hace ${diffHours} horas`;
  if (diffDays === 1) return 'ayer';
  if (diffDays < 7) return `hace ${diffDays} días`;
  return formatDateShort(dateString);
}

export function isOrderDelayed(dateString: string, minutesThreshold = 25): boolean {
  const date = new Date(dateString);
  const now = new Date();
  const diffMin = (now.getTime() - date.getTime()) / (1000 * 60);
  return diffMin > minutesThreshold;
}

export function formatWhatsAppNumber(phone: string): string {
  return phone.replace(/[^\d]/g, '');
}
