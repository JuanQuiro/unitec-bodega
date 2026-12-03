import { NextResponse } from 'next/server';
import { createClient } from '@/utils/supabase/server';
import { getUser } from '@/utils/supabase/queries';
import { getMyStore } from '@/utils/supabase/store';

// Activa el modo cliente: bloquea el panel con una cookie HttpOnly.
export async function POST() {
  const supabase = createClient();
  const user = await getUser(supabase);
  if (!user) {
    return NextResponse.json({ error: 'no autorizado' }, { status: 401 });
  }

  const mine = await getMyStore(user.id);
  if (!mine || mine.role === 'repartidor') {
    return NextResponse.json({ error: 'tienda no encontrada' }, { status: 400 });
  }

  const { data: storePin } = await supabase
    .from('stores')
    .select('pin_mostrador_hash')
    .eq('id', mine.store.id)
    .single();

  if (!(storePin as { pin_mostrador_hash?: string | null } | null)?.pin_mostrador_hash) {
    return NextResponse.json(
      {
        error:
          'Configurá un PIN de modo cliente en Mi Tienda antes de pasar la tablet.',
      },
      { status: 400 },
    );
  }

  const response = NextResponse.json({ ok: true });
  response.cookies.set('modo_cliente', '1', {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 60 * 60 * 4,
  });
  return response;
}
