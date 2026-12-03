'use client';

import { useState } from 'react';
import { Store } from '@/types/bodega';
import { Button } from '@/components/ui/Button/Button';
import { Input } from '@/components/ui/Input/Input';
import { ImageUpload } from '@/components/ui/ImageUpload';
import { QRCode } from '@/components/QRCode';
import { createClient } from '@/utils/supabase/client';
import { Check, Copy } from 'lucide-react';

interface StoreSettingsClientProps {
  store: Store;
}

export default function StoreSettingsClient({ store }: StoreSettingsClientProps) {
  const [nombre, setNombre] = useState<string>(store.nombre);
  const [whatsapp, setWhatsapp] = useState<string>(store.whatsapp);
  const [direccion, setDireccion] = useState<string>(store.direccion ?? '');
  const [soloRetiro, setSoloRetiro] = useState<boolean>(store.solo_retiro ?? false);
  const [fiadoPlazo, setFiadoPlazo] = useState<string>(
    String(store.fiado_plazo_dias || 7),
  );
  const [tasa, setTasa] = useState<string>(store.tasa_bcv ? String(store.tasa_bcv) : '');
  const [logoUrl, setLogoUrl] = useState<string>(store.logo_url ?? '');
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [updatingTasa, setUpdatingTasa] = useState(false);
  const [tasaFuente, setTasaFuente] = useState<string | null>(null);
  const [pin, setPin] = useState('');
  const [pinSaving, setPinSaving] = useState(false);
  const [pinMessage, setPinMessage] = useState<string | null>(null);
  const [pinError, setPinError] = useState<string | null>(null);

  const updateTasa = async () => {
    setUpdatingTasa(true);
    try {
      const res = await fetch(`/api/tasa/actualizar?store_id=${store.id}`, { method: 'POST' });
      const data = await res.json();
      if (res.ok && data.tasa) {
        setTasa(String(data.tasa));
        setTasaFuente(data.fuente || 'BCV');
      }
    } finally {
      setUpdatingTasa(false);
    }
  };

  const publicUrl = `${window.location.origin}/s/${store.slug}`;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);

    try {
      const supabase = createClient();
      await supabase
        .from('stores')
        .update({
          nombre,
          whatsapp,
          direccion,
          solo_retiro: soloRetiro,
          fiado_plazo_dias: Number(fiadoPlazo) || 7,
          tasa_bcv: tasa ? parseFloat(tasa) : 0,
          logo_url: logoUrl || null,
        })
        .eq('id', store.id);
    } finally {
      setSaving(false);
    }
  };

  const copyLink = () => {
    navigator.clipboard.writeText(publicUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const savePin = async () => {
    setPinMessage(null);
    setPinError(null);
    if (!/^\d{4,8}$/.test(pin)) {
      setPinError('El PIN debe tener entre 4 y 8 dígitos.');
      return;
    }
    setPinSaving(true);
    try {
      const supabase = createClient();
      const { error } = await supabase.rpc(
        'configurar_pin_mostrador',
        { p_store_id: store.id, p_pin: pin } as never,
      );
      if (error) {
        setPinError(error.message);
      } else {
        setPin('');
        setPinMessage('PIN guardado. Ya podés usar el modo cliente.');
      }
    } catch {
      setPinError('No pudimos guardar el PIN. Revisá la conexión.');
    } finally {
      setPinSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl">
      <h2 className="mb-6 text-2xl font-bold">Mi Tienda</h2>

      <form onSubmit={handleSave} className="space-y-6">
        <div className="rounded-lg border bg-white p-6">
          <h3 className="mb-4 text-lg font-medium">Datos de la tienda</h3>

          <div className="space-y-4">
            <div>
              <label className="mb-1 block text-sm font-medium">Nombre</label>
              <Input
                value={nombre}
                onChange={(e) => setNombre(e.target.value)}
                required
              />
            </div>

            <div>
              <label className="mb-1 block text-sm font-medium">WhatsApp</label>
              <Input
                value={whatsapp}
                onChange={(e) => setWhatsapp(e.target.value)}
                required
                placeholder="04141234567"
              />
              <p className="mt-1 text-xs text-gray-500">
                Con o sin código de país (ej: 584141234567). Los pedidos llegan a este número.
              </p>
            </div>

            <div>
              <label className="mb-1 block text-sm font-medium">Dirección</label>
              <Input
                value={direccion}
                onChange={(e) => setDireccion(e.target.value)}
                placeholder="Dirección del local o stand"
              />
            </div>

            <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-gray-200 bg-gray-50 p-3">
              <input
                type="checkbox"
                checked={soloRetiro}
                onChange={(e) => setSoloRetiro(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-gray-300"
              />
              <span className="text-sm text-gray-700">
                <strong className="text-gray-900">Solo mostrador / retiro (sin delivery)</strong>
                <span className="mt-0.5 block text-xs text-gray-500">
                  El catálogo deja de ofrecer envío a domicilio y el servidor
                  rechaza pedidos con delivery. Ideal para un stand de comida.
                </span>
              </span>
            </label>

            <div>
              <label className="mb-1 block text-sm font-medium">
                Plazo de fiado por defecto
              </label>
              <select
                value={fiadoPlazo}
                onChange={(e) => setFiadoPlazo(e.target.value)}
                className="h-10 w-full rounded-md border border-gray-200 bg-white px-3 text-sm sm:w-48"
              >
                {[7, 15, 30, 45, 60].map((dias) => (
                  <option key={dias} value={dias}>
                    {dias} días
                  </option>
                ))}
              </select>
              <p className="mt-1 text-xs text-gray-500">
                Se usa como vencimiento sugerido al fiar en Venta rápida.
              </p>
            </div>

            <div>
              <label className="mb-1 block text-sm font-medium">Tasa Bs./USD (para equivalencias)</label>
              <div className="flex gap-2">
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  value={tasa}
                  onChange={(e) => setTasa(e.target.value)}
                  placeholder="0 = sin equivalencia USD"
                  className="flex-1"
                />
                <Button type="button" variant="outline" onClick={updateTasa} disabled={updatingTasa}>
                  {updatingTasa ? '...' : 'Auto BCV'}
                </Button>
              </div>
              <p className="mt-1 text-xs text-gray-500">
                {store.tasa_updated_at
                  ? `Actualizada: ${new Date(store.tasa_updated_at).toLocaleString('es-VE', { timeZone: 'America/Caracas' })}`
                  : 'Nunca actualizada automáticamente'}
                {tasaFuente ? ` · Fuente: ${tasaFuente}` : ''}
              </p>
            </div>

            <div>
              <label className="mb-2 block text-sm font-medium">Logo</label>
              <ImageUpload
                bucket="logos"
                path={`stores/${store.id}`}
                onUpload={setLogoUrl}
                currentImage={logoUrl}
              />
            </div>
          </div>
        </div>

        <div className="rounded-lg border bg-white p-6">
          <h3 className="mb-1 text-lg font-medium">Modo cliente protegido</h3>
          <p className="mb-4 text-sm text-gray-500">
            PIN que te va a pedir la tablet para volver al panel después de un
            fiado. No lo ve el cliente.
          </p>
          <div className="flex flex-wrap items-end gap-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-gray-600">
                PIN (4 a 8 dígitos)
              </label>
              <Input
                type="password"
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={8}
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
                placeholder="••••••"
                className="h-10 w-40 text-center tracking-[0.35em]"
              />
            </div>
            <Button
              type="button"
              variant="outline"
              onClick={savePin}
              disabled={pinSaving || pin.length < 4}
            >
              {pinSaving ? 'Guardando...' : 'Guardar PIN'}
            </Button>
          </div>
          {pinMessage && (
            <p className="mt-2 text-xs font-medium text-emerald-700">{pinMessage}</p>
          )}
          {pinError && (
            <p className="mt-2 text-xs font-medium text-rose-600">{pinError}</p>
          )}
          <p className="mt-3 text-xs text-gray-500">
            Si ya tenías un PIN, al guardar se reemplaza. Tras 5 intentos
            fallidos se bloquea por 2 minutos. En la tablet activá “Fijar
            pantalla” (Android) o “Acceso guiado” (iPad) para que el cliente no
            pueda salir del navegador.
          </p>
        </div>

        <div className="rounded-lg border bg-white p-6">
          <h3 className="mb-4 text-lg font-medium">Link público</h3>

          <div className="mb-4 flex items-center gap-2">
            <Input value={publicUrl} readOnly className="bg-gray-50" />
            <Button type="button" variant="outline" onClick={copyLink}>
              {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
            </Button>
          </div>

          <p className="mb-4 text-sm text-gray-500">
            Comparte este link o el código QR para que tus clientes hagan pedidos.
          </p>

          <div className="flex justify-center">
            <QRCode value={publicUrl} size={200} />
          </div>
        </div>

        <div className="rounded-lg border bg-white p-6">
          <h3 className="mb-4 text-lg font-medium">Exportables</h3>
          <div className="flex flex-wrap gap-2">
            <a
              href={`/api/export/catalogo?store_id=${store.id}`}
              className="rounded-lg bg-green-600 px-4 py-2 text-sm font-medium text-white hover:bg-green-700"
            >
              Excel del catálogo
            </a>
            <a
              href="/panel/tienda/lista"
              className="rounded-lg border bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
            >
              Lista imprimible / PDF
            </a>
            <a
              href={`/api/export/respaldo?store_id=${store.id}`}
              className="rounded-lg border bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
            >
              Respaldo total (JSON)
            </a>
          </div>
        </div>

        <Button type="submit" disabled={saving} size="lg">
          {saving ? 'Guardando...' : 'Guardar cambios'}
        </Button>
      </form>
    </div>
  );
}
