export interface Store {
  id: string;
  owner_id: string;
  slug: string;
  nombre: string;
  whatsapp: string;
  logo_url: string | null;
  direccion: string | null;
  activa: boolean;
  solo_retiro: boolean;
  fiado_plazo_dias: number;
  tasa_bcv: number;
  tasa_updated_at: string | null;
  created_at: string;
}

export interface Product {
  id: string;
  store_id: string;
  nombre: string;
  precio: number;
  precio_usd: number;
  descuento_pct: number;
  stock: number;
  foto_url: string | null;
  descripcion: string | null;
  costo: number;
  unidad: 'unidad' | 'kg' | 'detal' | 'bulto';
  categoria:
    | 'comidas'
    | 'postres'
    | 'combos'
    | 'viveres'
    | 'lacteos'
    | 'embutidos'
    | 'limpieza'
    | 'bebidas'
    | 'snacks';
  activo: boolean;
  created_at: string;
}

export interface Zone {
  id: string;
  store_id: string;
  nombre: string;
  costo: number;
  minimo: number;
  created_at: string;
}

export type OrderStatus =
  | 'pendiente'
  | 'confirmado'
  | 'preparando'
  | 'listo'
  | 'en_camino'
  | 'entregado'
  | 'cancelado';

export interface OrderItem {
  product_id: string | null;
  nombre: string;
  cantidad: number;
  precio: number;
  subtotal: number;
}

export type MemberRole = 'owner' | 'empleado' | 'repartidor';

export interface CreatedOrderResult {
  id: string;
  numero: number | null;
  total: number;
  chat_token?: string | null;
  items: OrderItem[];
}

export interface Order {
  id: string;
  store_id: string;
  numero?: number | null;
  tipo?: 'delivery' | 'retiro';
  origen?: 'catalogo' | 'panel' | 'mostrador';
  cliente_nombre: string;
  cliente_telefono: string;
  cliente_direccion: string;
  zone_id: string | null;
  items: OrderItem[];
  total: number;
  estado: OrderStatus;
  motivo_cancelacion?: string | null;
  chat_token?: string;
  pago_anticipado?: boolean;
  repartidor_user_id?: string | null;
  repartidor_nombre?: string | null;
  repartidor_telefono?: string | null;
  notas: string | null;
  metodo_pago: string;
  tasa_bcv: number;
  fiado_plazo_dias?: number | null;
  fiado_vencimiento?: string | null;
  fiado_inicial?: number;
  created_at: string;
  updated_at: string;
}

export interface OrderEvent {
  id: string;
  order_id: string;
  store_id: string;
  tipo: 'estado' | 'edicion' | 'nota';
  desde?: string | null;
  hasta?: string | null;
  motivo?: string | null;
  actor_id?: string | null;
  actor_nombre?: string | null;
  detalle?: Record<string, unknown> | null;
  created_at: string;
}

export const ORDER_STATUSES: OrderStatus[] = [
  'pendiente',
  'confirmado',
  'preparando',
  'listo',
  'en_camino',
  'entregado',
  'cancelado',
];

export const PRODUCT_UNITS = ['unidad', 'kg', 'detal', 'bulto'] as const;

export const PRODUCT_CATEGORIES = [
  'comidas',
  'postres',
  'combos',
  'viveres',
  'lacteos',
  'embutidos',
  'limpieza',
  'bebidas',
  'snacks',
] as const;

