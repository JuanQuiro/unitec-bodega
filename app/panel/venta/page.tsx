import { redirect } from 'next/navigation';
import { createClient } from '@/utils/supabase/server';
import { getUser } from '@/utils/supabase/queries';
import { getMyStore } from '@/utils/supabase/store';
import { Order, Product } from '@/types/bodega';
import { storeDayEnd, storeDayStart, todayInStoreTZ } from '@/utils/format';
import VentaClient from './VentaClient';

export const dynamic = 'force-dynamic';

export default async function VentaPage() {
  const supabase = createClient();
  const user = await getUser(supabase);
  if (!user) redirect('/login');

  const mine = await getMyStore(user.id);
  if (!mine) redirect('/panel/onboarding');
  if (mine.role === 'repartidor') redirect('/panel');

  const { store, role } = mine;
  const today = todayInStoreTZ();

  const [{ data: productsData }, { data: ordersData }] = await Promise.all([
    supabase
      .from('products')
      .select('*')
      .eq('store_id', store.id)
      .eq('activo', true)
      .order('categoria', { ascending: true })
      .order('nombre', { ascending: true }),
    supabase
      .from('orders')
      .select('*')
      .eq('store_id', store.id)
      .gte('created_at', storeDayStart(today))
      .lte('created_at', storeDayEnd(today))
      .order('created_at', { ascending: false }),
  ]);

  const products = (productsData || []) as Product[];
  const orders = (ordersData || []) as Order[];
  const valid = orders.filter((o) => o.estado !== 'cancelado');

  const stats = {
    tickets: valid.length,
    total: valid.reduce((s, o) => s + Number(o.total || 0), 0),
    fiado: valid
      .filter((o) => o.metodo_pago === 'fiado')
      .reduce((s, o) => s + Number(o.total || 0), 0),
    efectivo: valid
      .filter((o) => o.metodo_pago === 'efectivo' || o.metodo_pago === 'efectivo_bs')
      .reduce((s, o) => s + Number(o.total || 0), 0),
  };

  return (
    <VentaClient
      storeId={store.id}
      storeName={store.nombre}
      storeTasa={Number(store.tasa_bcv || 0)}
      storeFiadoPlazo={Number(store.fiado_plazo_dias || 7)}
      initialProducts={products}
      today={today}
      stats={stats}
      ultimas={valid.slice(0, 8)}
      rol={role}
    />
  );
}
