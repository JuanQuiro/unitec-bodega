import { redirect, notFound } from 'next/navigation';
import { createClient } from '@/utils/supabase/server';
import { getUser } from '@/utils/supabase/queries';
import { getMyStore } from '@/utils/supabase/store';
import {
  Order,
  Payment,
  OrderEvent,
  ChatMessage,
  OrderPhoto,
  OrderPhotoView,
  RepartidorOption,
} from '@/types/bodega';
import PedidoDetailClient from './PedidoDetailClient';

interface PageProps {
  params: { id: string };
}

export default async function PedidoDetailPage({ params }: PageProps) {
  const supabase = createClient();
  const user = await getUser(supabase);
  if (!user) redirect('/login');

  const mine = await getMyStore(user.id);
  if (!mine) redirect('/panel/onboarding');
  const { store, role } = mine;
  const canManagePayments = role === 'owner';

  const { data: orderData } = await supabase
    .from('orders')
    .select('*')
    .eq('id', params.id)
    .eq('store_id', store.id)
    .single();
  const order = orderData as Order | null;
  if (!order) notFound();

  if (
    role === 'repartidor' &&
    (order.tipo === 'retiro' || order.estado !== 'en_camino')
  ) {
    redirect('/panel');
  }

  const canReplyChat = role === 'owner' || role === 'empleado';
  const canUploadPhotos =
    canReplyChat ||
    (role === 'repartidor' && order.repartidor_user_id === user.id);
  const canDeletePhotos = canReplyChat;

  const [
    { data: paymentsData },
    { data: zoneData },
    { data: eventsData },
    { data: messagesData },
    { data: photosData },
    { data: driversData },
  ] = await Promise.all([
    canManagePayments
      ? supabase
          .from('bodega_payments')
          .select('*')
          .eq('order_id', order.id)
          .order('created_at', { ascending: true })
      : Promise.resolve({ data: [] }),
    order.zone_id
      ? supabase.from('zones').select('*').eq('id', order.zone_id).single()
      : Promise.resolve({ data: null }),
    supabase
      .from('order_events')
      .select('*')
      .eq('order_id', order.id)
      .order('created_at', { ascending: true }),
    supabase
      .from('bodega_messages')
      .select('*')
      .eq('order_id', order.id)
      .order('created_at', { ascending: true }),
    supabase
      .from('order_photos')
      .select('*')
      .eq('order_id', order.id)
      .order('created_at', { ascending: true }),
    canReplyChat
      ? supabase.rpc('equipo_repartidores', { p_store_id: store.id })
      : Promise.resolve({ data: [] }),
  ]);

  // Marca el chat como leído al abrir el pedido (solo owner/empleado).
  if (
    canReplyChat &&
    ((messagesData || []) as ChatMessage[]).some(
      (m) => m.autor === 'cliente' && !m.leido_bodega
    )
  ) {
    await supabase.rpc('chat_marcar_leido', { p_order_id: order.id });
  }

  const payments = (paymentsData || []) as Payment[];
  const zone = zoneData as { nombre: string } | null;
  const events = (eventsData || []) as OrderEvent[];
  const messages = (messagesData || []) as ChatMessage[];
  const drivers = (driversData || []) as RepartidorOption[];

  const photoRows = (photosData || []) as OrderPhoto[];
  let photos: OrderPhotoView[] = [];
  if (photoRows.length > 0) {
    const { data: signed } = await supabase.storage
      .from('pedidos')
      .createSignedUrls(
        photoRows.map((photo) => photo.path),
        3600
      );
    const urlByPath = new Map(
      (signed || []).map((item) => [item.path, item.signedUrl ?? null])
    );
    photos = photoRows.map((photo) => ({
      ...photo,
      url: urlByPath.get(photo.path) ?? null,
    }));
  }

  const actorNombre =
    (user.user_metadata?.full_name as string | undefined) ||
    user.email?.split('@')[0] ||
    'Bodega';

  return (
    <PedidoDetailClient
      storeId={store.id}
      storeName={store.nombre}
      storeTasa={store.tasa_bcv || 0}
      order={order}
      payments={payments}
      events={events}
      zoneName={zone?.nombre ?? null}
      canManagePayments={canManagePayments}
      readOnly={role === 'repartidor'}
      drivers={drivers}
      messages={messages}
      photos={photos}
      actorNombre={actorNombre}
      canReplyChat={canReplyChat}
      canUploadPhotos={canUploadPhotos}
      canDeletePhotos={canDeletePhotos}
    />
  );
}
