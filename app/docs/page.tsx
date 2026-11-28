import type { Metadata } from 'next';
import Link from 'next/link';
import type { LucideIcon } from 'lucide-react';
import type { OrderStatus } from '@/types/bodega';
import { StatusBadge } from '@/components/ui/StatusBadge';
import {
  ArrowRight,
  Bike,
  Boxes,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  CreditCard,
  Database,
  ExternalLink,
  FileText,
  History,
  KeyRound,
  Layers,
  ListChecks,
  Lock,
  MessageCircle,
  PlayCircle,
  QrCode,
  Server,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Store,
  Truck,
  Undo2,
  Users,
  Zap,
} from 'lucide-react';

export const metadata: Metadata = {
  title: 'Documentación v2.0 · Mi Bodega',
  description:
    'Cambios, mejoras, flujos, roles, seguridad y verificación de Mi Bodega v2.0: seguimiento público, chat, repartidores, evidencia y reversos auditables.',
  robots: { index: true, follow: true },
};

const stats = [
  { value: '103', label: 'pruebas SQL en verde' },
  { value: '7', label: 'estados auditables' },
  { value: '3', label: 'roles operativos' },
  { value: '0', label: 'datos internos en el link público' },
];

const changes: {
  icon: LucideIcon;
  title: string;
  before: string;
  after: string;
}[] = [
  {
    icon: CreditCard,
    title: 'Checkout autoritativo',
    before: 'El navegador calculaba precios, delivery y total.',
    after:
      'PostgreSQL valida producto, precio, descuento, zona, mínimo y stock en una sola transacción.',
  },
  {
    icon: ShieldCheck,
    title: 'Pedidos bajo RLS',
    before: 'INSERT/UPDATE directo sobre orders y order_events.',
    after:
      'Solo SELECT por membresía; toda escritura pasa por RPC con validación de rol y transición.',
  },
  {
    icon: PlayCircle,
    title: 'Seguimiento sin cuenta',
    before: 'El cliente dependía de WhatsApp para saber el estado.',
    after:
      'Link privado /pedido/[id]?token=... con stepper, timeline, chat, cancelación y resumen.',
  },
  {
    icon: MessageCircle,
    title: 'Chat cliente–bodega',
    before: 'No existía un canal dentro del pedido.',
    after:
      'Chat con polling, badge de no leídos por pedido y contador global; el cliente lee y escribe con su token.',
  },
  {
    icon: Bike,
    title: 'Repartidor real',
    before: 'El repartidor era un nombre y teléfono escritos a mano.',
    after:
      'Miembro del equipo asignado por usuario, pool de entregas, “Tomar entrega” y confirmación desde su panel.',
  },
  {
    icon: Truck,
    title: 'Evidencia fotográfica',
    before: 'No había comprobante visual del pedido.',
    after:
      'Bucket privado, tipos preparación/entrega/comprobante/otro y signed URLs por pedido visible.',
  },
  {
    icon: ListChecks,
    title: 'Cambios de estado importantes',
    before: 'Algunos cambios ocurrían en silencio, sin confirmación.',
    after:
      'Cada avance abre un modal con impacto en stock, nota para el historial, confirmación y éxito con WhatsApp.',
  },
  {
    icon: Undo2,
    title: 'Reversos auditables',
    before: 'No se podía corregir un estado mal marcado.',
    after:
      'Reverso con motivo obligatorio, stock consistente, repartidor desasignado cuando corresponde y evento con detalle de reverso.',
  },
];

const statusFlow: {
  status: OrderStatus;
  title: string;
  description: string;
  reverse: string;
}[] = [
  {
    status: 'pendiente',
    title: 'Recibido',
    description:
      'El pedido existe y todavía no comprometió stock. El cliente puede cancelarlo desde su link.',
    reverse: 'No tiene reverso; es el inicio del flujo.',
  },
  {
    status: 'confirmado',
    title: 'Aceptado',
    description:
      'La bodega acepta el pedido. Se descuenta stock y el cliente recibe el aviso.',
    reverse: 'Puede volver a pendiente y devuelve el stock.',
  },
  {
    status: 'preparando',
    title: 'En preparación',
    description:
      'El equipo arma el pedido. El stock sigue comprometido.',
    reverse: 'Puede volver a confirmado o pendiente.',
  },
  {
    status: 'listo',
    title: 'Listo para retiro',
    description:
      'Solo pedidos de retiro. El pedido espera en el mostrador.',
    reverse: 'Puede volver a preparando, confirmado o pendiente.',
  },
  {
    status: 'en_camino',
    title: 'En camino',
    description:
      'Solo delivery. Se asigna un repartidor del equipo o queda en el pool para que lo tome.',
    reverse: 'Puede volver a preparando, confirmado o pendiente; el repartidor se desasigna.',
  },
  {
    status: 'entregado',
    title: 'Entregado',
    description:
      'El repartidor asignado o la bodega confirman la entrega. El cliente ve el cierre en su seguimiento.',
    reverse: 'Puede volver a en camino (delivery), listo (retiro) o estados anteriores.',
  },
  {
    status: 'cancelado',
    title: 'Cancelado',
    description:
      'Se registra el motivo y se devuelve el stock si estaba comprometido.',
    reverse: 'Puede reactivarse a pendiente con un motivo.',
  },
];

