import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { type NextRequest, NextResponse } from 'next/server';

export const createClient = (request: NextRequest) => {
  // Create an unmodified response
  let response = NextResponse.next({
    request: {
      headers: request.headers
    }
  });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        get(name: string) {
          return request.cookies.get(name)?.value;
        },
        set(name: string, value: string, options: CookieOptions) {
          // If the cookie is updated, update the cookies for the request and response
          request.cookies.set({
            name,
            value,
            ...options
          });
          response = NextResponse.next({
            request: {
              headers: request.headers
            }
          });
          response.cookies.set({
            name,
            value,
            ...options
          });
        },
        remove(name: string, options: CookieOptions) {
          // If the cookie is removed, update the cookies for the request and response
          request.cookies.set({
            name,
            value: '',
            ...options
          });
          response = NextResponse.next({
            request: {
              headers: request.headers
            }
          });
          response.cookies.set({
            name,
            value: '',
            ...options
          });
        }
      }
    }
  );

  return { supabase, response };
};

const PRIVATE_API_PREFIXES = ['/api/export', '/api/import', '/api/tasa'];

export const updateSession = async (request: NextRequest) => {
  const { pathname, search } = request.nextUrl;

  // Modo cliente: mientras la tablet está en manos del cliente, el panel
  // y las APIs privadas quedan bloqueados aunque recargue o cambie de URL.
  const customerLocked = request.cookies.get('modo_cliente')?.value === '1';
  const isPanelPath = pathname.startsWith('/panel');
  const isPrivateApiPath =
    PRIVATE_API_PREFIXES.some((prefix) => pathname.startsWith(prefix)) &&
    !pathname.startsWith('/api/import/plantilla');

  if (customerLocked && (isPanelPath || isPrivateApiPath)) {
    if (isPrivateApiPath) {
      return NextResponse.json(
        { error: 'modo cliente activo: desbloqueá con el PIN del vendedor' },
        { status: 423 }
      );
    }

    const url = request.nextUrl.clone();
    url.pathname = '/cliente/bloqueado';
    url.search = '';
    url.searchParams.set('next', `${pathname}${search}`);
    return NextResponse.redirect(url);
  }

  try {
    const { supabase, response } = createClient(request);

    // Renueva el token si venció. Es obligatorio para Server Components.
    const {
      data: { user }
    } = await supabase.auth.getUser();

    const isPanel = pathname.startsWith('/panel');
    const isPrivateApi =
      PRIVATE_API_PREFIXES.some((prefix) => pathname.startsWith(prefix)) &&
      !pathname.startsWith('/api/import/plantilla');

    if (!user && isPrivateApi) {
      return NextResponse.json(
        { error: 'no autorizado' },
        { status: 401 }
      );
    }

    if (!user && isPanel) {
      const url = request.nextUrl.clone();
      url.pathname = '/login';
      url.search = '';
      url.searchParams.set('next', `${pathname}${search}`);

      const redirect = NextResponse.redirect(url);
      // Conserva las cookies renovadas por Supabase antes de redirigir.
      response.cookies.getAll().forEach((cookie) => redirect.cookies.set(cookie));
      return redirect;
    }

    return response;
  } catch {
    // Sin variables de entorno o con Supabase caído: no bloquees el render público.
    return NextResponse.next({
      request: {
        headers: request.headers
      }
    });
  }
};
