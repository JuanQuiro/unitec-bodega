'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Package, ShoppingCart, Store, Calculator, HandCoins, PlusCircle } from 'lucide-react';
import type { MemberRole } from '@/types/bodega';

const navItems = [
  { href: '/panel/venta', label: 'Vender', icon: PlusCircle },
  { href: '/panel', label: 'Pedidos', icon: ShoppingCart },
  { href: '/panel/productos', label: 'Productos', icon: Package },
  { href: '/panel/contable', label: 'Contable', icon: Calculator },
  { href: '/panel/fiados', label: 'Fiados', icon: HandCoins },
  { href: '/panel/tienda', label: 'Tienda', icon: Store },
];

export default function MobileNav({
  role = 'owner',
  unreadMessages = 0,
}: {
  role?: MemberRole;
  unreadMessages?: number;
}) {
  const pathname = usePathname();
  const items =
    role === 'owner'
      ? navItems
      : role === 'repartidor'
      ? navItems.filter((i) => i.href === '/panel')
      : navItems.filter((i) => ['/panel/venta', '/panel', '/panel/productos'].includes(i.href));

  return (
    <nav className="fixed bottom-0 left-0 right-0 z-40 border-t bg-white md:hidden">
      <div
        className={`grid ${
          items.length >= 6
            ? 'grid-cols-6'
            : items.length === 5
            ? 'grid-cols-5'
            : items.length === 4
            ? 'grid-cols-4'
            : items.length === 3
            ? 'grid-cols-3'
            : items.length === 1
            ? 'grid-cols-1'
            : 'grid-cols-2'
        }`}
      >
        {items.map((item) => {
          const isActive =
            item.href === '/panel'
              ? pathname === '/panel'
              : pathname.startsWith(item.href);

          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex flex-col items-center gap-1 py-2 text-xs font-medium transition-colors ${
                isActive ? 'text-green-700' : 'text-gray-500'
              }`}
            >
              <span className="relative">
                <item.icon
                  className={`h-5 w-5 ${isActive ? 'text-green-700' : 'text-gray-400'}`}
                />
                {item.href === '/panel' && unreadMessages > 0 && (
                  <span className="absolute -right-2 -top-1.5 rounded-full bg-rose-600 px-1 py-0.5 text-[9px] font-bold leading-none text-white">
                    {unreadMessages > 9 ? '9+' : unreadMessages}
                  </span>
                )}
              </span>
              {item.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