const roles = [
  {
    role: 'Dueño',
    icon: Store,
    scope: 'Toda la bodega',
    can: 'Pedidos, stock, precios, zonas, equipo, contabilidad, pagos, ajustes y reversos.',
    cannot: 'Nada dentro de su propia bodega.',
  },
  {
    role: 'Empleado',
    icon: Users,
    scope: 'Operación diaria',
    can: 'Pedidos, avances de estado, chat, fotos y lectura de productos.',
    cannot: 'Contabilidad, gastos, equipo, ajustes de tienda ni reversos de estados.',
  },
  {
    role: 'Repartidor',
    icon: Bike,
    scope: 'Solo sus entregas',
    can: 'Ver asignadas y pool, tomar entrega, llamar, WhatsApp, subir foto y confirmar entrega.',
    cannot: 'Productos, finanzas, clientes ajenos, reasignarse ni revertir estados.',
  },
  {
    role: 'Cliente',
    icon: ShoppingBag,
    scope: 'Solo su pedido',
    can: 'Ver timeline, chatear, cancelar mientras está pendiente y repetir el pedido.',
    cannot: 'Ver datos internos, teléfonos del equipo, stock ni pedidos ajenos.',
  },
];

const security = [
  {
    icon: Lock,
    title: 'Token privado',
    text: 'El link público usa un UUID aleatorio. Sin token o con token incorrecto devuelve 404 y nunca expone chat_token, store_id ni teléfonos internos.',
  },
  {
    icon: ShieldCheck,
    title: 'RLS por pedido',
    text: 'puede_ver_pedido centraliza la visibilidad: dueño, empleado, repartidor asignado o pool en camino. Nada más.',
  },
  {
    icon: KeyRound,
    title: 'RPC con security definer',
    text: 'Cada función valida auth.uid(), rol, transición y modalidad antes de tocar stock o eventos. El navegador no escribe tablas críticas.',
  },
  {
    icon: Database,
    title: 'Storage privado',
    text: 'Bucket pedidos privado, políticas por membresía y signed URLs. El cliente no ve las fotos internas.',
  },
  {
    icon: Zap,
    title: 'Límites anti-abuso',
    text: '10 pedidos por teléfono cada 10 minutos y 20 mensajes de cliente por pedido cada 5 minutos.',
  },
  {
    icon: History,
    title: 'Auditoría',
    text: 'Cada cambio y reverso inserta un evento con actor, desde, hasta, motivo y detalle. Nada se sobrescribe en silencio.',
  },
];

const rpcs = [
  ['crear_pedido', 'Calcula precio, descuento, delivery, mínimo, total y número; descuenta stock al confirmar.', 'Anon + token de tienda'],
  ['cambiar_estado_pedido', 'Valida rol y transición; mueve stock, asigna repartidor y registra evento.', 'Owner / empleado / repartidor asignado'],
  ['despachar_pedido', 'Asigna repartidor y pasa a en camino en una transacción.', 'Owner / empleado'],
  ['asignar_repartidor', 'Asigna o reasigna sin cambiar el estado.', 'Owner / empleado'],
  ['reclamar_entrega', 'Un repartidor toma una entrega en camino del pool.', 'Repartidor'],
  ['revertir_estado_pedido', 'Vuelve a un estado anterior con motivo; ajusta stock y repartidor.', 'Owner / empleado'],
  ['pedido_seguimiento', 'Devuelve pedido, tienda, timeline y chat en un jsonb público.', 'Anon + token del pedido'],
  ['pedido_chat_enviar', 'Valida token, largo y ruta de foto; aplica rate limit.', 'Anon + token del pedido'],
  ['registrar_foto_pedido', 'Valida tipo y ruta antes de registrar la evidencia.', 'Miembro visible del pedido'],
  ['chat_marcar_leido', 'Marca mensajes como leídos solo para owner/empleado.', 'Owner / empleado'],
];

const verification = [
  'TypeScript sin errores (npx tsc --noEmit).',
  'ESLint sin warnings ni errores.',
  'Build de Next.js correcto con /pedido/[id] y /docs.',
  'Suite SQL: 103/103 en PostgreSQL local.',
  'Checkout real: pedido #7 creado y link de seguimiento en WhatsApp.',
  'Tracking con token válido, 404 con token inválido y sin datos internos.',
  'Chat cliente → badge de no leído → marcado como leído.',
  'Foto de entrega subida al bucket privado y visible solo en el panel.',
  'Vistas de dueño, empleado y repartidor con permisos correctos.',
  'Reversos probados: stock, repartidor, motivo y evento.',
  'Hidratación del panel sin errores con el servidor en UTC (fechas en America/Caracas).',
];

