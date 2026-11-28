'use client';

import { useRef, useState } from 'react';
import { Camera, CheckCircle2, Loader2 } from 'lucide-react';
import { createClient } from '@/utils/supabase/client';

interface DeliveryPhotoButtonProps {
  orderId: string;
  storeId: string;
}

const MAX_BYTES = 8 * 1024 * 1024;

function extensionFor(file: File) {
  const fromName = file.name.split('.').pop()?.toLowerCase();
  if (fromName && /^[a-z0-9]{2,5}$/.test(fromName)) return fromName;
  if (file.type === 'image/png') return 'png';
  if (file.type === 'image/webp') return 'webp';
  return 'jpg';
}

export default function DeliveryPhotoButton({
  orderId,
  storeId,
}: DeliveryPhotoButtonProps) {
  const [uploading, setUploading] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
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
      setError('No pudimos subir la foto.');
      setUploading(false);
      return;
    }

    const { error: registerError } = await supabase.rpc(
      'registrar_foto_pedido',
      { p_order_id: orderId, p_kind: 'entrega', p_path: path }
    );

    if (registerError) {
      await supabase.storage.from('pedidos').remove([path]);
      setError('No pudimos registrar la foto.');
      setUploading(false);
      return;
    }

    const { data: signed } = await supabase.storage
      .from('pedidos')
      .createSignedUrl(path, 3600);
    setPreview(signed?.signedUrl ?? null);
    setUploading(false);
  };

  return (
    <div className="flex flex-col items-start gap-1">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={uploading}
          className="inline-flex items-center gap-1.5 rounded-md border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100 disabled:opacity-60"
        >
          {uploading ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : preview ? (
            <CheckCircle2 className="h-3.5 w-3.5" />
          ) : (
            <Camera className="h-3.5 w-3.5" />
          )}
          {uploading ? 'Subiendo…' : preview ? 'Foto de entrega lista' : 'Foto de entrega'}
        </button>
        {preview && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={preview}
            alt="Foto de entrega"
            className="h-8 w-8 rounded border border-gray-200 object-cover"
          />
        )}
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) void upload(file);
          }}
        />
      </div>
      {error && <p className="text-[10px] text-rose-700">{error}</p>}
    </div>
  );
}
