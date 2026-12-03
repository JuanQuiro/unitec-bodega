'use client';

import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import {
  Store,
  Product,
  Zone,
  OrderItem,
  Order,
  CreatedOrderResult,
} from '@/types/bodega';
import { StoreHeader } from '@/components/catalog/StoreHeader';
import { SearchBar } from '@/components/catalog/SearchBar';
import { CategoryFilter } from '@/components/catalog/CategoryFilter';
import { ProductGrid } from '@/components/catalog/ProductGrid';
import { ProductQuickView } from '@/components/catalog/ProductQuickView';
import { CartDrawer } from '@/components/catalog/CartDrawer';
import { createClient } from '@/utils/supabase/client';
import { precioVenta } from '@/utils/accounting';
import { InstallPrompt } from '@/components/InstallPrompt';
import { ShoppingCart } from 'lucide-react';

interface CatalogClientProps {
  store: Store;
  products: Product[];
  zones: Zone[];
}

function QuickViewOpener({
  products,
  onOpen,
}: {
  products: Product[];
  onOpen: (p: Product) => void;
}) {
  const searchParams = useSearchParams();
  const pid = searchParams.get('p');
  useEffect(() => {
    if (!pid) return;
    const found = products.find((p) => p.id === pid);
    if (found) onOpen(found);
  }, [pid, products, onOpen]);
  return null;
}

export default function CatalogClient({
  store,
  products,
  zones,
}: CatalogClientProps) {
  const [search, setSearch] = useState<string>('');
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [cartItems, setCartItems] = useState<OrderItem[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [quickView, setQuickView] = useState<Product | null>(null);

  const filteredProducts = products.filter((product) => {
    const matchesSearch = product.nombre
      .toLowerCase()
      .includes(search.toLowerCase());
    const matchesCategory =
      !selectedCategory || product.categoria === selectedCategory;
    return matchesSearch && matchesCategory;
  });

  const addToCart = (product: Product, quantity = 1) => {
    const unit = precioVenta(product, store.tasa_bcv);
    setCartItems((prev) => {
      const existing = prev.find((item) => item.product_id === product.id);
      if (existing) {
        const next = Math.min(product.stock, existing.cantidad + quantity);
        return prev.map((item) =>
          item.product_id === product.id
            ? { ...item, cantidad: next, subtotal: next * unit }
            : item
        );
      }
      const qty = Math.min(quantity, product.stock);
      return [
        ...prev,
        {
          product_id: product.id,
          nombre: product.nombre,
          cantidad: qty,
          precio: unit,
          subtotal: qty * unit,
        },
      ];
    });
  };

  const updateQuantity = (productId: string, quantity: number) => {
    if (quantity <= 0) {
      setCartItems((prev) =>
        prev.filter((item) => item.product_id !== productId)
      );
      return;
    }

    const product = products.find((p) => p.id === productId);
    if (!product || quantity > product.stock) return;

    setCartItems((prev) =>
      prev.map((item) =>
        item.product_id === productId
          ? { ...item, cantidad: quantity, subtotal: quantity * item.precio }
          : item
      )
    );
  };

  const removeFromCart = (productId: string) => {
    setCartItems((prev) =>
      prev.filter((item) => item.product_id !== productId)
    );
  };

  const submitOrder = async (orderData: {
    cliente_nombre: string;
    cliente_telefono: string;
    cliente_direccion: string;
    zone_id: string | null;
    tipo?: 'delivery' | 'retiro';
    notas: string;
    metodo_pago: string;
  }): Promise<CreatedOrderResult> => {
    const supabase = createClient();
    const isRetiro = orderData.tipo === 'retiro';

    // El navegador solo envía la intención de compra. Precios, descuentos,
    // delivery y total se calculan en crear_pedido (servidor).
    const { data, error } = await supabase.rpc('crear_pedido', {
      p_store_id: store.id,
      p_cliente_nombre: orderData.cliente_nombre,
      p_cliente_telefono: orderData.cliente_telefono,
      p_cliente_direccion: isRetiro
        ? 'Retiro en bodega'
        : orderData.cliente_direccion,
      p_zone_id: isRetiro ? null : orderData.zone_id,
      p_tipo: isRetiro ? 'retiro' : 'delivery',
      p_metodo_pago: orderData.metodo_pago,
      p_notas: orderData.notas || null,
      p_items: cartItems.map((item) => ({
        product_id: item.product_id,
        cantidad: item.cantidad,
      })),
    });

    if (error) throw new Error(error.message);

    const created = data as Order;
    const items = Array.isArray(created.items) ? created.items : cartItems;

    setCartItems([]);

    return {
      id: created.id,
      numero: created.numero ?? null,
      total: Number(created.total),
      chat_token: created.chat_token ?? null,
      items,
    };
  };

  return (
    <div className="min-h-screen bg-gray-50">
      <StoreHeader store={store} />

      <main className="mx-auto max-w-6xl px-4 py-6">
        <div className="mb-6 space-y-4">
          <SearchBar value={search} onChange={setSearch} />
          <CategoryFilter
            selected={selectedCategory}
            onSelect={setSelectedCategory}
          />
        </div>

        <ProductGrid products={filteredProducts} tasaBcv={store.tasa_bcv} onAddToCart={(p) => addToCart(p)} onQuickView={setQuickView} />
      </main>

      <ProductQuickView product={quickView} storeSlug={store.slug} storeTasa={store.tasa_bcv} onClose={() => setQuickView(null)} onAdd={addToCart} />
      <Suspense fallback={null}>
        <QuickViewOpener products={products} onOpen={setQuickView} />
      </Suspense>

      {cartItems.length > 0 && (
        <button
          onClick={() => setCartOpen(true)}
          className="fixed bottom-6 right-6 flex h-14 w-14 items-center justify-center rounded-full bg-green-600 text-white shadow-lg hover:bg-green-700"
          aria-label="Abrir carrito"
        >
          <ShoppingCart className="h-6 w-6" />
          <span className="absolute -right-1 -top-1 flex h-6 w-6 items-center justify-center rounded-full bg-red-500 text-xs font-bold">
            {cartItems.reduce((sum, item) => sum + item.cantidad, 0)}
          </span>
        </button>
      )}

      <CartDrawer
        isOpen={cartOpen}
        onClose={() => setCartOpen(false)}
        items={cartItems}
        products={products}
        zones={zones}
        storeName={store.nombre}
        storeWhatsapp={store.whatsapp}
      soloRetiro={store.solo_retiro}
        onUpdateQuantity={updateQuantity}
        onRemove={removeFromCart}
        onSubmitOrder={submitOrder}
      />
      <InstallPrompt />
    </div>
  );
}