const demoAccounts = [
  ['Dueño', 'demo@mibodega.app', 'Acceso total al panel y a la operación.'],
  ['Empleado', 'empleado@mibodega.app', 'Pedidos, chat y fotos; productos en lectura.'],
  ['Repartidor', 'repartidor@mibodega.app', 'Entregas asignadas y pool; confirmar entrega.'],
];

function SectionTitle({
  eyebrow,
  title,
  description,
}: {
  eyebrow: string;
  title: string;
  description?: string;
}) {
  return (
    <div className="max-w-3xl">
      <p className="text-xs font-bold uppercase tracking-[0.18em] text-emerald-700">
        {eyebrow}
      </p>
      <h2 className="mt-2 text-2xl font-bold tracking-tight text-stone-900 sm:text-3xl">
        {title}
      </h2>
      {description && (
        <p className="mt-2 text-sm leading-relaxed text-stone-600">
          {description}
        </p>
      )}
    </div>
  );
}

function Screenshot({
  src,
  alt,
  caption,
}: {
  src: string;
  alt: string;
  caption: string;
}) {
  return (
    <figure className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt={alt}
        loading="lazy"
        className="h-auto w-full border-b border-stone-100 bg-stone-50"
      />
      <figcaption className="px-4 py-3 text-xs text-stone-500">
        {caption}
      </figcaption>
    </figure>
  );
}

