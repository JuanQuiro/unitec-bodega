'use client';

import { useRef, useState } from 'react';
import { Camera, ImagePlus, Loader2, Trash2 } from 'lucide-react';
import type { OrderPhotoKind, OrderPhotoView } from '@/types/bodega';
import { createClient } from '@/utils/supabase/client';

interface OrderPhotosProps {
  orderId: string;
  storeId: string;
  initialPhotos?: OrderPhotoView[];
  canUpload?: boolean;
  canDelete?: boolean;
}

const KIND_LABEL: Record<OrderPhotoKind, string> = {
  preparacion: 'Preparación',
  entrega: 'Entrega',
  comprobante: 'Comprobante',
  otro: 'Otro',
};

const MAX_BYTES = 8 * 1024 * 1024;

function extensionFor(file: File) {
  const fromName = file.name.split('.').pop()?.toLowerCase();
  if (fromName && /^[a-z0-9]{2,5}$/.test(fromName)) return fromName;
  if (file.type === 'image/png') return 'png';
  if (file.type === 'image/webp') return 'webp';
  return 'jpg';
}

export default function OrderPhotos({
  orderId,
  storeId,
  initialPhotos = [],
  canUpload = false,
  canDelete = false,
}: OrderPhotosProps) {
  const [photos, setPhotos] = useState<OrderPhotoView[]>(initialPhotos);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [kind, setKind] = useState<OrderPhotoKind>('entrega');
  const inputRef = useRef<HTMLInputElement | null>(null);

  const upload = async (file: File) => {
    if (!file.type.startsWith('image/')) {
      setError('Seleccioná una imagen.');
      return;
    }
    if (file.size > MAX_BYTES) {
      setError('La imagen no puede superar los 8 MB.');
      return;
    }

    setUploading(true);
    setError(null);
    const supabase = createClient();
    const path = `stores/${storeId}/fotos/${orderId}/${crypto.randomUUID()}.${extensionFor(
      file
    )}`;

    const { error: uploadError } = await supabase.storage
      .from('pedidos')
      .upload(path, file, { contentType: file.type, upsert: false });

    if (uploadError) {
      setError('No pudimos subir la foto. Revisá tu conexión.');
      setUploading(false);
      return;
    }

    const { data: row, error: registerError } = await supabase.rpc(
      'registrar_foto_pedido',
      { p_order_id: orderId, p_kind: kind, p_path: path }
    );

    if (registerError || !row) {
      await supabase.storage.from('pedidos').remove([path]);
      setError('No pudimos registrar la foto.');
      setUploading(false);
      return;
    }

    const { data: signed } = await supabase.storage
      .from('pedidos')
      .createSignedUrl(path, 3600);

    const created = row as unknown as OrderPhotoView;
    setPhotos((prev) => [
      ...prev,
      { ...created, url: signed?.signedUrl ?? null },
    ]);
    setUploading(false);
  };

  const remove = async (photo: OrderPhotoView) => {
    setError(null);
    const supabase = createClient();
    const { error: deleteError } = await supabase
      .from('order_photos')
      .delete()
      .eq('id', photo.id);

    if (deleteError) {
      setError('No pudimos borrar la foto.');
      return;
    }

    await supabase.storage.from('pedidos').remove([photo.path]);
    setPhotos((prev) => prev.filter((item) => item.id !== photo.id));
  };

  return (
    <div className="rounded-xl border bg-white p-5 shadow-xs print:hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 pb-3">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-bold text-gray-900">
            <Camera className="h-4 w-4 text-emerald-700" />
            Evidencia del pedido
          </h3>
          <p className="mt-0.5 text-[11px] text-gray-500">
            Fotos de preparación, entrega o comprobantes. El cliente no las ve.
          </p>
        </div>

        {canUpload && (
          <div className="flex items-center gap-2">
            <select
              value={kind}
              onChange={(event) => setKind(event.target.value as OrderPhotoKind)}
              className="h-9 rounded-lg border border-gray-300 px-2 text-xs"
            >
              <option value="preparacion">Preparación</option>
              <option value="entrega">Entrega</option>
              <option value="comprobante">Comprobante</option>
              <option value="otro">Otro</option>
            </select>
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              disabled={uploading}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-700 px-3 text-xs font-bold text-white hover:bg-emerald-800 disabled:bg-emerald-300"
            >
              {uploading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <ImagePlus className="h-3.5 w-3.5" />
              )}
              {uploading ? 'Subiendo…' : 'Agregar foto'}
            </button>
            <input
              ref={inputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = '';
                if (file) void upload(file);
              }}
            />
          </div>
        )}
      </div>

      {error && (
        <p className="mt-3 rounded-lg border border-rose-200 bg-rose-50 p-2.5 text-xs text-rose-800">
          {error}
        </p>
      )}

      {photos.length === 0 ? (
        <p className="py-6 text-center text-xs text-gray-400">
          Todavía no hay fotos cargadas.
        </p>
      ) : (
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
          {photos.map((photo) => (
            <figure
              key={photo.id}
              className="group relative overflow-hidden rounded-lg border border-gray-200 bg-gray-50"
            >
              {photo.url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={photo.url}
                  alt={KIND_LABEL[photo.kind]}
                  className="h-28 w-full object-cover"
                  loading="lazy"
                />
              ) : (
                <div className="flex h-28 items-center justify-center text-gray-400">
                  <ImagePlus className="h-6 w-6" />
                </div>
              )}
              <figcaption className="flex items-center justify-between gap-1 px-2 py-1.5 text-[10px]">
                <span className="font-semibold text-gray-700">
                  {KIND_LABEL[photo.kind]}
                </span>
                {canDelete && (
                  <button
                    type="button"
                    onClick={() => void remove(photo)}
                    className="rounded p-0.5 text-rose-600 hover:bg-rose-50"
                    aria-label="Borrar foto"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </figcaption>
            </figure>
          ))}
        </div>
      )}
    </div>
  );
}
