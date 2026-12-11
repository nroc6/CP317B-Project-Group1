# Basket | Ontario Farmers' Market Pre-Order Platform

Basket is a responsive pre-order platform for Ontario farmers' markets. Customers reserve local produce, bread, honey, cheese and more in advance, then pick up at the market.

**Pickup only**: no card details are collected. Customers pay the vendor in person at the stall.

Live site: <https://cp317b-project-group1.vercel.app/>

---

## 🌾 Key Features

1. **Market map and list (`/`)**
   - A custom-coloured vector map (MapLibre inside Leaflet, with OpenFreeMap data) that matches the site theme. Devices without WebGL 2 get standard OpenStreetMap tiles.
   - Picking a market glides the map to it and opens a card. Pins that would overlap on phones merge into a numbered pin that zooms in.
   - Works with mouse, touch and keyboard, and respects the reduced-motion setting.
   - With location shared: markets sorted by distance, with a "Within 25 km" filter. Also "Open Saturday" and "Year-round" filters.

2. **Market and vendor pages (`/markets/:id`, `/vendors/:id`)**
   - Hours, season, announcements, directions and a vendor list.
   - Products sold by item, by weight, or by weight in pieces (estimated price), with stock levels and photos.
   - Reviews (1–5 stars) only from completed pickups.

3. **Cart and orders (`/cart`)**
   - Items grouped by stall, with pickup dates taken from each market's real opening days over the next three weeks.
   - Order history, cancellation and reviews.

4. **Vendor dashboard (`/dashboard`)**
   - Add, edit, duplicate and delete products, set weekly stock and restock, upload photos.
   - Mark orders as picked up or missed.

5. **Staff panel (`/admin`)**
   - New vendor stalls must be approved before shoppers see them.

6. **Accounts**
   - Supabase authentication with customer, vendor and staff roles, and password reset.
   - Orders, favourites and products are stored in the Supabase database.

---

## 🚀 Running Locally

### Quick start (offline, no keys needed)

You only need Node.js 20 or newer.

```bash
npm install
npm run local          # opens on http://localhost:3000
```

This starts a local stand-in for Supabase (`local/mock-supabase.mjs`) next to the normal app server, with all the markets, vendors and products already loaded. Accounts, orders, reviews, favourites and photos are saved in `local/.data/` and persist between runs. Run `npm run local:reset` to start over from the seed data.

| Account | Password | What to try |
| :--- | :--- | :--- |
| `customer@basket.ca` | `demo1234` | Browse, search, cart, check out, cancel, review, favourites |
| `vendor@basket.ca` | `demo1234` | Vendor dashboard for Harvest Table Organics: products, stock, photos, mark orders picked up or missed |
| `staff@basket.ca` | `demo1234` | Admin Panel (`/admin`): approve the pending stall "Shah Family Greens" |
| `newvendor@basket.ca` | `demo1234` | A vendor whose stall is still waiting for approval |

There's no email locally. A password-reset link is printed in the terminal instead.

### With a real Supabase project

You need Node.js and a Supabase project with the Basket tables.

```bash
npm install
cp .env.example .env   # then fill in your Supabase keys
npm run dev            # app and API on http://localhost:3000
```

If port 3000 is taken, set `PORT` to another number in `.env`.

| Command | What it does |
| :--- | :--- |
| `npm run build` | Production build into `dist/` |
| `npm start` | Serve the production build (macOS or Linux) |
| `npm run lint` | Type check |
| `node src/lib/pickup.test.mjs` | Pickup date self-check |

### Environment variables

| Name | Used by | Notes |
| :--- | :--- | :--- |
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | Browser | Public project URL and anon key |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Server | **Keep the service-role key secret** |
| `ENABLE_DEMO_ACCOUNTS` | Server | Set to `false` to turn demo logins off |
| `DEMO_ACCOUNT_PASSWORD` | Server | Leave as `demo1234`; the login buttons fill in that value |
| `PORT`, `APP_URL` | Server | Local port and public site address |

The map needs no API key.

### Database

Run [docs/migrations/2026-11-30_product_selling_stock_photos.sql](docs/migrations/2026-11-30_product_selling_stock_photos.sql) once in the Supabase SQL editor to enable stock, weights and product photos. Until then the app works without those options. The repository does not include the script that creates the base tables.

### Deploying to Vercel

`vercel.json` and `api/index.ts` run the Express API as a serverless function and serve the app from the same project. Add the environment variables in the Vercel project settings.

---

## 🔑 Demo Accounts

Use the demo buttons on `/login` (shown when demo accounts are enabled):

| Role | Email | Password |
| :--- | :--- | :--- |
| Customer | `customer@basket.ca` | `demo1234` |
| Vendor (*Harvest Table Organics*) | `vendor@basket.ca` | `demo1234` |

---

## 📁 Project Structure

```
├── api/index.ts          # Vercel entry for the API
├── server.ts             # Local server (API + app)
├── server/
│   ├── app.ts            # Express routes
│   └── models/           # Users, products, orders, reviews, favourites, staff approval
├── src/
│   ├── App.tsx           # Routes and layout
│   ├── index.css         # Tailwind theme, animations, map pin styles
│   ├── pages/            # One file per screen
│   ├── components/       # Header, footer, map, order and product rows
│   ├── context/          # Auth and cart, toasts, confirm dialogs
│   └── lib/
│       ├── mapStyle.js   # Map colours and layers
│       ├── groupPoints.js# Merges overlapping pins
│       ├── pickup.js     # Pickup dates (shared with the server)
│       ├── selling.js    # Prices, units and stock (shared with the server)
│       ├── geo.js        # Location and distance
│       └── supabase.js   # Browser Supabase client
└── docs/                 # Specification, roadmap, migrations
```

---

## 🎨 Design

Colours and fonts are defined at the top of [src/index.css](src/index.css).

- **Brand green** `#2C6B3F`, **dark green** `#17432A`
- **Paper** `#F9FBF7`, **leaf** `#B7DD9B`
- **Fonts**: Bricolage Grotesque (headings), Inter (interface)

To recolour the map, edit the list at the top of [src/lib/mapStyle.js](src/lib/mapStyle.js).