export default function DocsPage() {
  return (
    <div className="min-h-screen bg-stone-50 text-stone-900">
      <header className="sticky top-0 z-40 border-b border-stone-200/80 bg-stone-50/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <Link href="/" className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-700 text-sm font-black text-white">
              B
            </span>
            <span className="text-sm font-bold tracking-tight">
              Mi Bodega <span className="text-emerald-700">v2.0</span>
            </span>
          </Link>
          <nav className="flex items-center gap-2 text-xs font-semibold">
            <Link
              href="/s/bodega-demo"
              className="hidden rounded-lg px-3 py-2 text-stone-600 hover:bg-stone-100 hover:text-stone-900 sm:inline-flex"
            >
              Catálogo
            </Link>
            <Link
              href="/login"
              className="hidden rounded-lg px-3 py-2 text-stone-600 hover:bg-stone-100 hover:text-stone-900 sm:inline-flex"
            >
              Panel
            </Link>
            <Link
              href="/panel"
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-white shadow-sm hover:bg-emerald-800"
            >
              Abrir demo
              <ChevronRight className="h-3.5 w-3.5" />
            </Link>
          </nav>
        </div>
      </header>

      <main>
        {/* Hero */}
        <section className="relative overflow-hidden border-b border-stone-200 bg-gradient-to-br from-emerald-950 via-emerald-900 to-teal-900 text-white">
          <div
            className="pointer-events-none absolute inset-0 opacity-20"
            style={{
              backgroundImage:
                'radial-gradient(circle at 20% 20%, #34d399 0, transparent 35%), radial-gradient(circle at 80% 10%, #2dd4bf 0, transparent 30%), radial-gradient(circle at 60% 90%, #a3e635 0, transparent 25%)',
            }}
          />
          <div className="relative mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-20">
            <div className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-[11px] font-bold uppercase tracking-[0.18em] text-emerald-100">
              <Sparkles className="h-3.5 w-3.5" />
              Corte noviembre 2026
            </div>
            <h1 className="mt-5 max-w-4xl text-4xl font-black leading-[1.05] tracking-tight sm:text-5xl lg:text-6xl">
              La bodega completa:
              <span className="text-emerald-300"> del catálogo a la entrega.</span>
            </h1>
            <p className="mt-5 max-w-2xl text-base leading-relaxed text-emerald-50/90 sm:text-lg">
              Mi Bodega v2.0 convierte el pedido por WhatsApp en una operación
              trazable: el cliente sigue en vivo, la bodega despacha con reglas,
              el repartidor tiene su propio flujo y cada cambio deja evidencia.
            </p>

            <div className="mt-8 flex flex-wrap gap-3">
              <Link
                href="/s/bodega-demo"
                className="inline-flex items-center gap-2 rounded-xl bg-white px-5 py-3 text-sm font-bold text-emerald-900 shadow-lg transition-transform hover:-translate-y-0.5"
              >
                <ShoppingBag className="h-4 w-4" />
                Probar el catálogo
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/login"
                className="inline-flex items-center gap-2 rounded-xl border border-white/25 bg-white/10 px-5 py-3 text-sm font-bold text-white backdrop-blur transition-colors hover:bg-white/20"
              >
                <Store className="h-4 w-4" />
                Entrar al panel
              </Link>
              <a
                href="#como-probar"
                className="inline-flex items-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold text-emerald-100 hover:text-white"
              >
                <PlayCircle className="h-4 w-4" />
                Guion de 10 minutos
              </a>
            </div>

            <dl className="mt-12 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {stats.map((stat) => (
                <div
                  key={stat.label}
                  className="rounded-2xl border border-white/15 bg-white/10 p-4 backdrop-blur"
                >
                  <dt className="text-2xl font-black text-white sm:text-3xl">
                    {stat.value}
                  </dt>
                  <dd className="mt-1 text-[11px] font-medium leading-snug text-emerald-100/80">
                    {stat.label}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        {/* Resumen */}
        <section className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
          <SectionTitle
            eyebrow="Resumen ejecutivo"
            title="Qué se siente distinto al usar la v2.0"
            description="No es solo una capa visual: cambió el modelo de operación. El servidor manda, el cliente ve, el repartidor ejecuta y la bodega audita."
          />
          <div className="mt-8 grid gap-4 md:grid-cols-3">
            {[
              {
                icon: PlayCircle,
                title: 'El cliente no necesita cuenta',
                text: 'Abre su link privado, ve el timeline, chatea, cancela si está pendiente y repite el pedido. Sin contraseñas ni datos internos.',
              },
              {
                icon: ShieldCheck,
                title: 'La bodega opera con reglas',
                text: 'Precios, stock, zonas y transiciones se validan en PostgreSQL. La UI no puede saltarse una regla aunque quiera.',
              },
              {
                icon: Bike,
                title: 'El repartidor tiene su flujo',
                text: 'Ve solo lo suyo o el pool, toma la entrega, llama al cliente, sube evidencia y confirma. No ve finanzas ni pedidos ajenos.',
              },
            ].map((card) => (
              <div
                key={card.title}
                className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm"
              >
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                  <card.icon className="h-5 w-5" />
                </div>
                <h3 className="mt-3 text-sm font-bold text-stone-900">
                  {card.title}
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-stone-600">
                  {card.text}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* Cambios */}
        <section className="border-y border-stone-200 bg-white">
          <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
            <SectionTitle
              eyebrow="Qué cambió"
              title="Antes y después, sin marketing"
              description="Estos son los cambios que impactan la operación diaria y la seguridad del sistema."
            />
            <div className="mt-8 grid gap-4 sm:grid-cols-2">
              {changes.map((change) => (
                <article
                  key={change.title}
                  className="rounded-2xl border border-stone-200 bg-stone-50/70 p-5"
                >
                  <div className="flex items-center gap-2">
                    <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-white text-emerald-700 shadow-sm">
                      <change.icon className="h-4 w-4" />
                    </span>
                    <h3 className="text-sm font-bold text-stone-900">
                      {change.title}
                    </h3>
                  </div>
                  <div className="mt-3 grid gap-2 text-xs leading-relaxed sm:grid-cols-2">
                    <p className="rounded-lg border border-stone-200 bg-white p-2.5 text-stone-500">
                      <span className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-stone-400">
                        Antes
                      </span>
                      {change.before}
                    </p>
                    <p className="rounded-lg border border-emerald-200 bg-emerald-50 p-2.5 text-emerald-900">
                      <span className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-emerald-700">
                        Ahora
                      </span>
                      {change.after}
                    </p>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* Nuevo: modales y reversos */}
        <section className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
          <div className="rounded-3xl border border-emerald-200 bg-gradient-to-br from-emerald-50 to-teal-50 p-6 sm:p-8">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="max-w-2xl">
                <p className="inline-flex items-center gap-1.5 rounded-full bg-emerald-700 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-white">
                  <Sparkles className="h-3 w-3" />
                  Nuevo en este corte
                </p>
                <h2 className="mt-3 text-2xl font-bold tracking-tight text-emerald-950 sm:text-3xl">
                  Cada cambio de estado ahora pesa. Y se puede revertir.
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-emerald-900/80">
                  Antes, aceptar, preparar o entregar podía pasar sin confirmación.
                  Ahora cada avance abre un modal con el impacto real, pide una
                  nota opcional y deja un evento. Los reversos exigen motivo y
                  ajustan stock y repartidor para que el pedido no quede incoherente.
                </p>
              </div>
              <div className="rounded-2xl border border-emerald-200 bg-white/80 p-4 text-xs text-emerald-900 shadow-sm">
                <div className="flex items-center gap-1.5 font-bold">
                  <Undo2 className="h-4 w-4 text-orange-600" />
                  Reversos disponibles
                </div>
                <ul className="mt-2 space-y-1 text-[11px]">
                  <li>confirmado → pendiente (devuelve stock)</li>
                  <li>preparando → confirmado / pendiente</li>
                  <li>en camino → preparando (desasigna)</li>
                  <li>entregado → en camino (conserva)</li>
                  <li>cancelado → pendiente (reactiva)</li>
                </ul>
              </div>
            </div>

            <div className="mt-6 grid gap-3 lg:grid-cols-2">
              <div className="rounded-2xl border border-emerald-200 bg-white p-4">
                <div className="flex items-center gap-2 text-sm font-bold text-stone-900">
                  <ListChecks className="h-4 w-4 text-emerald-700" />
                  Modal de confirmación
                </div>
                <ul className="mt-2 space-y-1.5 text-xs text-stone-600">
                  <li>• Muestra estado actual → estado nuevo.</li>
                  <li>• Explica si descuenta, devuelve o no mueve stock.</li>
                  <li>• Permite dejar una nota para el historial.</li>
                  <li>• Al terminar, ofrece notificar al cliente por WhatsApp.</li>
                  <li>• El repartidor también confirma la entrega en un modal.</li>
                </ul>
              </div>
              <div className="rounded-2xl border border-orange-200 bg-orange-50/70 p-4">
                <div className="flex items-center gap-2 text-sm font-bold text-stone-900">
                  <Undo2 className="h-4 w-4 text-orange-700" />
                  Reverso auditable
                </div>
                <ul className="mt-2 space-y-1.5 text-xs text-stone-700">
                  <li>• Solo dueño o empleado; el repartidor nunca revierte.</li>
                  <li>• Motivo obligatorio de al menos 3 caracteres.</li>
                  <li>• El evento guarda desde, hasta, motivo y reverso=true.</li>
                  <li>• Si sale de un estado comprometido, devuelve stock.</li>
                  <li>• Si vuelve antes de en camino, desasigna al repartidor.</li>
                </ul>
              </div>
            </div>

            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <Screenshot
                src="/docs/v2/modal-confirmacion.jpg"
                alt="Modal de confirmación de cambio de estado con impacto en stock"
                caption="Cada avance muestra el estado actual → nuevo, el impacto en stock y una nota opcional para el historial."
              />
              <Screenshot
                src="/docs/v2/modal-reverso.jpg"
                alt="Modal de reverso de estado con motivo obligatorio"
                caption="El reverso exige motivo, muestra los estados anteriores permitidos y el impacto en stock o repartidor."
              />
            </div>
          </div>
        </section>

        {/* Estados */}
        <section className="border-y border-stone-200 bg-white">
          <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
            <SectionTitle
              eyebrow="Máquina de estados"
              title="Siete estados, una sola fuente de verdad"
              description="El estado no es una etiqueta: define stock, visibilidad, chat, repartidor y qué acciones permite la UI."
            />
            <div className="mt-8 grid gap-3 md:grid-cols-2 lg:grid-cols-3">
              {statusFlow.map((item, index) => (
                <article
                  key={item.status}
                  className="rounded-2xl border border-stone-200 bg-stone-50/70 p-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[10px] font-bold text-stone-400">
                      {String(index + 1).padStart(2, '0')}
                    </span>
                    <StatusBadge status={item.status} />
                  </div>
                  <h3 className="mt-3 text-sm font-bold text-stone-900">
                    {item.title}
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-stone-600">
                    {item.description}
                  </p>
                  <p className="mt-3 rounded-lg border border-stone-200 bg-white p-2 text-[11px] leading-relaxed text-stone-500">
                    <span className="font-bold text-stone-700">Reverso: </span>
                    {item.reverse}
                  </p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* Roles */}
        <section className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
          <SectionTitle
            eyebrow="Roles y permisos"
            title="Cada usuario ve exactamente lo que necesita"
            description="La UI refleja las reglas, pero la base es la que decide. Si alguien intenta saltarse el panel, la RPC y la RLS lo bloquean."
          />
          <div className="mt-8 overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm">
            <div className="hidden grid-cols-[1fr_1fr_1.4fr_1.4fr] gap-4 border-b border-stone-200 bg-stone-50 px-5 py-3 text-[10px] font-bold uppercase tracking-wide text-stone-500 md:grid">
              <span>Rol</span>
              <span>Alcance</span>
              <span>Puede</span>
              <span>No puede</span>
            </div>
            <div className="divide-y divide-stone-100">
              {roles.map((role) => (
                <div
                  key={role.role}
                  className="grid gap-2 px-5 py-4 text-xs md:grid-cols-[1fr_1fr_1.4fr_1.4fr] md:gap-4"
                >
                  <div className="flex items-center gap-2 font-bold text-stone-900">
                    <role.icon className="h-4 w-4 text-emerald-700" />
                    {role.role}
                  </div>
                  <div className="text-stone-500">{role.scope}</div>
                  <div className="text-stone-700">{role.can}</div>
                  <div className="text-stone-500">{role.cannot}</div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Seguridad */}
        <section className="border-y border-stone-200 bg-stone-900 text-white">
          <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-emerald-400">
              Seguridad y datos
            </p>
            <h2 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">
              Lo que el cliente no puede ver, no existe para él
            </h2>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-stone-300">
              El seguimiento público devuelve solo lo necesario. Las funciones
              sensibles son security definer y validan rol y transición antes de
              escribir.
            </p>
            <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {security.map((item) => (
                <div
                  key={item.title}
                  className="rounded-2xl border border-white/10 bg-white/5 p-4"
                >
                  <item.icon className="h-5 w-5 text-emerald-400" />
                  <h3 className="mt-2 text-sm font-bold text-white">
                    {item.title}
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-stone-300">
                    {item.text}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Arquitectura */}
        <section className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
          <SectionTitle
            eyebrow="Arquitectura"
            title="Next.js en Vercel, Supabase autoalojado y PostgreSQL como árbitro"
            description="El cliente nunca calcula dinero ni stock. La capa de datos concentra las reglas y la UI se limita a mostrar el resultado."
          />
          <div className="mt-8 grid gap-3 lg:grid-cols-[1fr_auto_1fr_auto_1fr] lg:items-center">
            <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
              <Server className="h-5 w-5 text-sky-600" />
              <h3 className="mt-2 text-sm font-bold">Cliente</h3>
              <p className="mt-1 text-xs leading-relaxed text-stone-600">
                Catálogo, checkout, seguimiento público, panel y vista del
                repartidor. Mobile-first y sin cuenta para el cliente final.
              </p>
            </div>
            <ArrowRight className="mx-auto hidden h-5 w-5 text-stone-300 lg:block" />
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-5 shadow-sm">
              <Layers className="h-5 w-5 text-emerald-700" />
              <h3 className="mt-2 text-sm font-bold">Next.js + RPC</h3>
              <p className="mt-1 text-xs leading-relaxed text-emerald-900/80">
                Server Components y handlers. Las acciones llaman RPC; la UI no
                escribe orders, stock ni eventos directamente.
              </p>
            </div>
            <ArrowRight className="mx-auto hidden h-5 w-5 text-stone-300 lg:block" />
            <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
              <Database className="h-5 w-5 text-purple-600" />
              <h3 className="mt-2 text-sm font-bold">Supabase + PostgreSQL</h3>
              <p className="mt-1 text-xs leading-relaxed text-stone-600">
                Auth, REST, Storage y Realtime. RLS fina, funciones
                transaccionales, auditoría y backups.
              </p>
            </div>
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-stone-200 bg-white p-3 text-xs text-stone-600">
              <span className="font-bold text-stone-900">Checkout:</span>{' '}
              crear_pedido calcula y valida.
            </div>
            <div className="rounded-xl border border-stone-200 bg-white p-3 text-xs text-stone-600">
              <span className="font-bold text-stone-900">Operación:</span>{' '}
              cambiar_estado_pedido mueve stock y evento.
            </div>
            <div className="rounded-xl border border-stone-200 bg-white p-3 text-xs text-stone-600">
              <span className="font-bold text-stone-900">Corrección:</span>{' '}
              revertir_estado_pedido exige motivo y audita.
            </div>
          </div>
        </section>

        {/* Capturas */}
        <section className="border-y border-stone-200 bg-white">
          <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
            <SectionTitle
              eyebrow="Capturas"
              title="El producto, no un mockup"
              description="Vistas reales del entorno de demostración. Los datos son ficticios."
            />
            <div className="mt-8 grid gap-4 md:grid-cols-2">
              <Screenshot
                src="/docs/v2/panel-dueno.jpg"
                alt="Panel del dueño con pedidos y estados"
                caption="Panel del dueño: pedidos, estados, badges, repartidor y acciones."
              />
              <Screenshot
                src="/docs/v2/pedido-detalle.jpg"
                alt="Detalle del pedido con chat y evidencia"
                caption="Detalle: timeline, chat, evidencia, pagos y enlace de seguimiento."
              />
              <Screenshot
                src="/docs/v2/repartidor.jpg"
                alt="Vista del repartidor con asignadas y pool"
                caption="Repartidor: entrega asignada, pool disponible, foto y confirmación."
              />
              <Screenshot
                src="/docs/v2/empleado.jpg"
                alt="Vista del empleado con pedidos"
                caption="Empleado: pedidos y operación diaria; contabilidad fuera de alcance."
              />
              <Screenshot
                src="/docs/v2/catalogo.jpg"
                alt="Catálogo público de la bodega"
                caption="Catálogo público: búsqueda, categorías, stock y checkout."
              />
            </div>
          </div>
        </section>

        {/* Verificación */}
        <section className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
          <SectionTitle
            eyebrow="Verificación"
            title="Lo que se probó antes de publicar"
            description="No se declara listo sin evidencia. Esta es la matriz que se ejecutó para este corte."
          />
          <div className="mt-8 grid gap-4 lg:grid-cols-[0.9fr_1.1fr]">
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-5">
              <div className="flex items-baseline gap-2">
                <span className="text-4xl font-black text-emerald-800">103</span>
                <span className="text-sm font-bold text-emerald-800">
                  pruebas SQL
                </span>
              </div>
              <p className="mt-1 text-xs text-emerald-900/70">
                PostgreSQL local, migraciones 001–014, RLS, stock, chat, fotos,
                seguimiento y reversos.
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                {['tsc', 'ESLint', 'Next build', 'SQL 103/103', 'E2E manual'].map(
                  (item) => (
                    <span
                      key={item}
                      className="inline-flex items-center gap-1 rounded-full border border-emerald-300 bg-white px-2.5 py-1 text-[10px] font-bold text-emerald-800"
                    >
                      <CheckCircle2 className="h-3 w-3" />
                      {item}
                    </span>
                  )
                )}
              </div>
            </div>
            <ul className="grid gap-2 sm:grid-cols-2">
              {verification.map((item) => (
                <li
                  key={item}
                  className="flex items-start gap-2 rounded-xl border border-stone-200 bg-white p-3 text-xs leading-relaxed text-stone-600"
                >
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                  {item}
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* Cómo probar */}
        <section
          id="como-probar"
          className="border-y border-stone-200 bg-white"
        >
          <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
            <SectionTitle
              eyebrow="Cómo probar"
              title="Guion de 10 minutos para la demo"
              description="Tres cuentas, un catálogo y dos pedidos de ejemplo. Todo el recorrido se hace desde el navegador."
            />
            <div className="mt-8 grid gap-5 lg:grid-cols-[1fr_1.2fr]">
              <div className="rounded-2xl border border-stone-200 bg-stone-50/70 p-5">
                <h3 className="flex items-center gap-2 text-sm font-bold">
                  <Users className="h-4 w-4 text-emerald-700" />
                  Cuentas
                </h3>
                <p className="mt-1 text-xs text-stone-500">
                  Contraseña común: <code className="rounded bg-stone-200 px-1.5 py-0.5 font-mono text-[11px]">demo123456</code>
                </p>
                <div className="mt-3 space-y-2">
                  {demoAccounts.map(([role, email, scope]) => (
                    <div
                      key={email}
                      className="rounded-xl border border-stone-200 bg-white p-3 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1">
                        <span className="font-bold text-stone-900">{role}</span>
                        <code className="font-mono text-[11px] text-emerald-700">
                          {email}
                        </code>
                      </div>
                      <p className="mt-1 text-stone-500">{scope}</p>
                    </div>
                  ))}
                </div>
                <div className="mt-4 flex flex-col gap-2">
                  <Link
                    href="/s/bodega-demo"
                    className="inline-flex items-center justify-between rounded-lg bg-emerald-700 px-3.5 py-2.5 text-xs font-bold text-white hover:bg-emerald-800"
                  >
                    Abrir catálogo demo
                    <ExternalLink className="h-3.5 w-3.5" />
                  </Link>
                  <Link
                    href="/login"
                    className="inline-flex items-center justify-between rounded-lg border border-stone-300 bg-white px-3.5 py-2.5 text-xs font-bold text-stone-700 hover:bg-stone-50"
                  >
                    Ir al login del panel
                    <ChevronRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </div>

              <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
                <h3 className="flex items-center gap-2 text-sm font-bold">
                  <ClipboardList className="h-4 w-4 text-emerald-700" />
                  Recorrido sugerido
                </h3>
                <ol className="mt-3 space-y-3 text-xs text-stone-600">
                  {[
                    'Entrá al catálogo, agregá dos productos y completá el checkout.',
                    'En la pantalla de éxito abrí “Seguir mi pedido en vivo”.',
                    'Como dueño, mirá el pedido nuevo, el badge de chat y el detalle.',
                    'Aceptá el pedido: aparece el modal con el impacto en stock.',
                    'Prepará y despachá: elegí a Luis Repartidor del equipo.',
                    'Como repartidor, mirá el #4 asignado y el #6 como Disponible.',
                    'Confirmá la entrega desde el modal del repartidor.',
                    'Volvé al dueño y usá “Revertir estado” con un motivo.',
                  ].map((step, index) => (
                    <li key={step} className="flex gap-2.5">
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-[10px] font-black text-emerald-800">
                        {index + 1}
                      </span>
                      <span>{step}</span>
                    </li>
                  ))}
                </ol>
                <div className="mt-4 rounded-xl border border-sky-200 bg-sky-50 p-3 text-[11px] leading-relaxed text-sky-900">
                  <span className="font-bold">Pedidos de ejemplo:</span> el #4 ya
                  está en camino con repartidor; el #6 está en el pool; el #7 es
                  un pendiente creado desde el checkout con un mensaje sin leer.
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Detalle técnico */}
        <section className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
          <SectionTitle
            eyebrow="Detalle técnico"
            title="Migraciones y RPC que sostienen la v2.0"
            description="Para quien quiera revisar la implementación o replicar el entorno."
          />
          <div className="mt-8 grid gap-4 lg:grid-cols-2">
            <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
              <h3 className="flex items-center gap-2 text-sm font-bold">
                <Database className="h-4 w-4 text-emerald-700" />
                Migraciones
              </h3>
              <div className="mt-3 space-y-2">
                {[
                  ['011_v2_rpc.sql', 'RPC de creación y transición, índice anti-abuso e invitaciones.'],
                  ['012_v2_rls.sql', 'Revoca DML directo; deja SELECT por membresía.'],
                  ['013_v2_operacion.sql', 'Repartidor, pool, chat, fotos, RLS fina y seguimiento.'],
                  ['014_reversos_estado.sql', 'Reversos con motivo, stock y repartidor consistentes.'],
                ].map(([name, text]) => (
                  <div
                    key={name}
                    className="rounded-xl border border-stone-100 bg-stone-50 p-3 text-xs"
                  >
                    <code className="font-mono text-[11px] font-bold text-emerald-800">
                      {name}
                    </code>
                    <p className="mt-1 text-stone-600">{text}</p>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
              <h3 className="flex items-center gap-2 text-sm font-bold">
                <Boxes className="h-4 w-4 text-emerald-700" />
                RPC principales
              </h3>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-left text-[11px]">
                  <thead>
                    <tr className="border-b border-stone-200 text-[10px] uppercase tracking-wide text-stone-400">
                      <th className="py-2 pr-3">Función</th>
                      <th className="py-2 pr-3">Qué hace</th>
                      <th className="py-2">Quién</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {rpcs.map(([name, what, who]) => (
                      <tr key={name}>
                        <td className="py-2 pr-3 align-top">
                          <code className="font-mono text-[10px] font-bold text-emerald-800">
                            {name}
                          </code>
                        </td>
                        <td className="py-2 pr-3 align-top text-stone-600">
                          {what}
                        </td>
                        <td className="py-2 align-top text-stone-500">{who}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <div className="mt-4 rounded-2xl border border-stone-200 bg-white p-5">
            <h3 className="flex items-center gap-2 text-sm font-bold">
              <FileText className="h-4 w-4 text-emerald-700" />
              Archivos clave
            </h3>
            <div className="mt-3 grid gap-2 text-xs text-stone-600 sm:grid-cols-2 lg:grid-cols-3">
              {[
                'supabase/migrations/014_reversos_estado.sql',
                'supabase/tests/v2_rpc.sh',
                'app/panel/OrdersClient.tsx',
                'app/panel/pedidos/[id]/PedidoDetailClient.tsx',
                'components/panel/StatusChangeModal.tsx',
                'utils/orderStatus.ts',
                'app/pedido/[id]/SeguimientoClient.tsx',
                'app/panel/RepartidorView.tsx',
                'docs/v2/IMPLEMENTACION.md',
              ].map((file) => (
                <code
                  key={file}
                  className="rounded-lg border border-stone-100 bg-stone-50 px-2.5 py-2 font-mono text-[10px] text-stone-600"
                >
                  {file}
                </code>
              ))}
            </div>
          </div>
        </section>

        {/* Próximos pasos */}
        <section className="border-t border-stone-200 bg-white">
          <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
            <SectionTitle
              eyebrow="Próximos pasos"
              title="Lo que sigue después de este corte"
              description="La base operativa ya está. Estas son las siguientes capas, no bloqueantes para la demo."
            />
            <div className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {[
                {
                  icon: Zap,
                  title: 'Push web',
                  text: 'VAPID y notificaciones al cliente y al repartidor cuando cambia el estado o llega un mensaje.',
                },
                {
                  icon: CreditCard,
                  title: 'Billing self-serve',
                  text: 'Planes, trial y cobro recurrente sin intervención manual.',
                },
                {
                  icon: QrCode,
                  title: 'Más canales',
                  text: 'Enviar el link de seguimiento por SMS o correo además de WhatsApp.',
                },
                {
                  icon: ClipboardList,
                  title: 'Métricas y E2E',
                  text: 'Tiempo de despacho, entregas por repartidor y pruebas de navegador automatizadas.',
                },
              ].map((item) => (
                <div
                  key={item.title}
                  className="rounded-2xl border border-stone-200 bg-stone-50/70 p-4"
                >
                  <item.icon className="h-5 w-5 text-emerald-700" />
                  <h3 className="mt-2 text-sm font-bold">{item.title}</h3>
                  <p className="mt-1 text-xs leading-relaxed text-stone-600">
                    {item.text}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <footer className="border-t border-stone-200 bg-stone-900 text-stone-300">
          <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-8 text-xs sm:flex-row sm:items-center sm:justify-between sm:px-6">
            <p>
              <span className="font-bold text-white">Mi Bodega v2.0</span> ·
              Documentación del corte de noviembre 2026.
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <Link href="/s/bodega-demo" className="hover:text-white">
                Catálogo
              </Link>
              <Link href="/login" className="hover:text-white">
                Panel
              </Link>
              <Link href="/pedido/7bcaf0ea-e634-4350-9865-b887e822a583?token=44444444-4444-4444-4444-444444444444" className="hover:text-white">
                Seguimiento #4
              </Link>
              <a
                href="https://github.com/JuanQuiro/unitec-bodega"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 hover:text-white"
              >
                GitHub
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          </div>
        </footer>
      </main>
    </div>
  );
}
