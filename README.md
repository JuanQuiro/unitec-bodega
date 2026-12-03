# Mi Bodega

**WhatsApp-first ordering and store management for Latin American corner stores.**

[Live demo](https://unitec-bodega.vercel.app) · [Demo guide](./DEMO.md)

Owners upload their catalog, share a link or QR, and receive orders straight in WhatsApp. The panel also works as a point of sale for a food stand or counter: register a sale, charge cash or credit, and keep the full history. It covers products and stock, store credit, expenses, accounting, and daily cash closing.

---

## What it does

**Storefront**
- Public catalog per store (`/s/[slug]`) with search, category filters, cart, and PWA install
- Product photos, stock, offers, and USD/VES dual pricing
- Automatic exchange rate from [dolarapi](https://ve.dolarapi.com) with a manual refresh action
- Orders without customer registration; checkout sends the full order to WhatsApp

**Counter / food stand**
- Quick-sale screen (`/panel/venta`) with product grid, free-amount lines, cash/credit (fiado), stock control, printable receipt, and WhatsApp receipt
- Stand mode (`solo_retiro`): hide delivery from the catalog and reject delivery orders server-side
- Daily sales summary, last sales, Excel export, and the same order history as catalog orders

**Order operations**
- Status flow: pending → confirmed → preparing → on the way → delivered
- Delivery assignment, prepayment, and customer cancellation
- Per-order chat with photo attachments
- Payment methods with per-currency rules: Zelle, PayPal, Binance USDT, cash, and Pago Móvil

**Back office**
- Products, stock, and Excel catalog import/export
- Delivery zones with cost and minimum order
- Store credit ("fiados"), expenses, accounting, and cash closing
- Team roles (owner / employee), trial and manual subscriptions
- Backup export, QR generation, Spanish terms and privacy pages

---

## Stack

| Layer | Technology |
|---|---|
| **App** | Next.js (App Router), TypeScript, React Server Components |
| **UI** | Tailwind CSS, Radix UI, Lucide, Recharts |
| **Data** | Supabase — Postgres, Auth, Storage, Row Level Security |
| **Files & jobs** | ExcelJS (import/export), QRCode |
| **Ops** | Vercel |

---

## Data model

Fifteen SQL migrations in [`supabase/migrations`](./supabase/migrations) cover stores, products, orders and order events, delivery zones, subscriptions, team members, currencies and offers, order photos, chat, and counter sales.

---

## Run locally

```bash
npm install
cp .env.example .env.local   # fill in your Supabase project
npm run dev
```

Then apply the migrations in `supabase/migrations` and, optionally, `supabase/seed-demo.sql` for the demo store. The demo walkthrough lives in [`DEMO.md`](./DEMO.md).

---

## Status

Live and functional. The public demo runs on seeded data; no real customer data lives in this repository.

Built and maintained by [Juan Quiroz](https://juanquiro.vercel.app).
