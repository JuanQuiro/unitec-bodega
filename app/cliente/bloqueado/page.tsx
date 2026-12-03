import { redirect } from 'next/navigation';
import { createClient } from '@/utils/supabase/server';
import { getUser } from '@/utils/supabase/queries';
import { getMyStore } from '@/utils/supabase/store';
import UnlockForm from './UnlockForm';

export const dynamic = 'force-dynamic';

interface PageProps {
  searchParams?: { next?: string };
}

export default async function ClienteBloqueadoPage({ searchParams }: PageProps) {
  const supabase = createClient();
  const user = await getUser(supabase);
  if (!user) redirect('/login');

  const mine = await getMyStore(user.id);
  if (!mine) redirect('/login');

  const requested = searchParams?.next;
  const next =
    requested && requested.startsWith('/panel') && !requested.startsWith('//')
      ? requested
      : '/panel/venta';

  return (
    <UnlockForm
      storeId={mine.store.id}
      storeName={mine.store.nombre}
      next={next}
    />
  );
}
