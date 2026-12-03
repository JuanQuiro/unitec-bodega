'use client';

import { useState } from 'react';
import { Lock, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/Button/Button';
import { Input } from '@/components/ui/Input/Input';

interface UnlockFormProps {
  storeId: string;
  storeName: string;
  next: string;
}

export default function UnlockForm({
  storeId,
  storeName,
  next,
}: UnlockFormProps) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const response = await fetch('/api/modo-cliente/salir', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ store_id: storeId, pin }),
      });
      const data = await response.json();
      if (!response.ok) {
        setError(data.error || 'PIN incorrecto.');
        setLoading(false);
        return;
      }
      window.location.href = next;
    } catch {
      setError('No pudimos verificar el PIN. Revisá la conexión.');
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-stone-100 px-4">
      <div className="w-full max-w-sm rounded-2xl border bg-white p-6 shadow-sm">
        <div className="text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100">
            <ShieldCheck className="h-6 w-6 text-emerald-700" />
          </div>
          <h1 className="mt-3 text-xl font-bold text-gray-900">
            Modo cliente activo
          </h1>
          <p className="mt-1 text-sm text-gray-500">
            {storeName} · el panel está bloqueado.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="mt-6 space-y-3">
          <div>
            <label className="mb-1 block text-sm font-medium text-gray-700">
              PIN del vendedor
            </label>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-gray-400" />
              <Input
                type="password"
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={8}
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
                placeholder="••••••"
                className="h-11 pl-9 text-center text-lg tracking-[0.35em]"
                autoFocus
              />
            </div>
          </div>

          {error && (
            <p className="rounded-lg border border-rose-200 bg-rose-50 p-2 text-xs text-rose-700">
              {error}
            </p>
          )}

          <Button
            type="submit"
            size="lg"
            className="w-full bg-emerald-700 hover:bg-emerald-800"
            disabled={loading || pin.length < 4}
          >
            {loading ? 'Verificando...' : 'Desbloquear panel'}
          </Button>
        </form>

        <p className="mt-4 text-center text-[11px] leading-relaxed text-gray-400">
          Solo el vendedor puede desbloquear. Después de 5 intentos fallidos el
          PIN queda bloqueado por 2 minutos.
        </p>
      </div>
    </div>
  );
}