// Generic Database type for Supabase client (replace with supabase gen types when linked)
export interface Database {
  public: {
    Tables: {
      stores: { Row: Store & Record<string, unknown>; Insert: Omit<Store, 'id' | 'created_at'>; Update: Partial<Omit<Store, 'id'>>; Relationships: [] };
      products: { Row: Product & Record<string, unknown>; Insert: Omit<Product, 'id' | 'created_at'>; Update: Partial<Omit<Product, 'id'>>; Relationships: [] };
      zones: { Row: Zone & Record<string, unknown>; Insert: Omit<Zone, 'id' | 'created_at'>; Update: Partial<Omit<Zone, 'id'>>; Relationships: [] };
      orders: { Row: Order & Record<string, unknown>; Insert: Omit<Order, 'id' | 'created_at' | 'updated_at'>; Update: Partial<Omit<Order, 'id'>>; Relationships: [] };
      bodega_payments: { Row: Payment & Record<string, unknown>; Insert: Omit<Payment, 'id' | 'created_at'>; Update: Partial<Omit<Payment, 'id'>>; Relationships: [] };
      bodega_expenses: { Row: Expense & Record<string, unknown>; Insert: Omit<Expense, 'id' | 'created_at'>; Update: Partial<Omit<Expense, 'id'>>; Relationships: [] };
      bodega_cash_closings: { Row: CashClosing & Record<string, unknown>; Insert: Omit<CashClosing, 'id' | 'created_at'>; Update: Partial<Omit<CashClosing, 'id'>>; Relationships: [] };
    };
    Views: Record<string, never>;
    Functions: {
      crear_pedido: {
        Args: {
          p_store_id: string;
          p_cliente_nombre: string;
          p_cliente_telefono: string;
          p_cliente_direccion: string;
          p_zone_id: string | null;
          p_tipo: string;
          p_metodo_pago: string;
          p_notas: string | null;
          p_items: { product_id: string; cantidad: number }[];
        };
        Returns: Order;
      };
      configurar_pin_mostrador: {
        Args: { p_store_id: string; p_pin: string };
        Returns: void;
      };
      verificar_pin_mostrador: {
        Args: { p_store_id: string; p_pin: string };
        Returns: boolean;
      };
      crear_venta_mostrador: {
        Args: {
          p_store_id: string;
          p_items: {
            product_id?: string | null;
            nombre?: string;
            precio?: number;
            cantidad: number;
          }[];
          p_cliente_nombre: string;
          p_cliente_telefono: string;
          p_metodo_pago: string;
          p_notas: string | null;
          p_controlar_stock: boolean;
          p_fiado_plazo_dias: number | null;
          p_fiado_vencimiento: string | null;
          p_abono_inicial: number;
          p_metodo_abono: string | null;
          p_moneda_abono: 'VES' | 'USD';
          p_referencia_abono: string | null;
        };
        Returns: Order;
      };
      cambiar_estado_pedido: {
        Args: {
          p_order_id: string;
          p_next: string;
          p_motivo: string | null;
          p_repartidor_nombre: string | null;
          p_repartidor_telefono: string | null;
        };
        Returns: Order;
      };
      revertir_estado_pedido: {
        Args: {
          p_order_id: string;
          p_prev: string;
          p_motivo: string;
        };
        Returns: Order;
      };
      despachar_pedido: {
        Args: {
          p_order_id: string;
          p_user_id: string | null;
          p_nombre: string | null;
          p_telefono: string | null;
        };
        Returns: Order;
      };
      asignar_repartidor: {
        Args: {
          p_order_id: string;
          p_user_id: string | null;
          p_nombre: string | null;
          p_telefono: string | null;
        };
        Returns: Order;
      };
      reclamar_entrega: {
        Args: { p_order_id: string };
        Returns: Order;
      };
      equipo_repartidores: {
        Args: { p_store_id: string };
        Returns: RepartidorOption[];
      };
      chat_marcar_leido: {
        Args: { p_order_id: string };
        Returns: null;
      };
      registrar_foto_pedido: {
        Args: { p_order_id: string; p_kind: string; p_path: string };
        Returns: OrderPhoto;
      };
      pedido_seguimiento: {
        Args: { p_order: string; p_token: string };
        Returns: SeguimientoData | null;
      };
      pedido_chat_leer: {
        Args: { p_order: string; p_token: string };
        Returns: ChatMessage[];
      };
      pedido_chat_enviar: {
        Args: {
          p_order: string;
          p_token: string;
          p_nombre: string;
          p_body: string;
          p_photo: string | null;
        };
        Returns: ChatMessage;
      };
      pedido_cancelar_cliente: {
        Args: { p_order: string; p_token: string };
        Returns: Order;
      };
      pedido_con_token: {
        Args: { p_order: string; p_token: string };
        Returns: Order | null;
      };
      pedido_eventos_publicos: {
        Args: { p_order: string; p_token: string };
        Returns: OrderEvent[];
      };
      puede_ver_pedido: {
        Args: { p_order_id: string };
        Returns: boolean;
      };
      order_id_de_path: {
        Args: { p_name: string };
        Returns: string | null;
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
}

// --- Contabilidad ---

export const PAYMENT_METHODS = [
  'efectivo',
  'efectivo_bs',
  'pago_movil',
  'transferencia',
  'tarjeta',
  'zelle',
  'paypal',
  'binance',
  'usdt',
  'fiado',
] as const;

export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export interface Payment {
  id: string;
  store_id: string;
  order_id: string | null;
  cliente_nombre: string;
  monto: number;
  moneda: 'VES' | 'USD';
  metodo: string;
  referencia: string;
  tasa_bcv: number;
  created_at: string;
}

export type ExpenseType = 'operativo' | 'retiro';

export interface Expense {
  id: string;
  store_id: string;
  descripcion: string;
  categoria: string;
  proveedor: string;
  monto: number;
  moneda: 'VES' | 'USD';
  metodo: string;
  tipo: ExpenseType;
  tasa_bcv: number;
  created_at: string;
}

export interface CashClosing {
  id: string;
  store_id: string;
  fecha: string;
  declarado: number;
  notas: string;
  created_at: string;
}

// --- Operación v2: chat, fotos y seguimiento ---

export interface ChatMessage {
  id: string;
  store_id: string;
  order_id: string;
  autor: 'cliente' | 'bodega';
  autor_nombre: string | null;
  body: string;
  photo_path: string | null;
  leido_bodega: boolean;
  leido_cliente: boolean;
  created_at: string;
}

export type OrderPhotoKind = 'preparacion' | 'entrega' | 'comprobante' | 'otro';

export interface OrderPhoto {
  id: string;
  store_id: string;
  order_id: string;
  kind: OrderPhotoKind;
  path: string;
  created_at: string;
}

export interface OrderPhotoView extends OrderPhoto {
  url: string | null;
}

export interface RepartidorOption {
  user_id: string;
  nombre: string;
  email: string | null;
  telefono: string | null;
}

export interface SeguimientoEvent {
  estado: string;
  motivo: string | null;
  created_at: string;
}

export interface SeguimientoOrder {
  id: string;
  numero: number | null;
  estado: OrderStatus;
  tipo: 'delivery' | 'retiro';
  items: OrderItem[];
  total: number;
  cliente_nombre: string;
  cliente_direccion: string;
  notas: string | null;
  metodo_pago: string;
  tasa_bcv: number;
  motivo_cancelacion: string | null;
  repartidor_nombre: string | null;
  created_at: string;
  updated_at: string;
  zona: string | null;
}

export interface SeguimientoStore {
  nombre: string;
  slug: string;
  whatsapp: string;
  logo_url: string | null;
}

export interface SeguimientoData {
  order: SeguimientoOrder;
  store: SeguimientoStore;
  events: SeguimientoEvent[];
  messages: ChatMessage[];
}
