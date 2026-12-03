import { NextResponse } from 'next/server';
import { createClient } from '@/utils/supabase/server';
import { getUser } from '@/utils/supabase/queries';

// Verifica el PIN del vendedor y quita el bloqueo de modo cliente.
export async function POST(request: Request) {
  const supabase = createClient();
  const user = await getUser(supabase);
  if (!user) {
    return NextResponse.json({ error: 'no autorizado' }, { status: 401 });
  }

  let body: { store_id?: string; pin?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'datos inválidos' }, { status: 400 });
  }

  if (!body.store_id || !body.pin) {
    return NextResponse.json(
      { error: 'Ingresá el PIN del vendedor.' },
      { status: 400 },
    );
  }

  const { data, error } = await supabase.rpc('verificar_pin_mostrador', {
    p_store_id: body.store_id,
    p_pin: body.pin,
  });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }
  if (!data) {
    return NextResponse.json(
      { error: 'PIN incorrecto. Intentá de nuevo.' },
      { status: 401 },
    );
  }

  const response = NextResponse.json({ ok: true });
  response.cookies.set('modo_cliente', '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 0,
  });
  return response;
}
