import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { createClient } from '@/utils/supabase/server';
import type { SeguimientoData } from '@/types/bodega';
import SeguimientoClient from './SeguimientoClient';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export const metadata: Metadata = {
  title: 'Seguimiento de pedido · Mi Bodega',
  robots: { index: false, follow: false },
};

interface PageProps {
  params: { id: string };
  searchParams: { token?: string };
}

export default async function SeguimientoPage({ params, searchParams }: PageProps) {
  const token = searchParams.token;
  if (!token) notFound();

  const supabase = createClient();
  const { data, error } = await supabase.rpc('pedido_seguimiento', {
    p_order: params.id,
    p_token: token,
  });

  if (error || !data) notFound();

  return (
    <SeguimientoClient
      orderId={params.id}
      token={token}
      initial={data as unknown as SeguimientoData}
    />
  );
}
