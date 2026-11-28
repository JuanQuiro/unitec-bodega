import { createClient } from '@/utils/supabase/server';
import { NextResponse } from 'next/server';
import { NextRequest } from 'next/server';
import { getErrorRedirect } from '@/utils/helpers';

// Solo permite rutas internas absolutas; evita open redirects con //evil.com.
function safeNext(value: string | null): string {
  if (!value) return '/panel';
  if (!value.startsWith('/') || value.startsWith('//')) return '/panel';
  return value;
}

export async function GET(request: NextRequest) {
  // The `/auth/callback` route is required for the server-side auth flow implemented
  // by the `@supabase/ssr` package. It exchanges an auth code for the user's session.
  const requestUrl = new URL(request.url);
  const code = requestUrl.searchParams.get('code');
  const next = safeNext(requestUrl.searchParams.get('next'));

  if (code) {
    const supabase = createClient();

    const { error } = await supabase.auth.exchangeCodeForSession(code);

    if (error) {
      return NextResponse.redirect(
        getErrorRedirect(
          `${requestUrl.origin}/login`,
          error.name,
          'No pudimos iniciar tu sesión. Intentá de nuevo.',
          false,
          `next=${encodeURIComponent(next)}`
        )
      );
    }

    return NextResponse.redirect(`${requestUrl.origin}${next}`);
  }

  return NextResponse.redirect(
    getErrorRedirect(
      `${requestUrl.origin}/login`,
      'Enlace inválido',
      'El enlace de acceso venció o no es válido. Iniciá sesión de nuevo.',
      false,
      `next=${encodeURIComponent(next)}`
    )
  );
}
