'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Plus } from 'lucide-react';

export function QuickSaleButton() {
  const pathname = usePathname();
  if (pathname.startsWith('/panel/venta')) return null;

  return (
    <Link
      href="/panel/venta"
      className="fixed bottom-20 right-4 z-30 inline-flex items-center gap-2 rounded-full bg-green-700 px-4 py-3 text-sm font-bold text-white shadow-lg shadow-green-900/20 transition-transform hover:scale-105 hover:bg-green-800 md:bottom-6 md:right-6 print:hidden"
      title="Registrar una venta de mostrador"
    >
      <Plus className="h-5 w-5" />
      Vender
    </Link>
  );
}
