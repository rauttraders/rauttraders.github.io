# PROJECT_CONTEXT.md — Raut Traders Audit & Architecture Context

Generated from a read-only audit of `/home/rohan/web_thinks/org/black_rose/ganesh_raut`. Every claim cites exact file paths and line numbers observed in the repository.

---

## 1. Overview

### What the app does & who uses it
- **Purpose:** Wholesale FMCG distribution storefront and order-taking platform for **Raut Traders** (`frontend/index.html:12-45`).
- **Customers (Shoppers):** No accounts or login (`frontend/src/components/Navbar/ProfileMenu.tsx:13`). Browse/search active products, manage a 2-hour `localStorage` basket (`frontend/src/hooks/useShopCart.ts:3-46`), optionally add contact details (`name`, `phone`, `email`), record orders on the backend, open a pre-filled WhatsApp chat to finalize delivery/payment (`frontend/src/components/Order/OrderModal.tsx:44-47`), view/download A4 PDF receipts (`frontend/src/components/Order/ReceiptDialog.tsx:56-75`), and submit enquiries (`frontend/src/components/Contact/ContactSection.tsx:35-58`).
- **Admin:** Single-owner/admin panel (`/admin`, `frontend/src/main.tsx:52-64`) to view analytics (`DashboardPage.tsx`), manage orders and export CSVs (`OrdersPage.tsx`), manage contact inbox (`InboxPage.tsx`), manage products/categories/brands/hero slides/WhatsApp template/site settings, crop/remove-background on images (`frontend/src/admin/imageTools.ts`), and export/restore JSON backups (`backend/src/routes/admin/index.ts:200-225`).

### Approximate scale & enforced limits
- **Products:** Max `1000` (`backend/src/lib/clean.ts:104`).
- **Categories:** Max `200` (`backend/src/lib/clean.ts:122`).
- **Brands:** Max `500` (`backend/src/lib/clean.ts:123`).
- **Slides:** Max `20` (`backend/src/lib/clean.ts:125`).
- **Orders:** Hard-capped at `15` orders/hour per visitor IP hash and `300` orders/hour site-wide (`backend/src/routes/public.ts:55-56`). Restore supports up to `20,000` orders / `60,000` lines (`backend/src/lib/clean.ts:137-138`); Admin ledger loads newest `2,000` (`backend/src/db/orders.ts:74`).
- **Admin users:** Schema supports multiple rows (`admins` table, `backend/migrations/0001_init.sql:94-103`), bootstrapped once from `ADMIN_USER`/`ADMIN_PASSWORD` secrets (`backend/src/routes/admin/index.ts:55-68`); no "create second admin" endpoint exists (`backend/src/routes/admin/index.ts`).

### Tech stack & hosting
- **Frontend (`frontend/`):** React `19.3.1`, TypeScript `~7.0.2`, Vite `8.3.6`, Tailwind CSS `4.3.4`, React Router DOM `7.18.5`, `lucide-react` `1.69.0` (`frontend/package.json:16-32`). Hosted statically on **GitHub Pages** via `.github/workflows/deploy.yml:1-55`.
- **Backend (`backend/`):** Hono `4.12.0`, TypeScript `7.0.2`, Wrangler `4.166.0` (`backend/package.json:16-23`). Hosted on **Cloudflare Workers** (free plan) with **Cloudflare D1 (SQLite)** (`backend/wrangler.jsonc:1-13`).
- **KV / R2 / Queues / Durable Objects:** **NOT PRESENT** (`backend/wrangler.jsonc:1-58`). Images are stored as `BLOB` rows in D1 (`backend/migrations/0001_init.sql:57-63`).
- **Legacy local server (`frontend/server/`):** A standalone Node.js `db.json` server (`frontend/server/index.mjs`, `frontend/server/dev.mjs`) still exists for local development (`frontend/package.json:7,12-13`, `frontend/vite.config.ts:33,44`).

### Folder structure
```text
.
├── .github/workflows/deploy.yml        # GitHub Pages build & deploy workflow
├── backend/
│   ├── docs/                           # ARCHITECTURE.md, SECURITY-REVIEW.md
│   ├── migrations/                     # 0001_init.sql .. 0004_order_customer.sql
│   ├── scripts/migrate-from-node-server.mjs
│   ├── src/
│   │   ├── db/                         # admins, attempts, audit, catalogue, contacts, images, limits, orders, sessions
│   │   ├── lib/                        # clean, crypto, http, imageInfo, validate
│   │   ├── middleware/                 # cors, limits, security
│   │   ├── routes/                     # public.ts, contacts.ts, admin/index.ts
│   │   ├── env.ts
│   │   └── index.ts
│   ├── tests/                          # run.mjs + api, security, hardening, browser, parity, https
│   └── wrangler.jsonc
├── frontend/
│   ├── public/                         # _headers, icons, robots.txt, sitemap.xml
│   ├── server/                         # Legacy Node JSON-file server + data/
│   └── src/
│       ├── admin/                      # AdminLayout, auth, analytics, imageTools, charts/, pages/, ui/
│       ├── assets/                     # Bundled logo & company logos
│       ├── components/                 # Navbar, PromoModal, Shop, Basket, Order, Contact, About, Footer, ui
│       ├── context/CartContext.tsx     # Unused legacy context
│       ├── data/                       # company.ts (defaultSettings), legacy static files
│       ├── hooks/                      # useLanguage, useTheme, useShopCart, useRecentOrders
│       ├── i18n/translations.ts        # en, hi, mr
│       ├── lib/                        # api, format, legacy, links, media, order, receiptPdf, validation, whatsapp
│       ├── pages/                      # Info/legal pages
│       └── store/                      # StoreContext.tsx, seed.ts, types.ts
└── info/                               # Source marketing assets & template image
```

---

## 2. Cloudflare Config

### [CODE] `backend/wrangler.jsonc` (`backend/wrangler.jsonc:1-58`)
```jsonc
// Cloudflare Worker config (free plan) — the API only; the website is on GitHub Pages. Replace REPLACE_WITH_D1_ID after `npx wrangler d1 create raut-traders`.
{
	"name": "raut-traders",
	"main": "src/index.ts",
	"compatibility_date": "2026-11-01",
	"d1_databases": [
		{
			"binding": "DB",
			"database_name": "raut-traders",
			"database_id": "c06793e1-fc76-4581-8277-87de35ddec10",
			"migrations_dir": "migrations"
		}
	],
	// Rate limits per visitor address (Cloudflare's built-in limiter; no database writes).
	"ratelimits": [
		{
			"name": "GLOBAL_LIMITER",
			"namespace_id": "1001",
			"simple": {
				"limit": 120,
				"period": 60
			}
		}, // any /api call
		{
			"name": "LOGIN_LIMITER",
			"namespace_id": "1002",
			"simple": {
				"limit": 10,
				"period": 60
			}
		}, // sign-in attempts
		{
			"name": "UPLOADS_LIMITER",
			"namespace_id": "1003",
			"simple": {
				"limit": 300,
				"period": 60
			}
		} // image downloads
	],
	// Daily clean-up of expired sessions and old rate-limit rows (03:00 IST).
	"triggers": {
		"crons": [
			"30 21 * * *"
		]
	},
	"vars": {
		"SITE_NAME": "Raut Trader's",
		// The website's address(es) — exact origin only (no path, no trailing slash). For a GitHub Pages project site this is
		// https://<your-github-name>.github.io  (the repository name is NOT part of it). Add a custom domain here too if you use one.
		"ALLOWED_ORIGINS": "https://rauttraders.github.io",
		// Password hashing rounds. 5000 fits the free plan's ~10 ms CPU limit; on a paid plan raise it (max 100000).
		"PBKDF2_ITERATIONS": "5000"
	}
	// Secrets (never in this file): set with `wrangler secret put NAME` or .dev.vars locally
	//   PASSWORD_PEPPER  (long random string mixed into password hashes — keep it safe; if it is lost every admin password must be reset)
	//   ADMIN_USER, ADMIN_PASSWORD  (create the first admin the very first time someone signs in; the password must then be changed)
}
```

### Environment variables, bindings, and secrets (names only)
- **Cloudflare Worker Bindings (`backend/src/env.ts:1-11`, `backend/wrangler.jsonc:6-40`):**
  - `DB` (D1Database)
  - `GLOBAL_LIMITER` (RateLimit — `120 / 60s`)
  - `LOGIN_LIMITER` (RateLimit — `10 / 60s`)
  - `UPLOADS_LIMITER` (RateLimit — `300 / 60s`)
- **Cloudflare Worker Plain Vars (`backend/src/env.ts:4-17`, `backend/wrangler.jsonc:47-54`):**
  - `SITE_NAME`
  - `ALLOWED_ORIGINS`
  - `PBKDF2_ITERATIONS`
- **Cloudflare Worker Secrets (`backend/src/env.ts:12-15`, `backend/.dev.vars.example:4-7`):**
  - `PASSWORD_PEPPER`
  - `ADMIN_USER`
  - `ADMIN_PASSWORD`
- **Frontend Build / CI / Dev Env Vars (`.github/workflows/deploy.yml:37-38`, `frontend/.env.example:6-8`, `frontend/vite.config.ts:31-42`):**
  - `VITE_API_URL`
  - `VITE_BASE`
  - `API_URL` (local Vite proxy target only)

---

## 3. Database

### [CODE] Migration `0001_init.sql` (`backend/migrations/0001_init.sql:1-136`)
```sql
-- Raut Traders — D1 (SQLite) schema. EVERYTHING lives here: catalogue, settings, images, orders, admin login.
-- No shopper personal data is stored anywhere.

-- ───────────── catalogue ─────────────
CREATE TABLE categories (
  id    TEXT PRIMARY KEY,
  name  TEXT NOT NULL,
  sort  INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE brands (
  id    TEXT PRIMARY KEY,
  name  TEXT NOT NULL,
  logo  TEXT NOT NULL DEFAULT '',       -- image reference: "/uploads/<id>", "asset:…" (bundled) or a URL
  sort  INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE products (
  id           TEXT PRIMARY KEY,
  name         TEXT NOT NULL,
  company      TEXT NOT NULL,            -- brand name shown on the card
  category_id  TEXT NOT NULL,
  description  TEXT NOT NULL DEFAULT '',
  size         TEXT NOT NULL DEFAULT '',
  price        INTEGER NOT NULL CHECK (price >= 0),          -- rupees
  mrp          INTEGER CHECK (mrp IS NULL OR mrp >= 0),
  image        TEXT NOT NULL DEFAULT '', -- image reference (see above)
  is_logo      INTEGER NOT NULL DEFAULT 0,
  active       INTEGER NOT NULL DEFAULT 1,
  sort         INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_products_active ON products(active, category_id);

CREATE TABLE slides (
  id     TEXT PRIMARY KEY,
  title  TEXT NOT NULL DEFAULT '',
  image  TEXT NOT NULL DEFAULT '',
  scale  REAL NOT NULL DEFAULT 1,
  sort   INTEGER NOT NULL DEFAULT 0
);

-- Site text, hero, WhatsApp message settings, … : one JSON document per key.
CREATE TABLE settings (
  key         TEXT PRIMARY KEY,
  value       TEXT NOT NULL,             -- JSON
  updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Small flags ("seeded", schema notes …).
CREATE TABLE meta (
  key    TEXT PRIMARY KEY,
  value  TEXT NOT NULL
);

-- ───────────── images (stored in the database, as BLOBs) ─────────────
-- id = SHA-256 of the bytes, so the same picture is stored once. D1 limits a row to ~2 MB, so uploads are capped well below that.
CREATE TABLE images (
  id          TEXT PRIMARY KEY,
  mime        TEXT NOT NULL CHECK (mime IN ('image/png','image/jpeg','image/webp','image/gif')),
  bytes       BLOB NOT NULL,
  size        INTEGER NOT NULL CHECK (size <= 1500000),
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ───────────── orders (what was ordered + the total, nothing about the buyer) ─────────────
CREATE TABLE orders (
  id          TEXT PRIMARY KEY,          -- "RT-1004"
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  total       INTEGER NOT NULL CHECK (total >= 0),
  sample      INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_orders_created ON orders(created_at DESC);

CREATE TABLE order_items (
  order_id     TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id   TEXT NOT NULL,
  name         TEXT NOT NULL,            -- snapshot at order time
  company      TEXT NOT NULL,
  category_id  TEXT NOT NULL,
  size         TEXT NOT NULL,
  price        INTEGER NOT NULL,         -- unit price at order time
  qty          INTEGER NOT NULL CHECK (qty BETWEEN 1 AND 999),
  PRIMARY KEY (order_id, product_id)
);

-- Race-free sequential order numbers.
CREATE TABLE counters (
  name   TEXT PRIMARY KEY,
  value  INTEGER NOT NULL
);
INSERT INTO counters (name, value) VALUES ('order', 1000);

-- ───────────── admin login (username + password, all in the database) ─────────────
CREATE TABLE admins (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  username       TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash  TEXT NOT NULL,          -- "pbkdf2$sha256$<iterations>$<salt b64>$<hash b64>"
  must_change    INTEGER NOT NULL DEFAULT 0,
  name           TEXT NOT NULL DEFAULT 'Administrator',
  email          TEXT NOT NULL DEFAULT '',
  photo          TEXT NOT NULL DEFAULT '',-- image reference
  created_at     TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Server-side sessions. Only the SHA-256 of the cookie token is stored, so a leaked database can't be used to log in.
CREATE TABLE sessions (
  id          TEXT PRIMARY KEY,           -- sha256(token) hex
  admin_id    INTEGER NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
  created_at  INTEGER NOT NULL,           -- unix ms
  expires_at  INTEGER NOT NULL
);
CREATE INDEX idx_sessions_expiry ON sessions(expires_at);

-- Brute-force protection: failed sign-ins per key ("user:<name>" and "ip:<addr>").
CREATE TABLE login_attempts (
  key           TEXT PRIMARY KEY,
  fails         INTEGER NOT NULL DEFAULT 0,
  window_start  INTEGER NOT NULL,         -- unix ms
  locked_until  INTEGER NOT NULL DEFAULT 0
);

-- Public order endpoint abuse guard: orders per IP-hash per window.
CREATE TABLE order_limits (
  key           TEXT PRIMARY KEY,
  hits          INTEGER NOT NULL,
  window_start  INTEGER NOT NULL
);

-- Who did what in the admin panel.
CREATE TABLE audit_log (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  at      TEXT NOT NULL DEFAULT (datetime('now')),
  actor   TEXT NOT NULL,
  action  TEXT NOT NULL,
  detail  TEXT NOT NULL DEFAULT ''
);
```

### [CODE] Migration `0002_hardening.sql` (`backend/migrations/0002_hardening.sql:1-9`)
```sql
-- Duplicate-order protection: a browser sends a random "Idempotency-Key" with each order; sending the same key again
-- (double tap, bad connection, automatic retry) returns the first order instead of creating a second one.
CREATE TABLE idempotency (
  key          TEXT PRIMARY KEY,          -- 8–64 characters chosen by the browser
  order_id     TEXT NOT NULL,
  fingerprint  TEXT NOT NULL,             -- hash of the basket, so the same key cannot be reused for a different order
  created_at   INTEGER NOT NULL           -- unix ms
);
CREATE INDEX idx_idempotency_created ON idempotency(created_at);
```

### [CODE] Migration `0003_contact_messages.sql` (`backend/migrations/0003_contact_messages.sql:1-21`)
```sql
-- Contact messages submitted by visitors via the "Send us a message" form on the website.
-- Each row is one enquiry. No passwords or financial data are stored here.
CREATE TABLE contact_messages (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  name        TEXT    NOT NULL,                 -- visitor's name (required)
  shop_name   TEXT    NOT NULL DEFAULT '',      -- visitor's shop / business name (optional)
  phone       TEXT    NOT NULL,                 -- visitor's phone number (required)
  message     TEXT    NOT NULL DEFAULT '',      -- free-text message (optional)
  read        INTEGER NOT NULL DEFAULT 0,       -- 0 = unread, 1 = read
  archived    INTEGER NOT NULL DEFAULT 0        -- 0 = inbox, 1 = archived
);
CREATE INDEX idx_contact_messages_created ON contact_messages(created_at DESC);
CREATE INDEX idx_contact_messages_read    ON contact_messages(read, archived);

-- Contact rate limiting: submissions per IP per window (mirrors order_limits pattern).
CREATE TABLE contact_limits (
  key           TEXT    PRIMARY KEY,
  hits          INTEGER NOT NULL,
  window_start  INTEGER NOT NULL
);
```

### [CODE] Migration `0004_order_customer.sql` (`backend/migrations/0004_order_customer.sql:1-3`)
```sql
ALTER TABLE orders ADD COLUMN customer_name TEXT NOT NULL DEFAULT '';
ALTER TABLE orders ADD COLUMN customer_phone TEXT NOT NULL DEFAULT '';
ALTER TABLE orders ADD COLUMN customer_email TEXT NOT NULL DEFAULT '';
```

### Table growth & cleanup/archival
- **Unbounded / growing tables:**
  - `orders` + `order_items` (`0001_init.sql:66-84`, `0004_order_customer.sql:1-3`): 1 `orders` row + `k` `order_items` rows per order (`k ≤ 60`). **Never auto-deleted or archived.**
  - `contact_messages` (`0003_contact_messages.sql:3-12`): 1 row per contact submission. **Never auto-deleted** (admin must delete manually).
  - `contact_limits` (`0003_contact_messages.sql:17-21`): 1 row per distinct visitor IP hash submitting contact form. **Never cleaned by `purgeExpired()`** (`backend/src/db/limits.ts:18-27`).
  - `images` (`0001_init.sql:57-63`): grows by up to `1.5 MB` per unique uploaded image SHA-256 (`backend/src/db/images.ts:6,50-54`).
  - `audit_log` (`0001_init.sql:130-136`): 1 row per admin action (`login`, `logout`, `catalogue.save`, `order.delete`, `contact.archive`, etc.).
  - `idempotency`, `sessions`, `login_attempts`, `order_limits`: grow with traffic/sessions.
- **Cleanup that exists:** Daily cron (`30 21 * * *`, `backend/wrangler.jsonc:42-46`) invokes `scheduled()` (`backend/src/index.ts:43-45`) running:
  - `purgeExpired(env.DB)` (`backend/src/db/limits.ts:18-27`): deletes `sessions` where `expires_at < now`, `login_attempts` older than 24h & unlocked, `order_limits` older than 24h, `audit_log` older than 180 days, `idempotency` older than 48h.
  - `purgeUnusedImages(env.DB)` (`backend/src/db/images.ts:69-76`): deletes unreferenced `images` older than 1 day.
- **Archival:** **NOT PRESENT** (only manual full JSON download via `GET /api/admin/backup`, `backend/src/routes/admin/index.ts:200-204`).

---

## 4. API Endpoints

All `/api/*` routes run `securityHeaders` (`backend/src/index.ts:21`), `cors` (`backend/src/index.ts:22`), and `GLOBAL_LIMITER` (`backend/src/index.ts:23`, no DB access).

| Method | Path | Auth | DB Reads (approx rows/call) | DB Writes (approx rows/call) | Caching / Headers | Source |
|---|---|---|---|---|---|---|
| `GET` | `/` | Public | 0 | 0 | `Cache-Control: no-store` (via `securityHeaders`) | `backend/src/index.ts:25` |
| `GET` | `/api/health` | Public | 0 | 0 | `no-store` | `backend/src/routes/public.ts:15` |
| `GET` | `/api/public` | Public | On cache miss: `P_act + C + B + S + 3` (`readCatalogue(db, true)`) | 0 | Edge-cached if `seeded`: `public, max-age=0, s-maxage=30` | `backend/src/routes/public.ts:20-30` |
| `POST` | `/api/bootstrap` | Public (once) | 1 (`meta`) + 1 (`order_limits`) | 1 (`order_limits`) + `I_new` (`images`) + `2*(P+C+B+S) + 3` (`writeCatalogue`) | `no-store`; purges `/api/public` edge cache | `backend/src/routes/public.ts:38-52` |
| `POST` | `/api/orders` | Public | `P_lines` (`products`) + `0–1` (`idempotency`) + `0–2` (`order_limits`) | `2` (`order_limits`) + `1` (`counters`) + `1` (`orders`) + `L` (`order_items`) + `0–1` (`idempotency`) | `no-store`; optional `Idempotent-Replayed: true` | `backend/src/routes/public.ts:62-93` |
| `GET` | `/uploads/:file` | Public | On cache miss: `1` (`images` BLOB) | 0 | `public, max-age=31536000, immutable`; `CSP: default-src 'none'; sandbox`; `UPLOADS_LIMITER` | `backend/src/routes/public.ts:97-112` |
| `POST` | `/api/contact` | Public | `2` (`contact_limits`) | `2` (`contact_limits`) + `1` (`contact_messages`) | `no-store` | `backend/src/routes/contacts.ts:25-52` |
| `POST` | `/api/admin/login` | Public (`LOGIN_LIMITER`, origin check) | `1–3` (`login_attempts`) + `1` (`admins` count/lookup) | Success: `1` (`login_attempts` delete) + `1` (`sessions`) + `1` (`audit_log`) [+ `1` if rehash/first admin]. Fail: `3` (`login_attempts`) [+ `1` `audit_log` on lock] | `no-store` | `backend/src/routes/admin/index.ts:39-86` |
| `GET` | `/api/admin/me` | `requireAdmin` | `1` (`sessions JOIN admins`) | 0 | `no-store` | `backend/src/routes/admin/index.ts:94` |
| `POST` | `/api/admin/logout` | `requireAdmin` | `1` (`sessions JOIN admins`) | `1` (`sessions`) + `1` (`audit_log`) | `no-store` | `backend/src/routes/admin/index.ts:96-101` |
| `PUT` | `/api/admin/profile` | `requireAdmin` | `1` (`sessions JOIN admins`) | `0–1` (`images`) + `1` (`admins`) + `1` (`audit_log`) | `no-store` | `backend/src/routes/admin/index.ts:103-113` |
| `POST` | `/api/admin/credentials` | `requireAdmin` (allowed while `must_change=1`) | `1` (`sessions JOIN admins`) + `1` (`login_attempts`) | `1` (`admins`) + `1` (`login_attempts`) + `0–S_other` (`sessions`) + `1` (`audit_log`) | `no-store` | `backend/src/routes/admin/index.ts:115-149` |
| `GET` | `/api/admin/audit` | `requireAdmin` | `1` (`sessions JOIN admins`) + up to `200` (`audit_log`) | 0 | `no-store` | `backend/src/routes/admin/index.ts:151` |
| `GET` | `/api/admin/state` | `requireAdmin` | `1` (`sessions JOIN admins`) + `P + C + B + S + 3` | 0 | `no-store` | `backend/src/routes/admin/index.ts:154` |
| `PUT` | `/api/admin/state` | `requireAdmin` | `1` (`sessions JOIN admins`) + `1` (`meta` version read) | `I_new` (`images`) + **`2*(P + C + B + S) + 3`** (full table delete + re-insert!) + `1` (`audit_log`) | `no-store`; purges `/api/public` edge cache | `backend/src/routes/admin/index.ts:156-172` |
| `GET` | `/api/admin/orders` | `requireAdmin` | `1` (`sessions JOIN admins`) + up to `2000` (`orders`) + all matching `order_items` | 0 | `no-store` | `backend/src/routes/admin/index.ts:175` |
| `POST` | `/api/admin/orders/sample` | `requireAdmin` | `1` + `1` (`counters`) + `listOrders` (up to `2000` orders + items) | `N_sample` (`orders` + `order_items`) + `1` (`counters`) + `1` (`audit_log`) | `no-store` | `backend/src/routes/admin/index.ts:177-182` |
| `DELETE` | `/api/admin/orders/sample` | `requireAdmin` | `1` + `listOrders` (up to `2000` orders + items) | `N_sample` (`orders` + `order_items`) + `1` (`audit_log`) | `no-store` | `backend/src/routes/admin/index.ts:184-188` |
| `DELETE` | `/api/admin/orders/:id` | `requireAdmin` | `1` (`sessions JOIN admins`) | `1` (`orders`) + `L` (`order_items`) + `0–1` (`idempotency`) + `1` (`audit_log`) | `no-store` | `backend/src/routes/admin/index.ts:191-197` |
| `GET` | `/api/admin/backup` | `requireAdmin` | `1` + full catalogue (`P+C+B+S+3`) + up to `100,000` `orders` + items | `1` (`audit_log`) | `no-store` | `backend/src/routes/admin/index.ts:200-204` |
| `POST` | `/api/admin/restore` | `requireAdmin` | `1` + `1` (`counters`) + `1` (`meta`) | `I_new` + full catalogue rewrite (`2*(P+C+B+S)+3`) + wipe all `orders`/`order_items`/`idempotency` + insert all restored orders/items + `1` (`audit_log`) | `no-store`; purges `/api/public` edge cache | `backend/src/routes/admin/index.ts:206-225` |
| `GET` | `/api/admin/contacts` | `requireAdmin` | `1` + up to `200` (`contact_messages`) + `1` (`COUNT(*)`) | 0 | `no-store` | `backend/src/routes/contacts.ts:62-67` |
| `GET` | `/api/admin/contacts/unread` | `requireAdmin` | `1` + unread scan (`COUNT(*)`) | 0 | `no-store` | `backend/src/routes/contacts.ts:69-72` |
| `POST` | `/api/admin/contacts/read` | `requireAdmin` | `1` | `ids.length` (`contact_messages`) | `no-store` | `backend/src/routes/contacts.ts:74-82` |
| `PATCH` | `/api/admin/contacts/:id/archive` | `requireAdmin` | `1` | `1` (`contact_messages`) + `1` (`audit_log`) | `no-store` | `backend/src/routes/contacts.ts:84-97` |
| `DELETE` | `/api/admin/contacts/:id` | `requireAdmin` | `1` | `1` (`contact_messages`) + `1` (`audit_log`) | `no-store` | `backend/src/routes/contacts.ts:99-105` |

*(Note: `backend/src/routes/contacts.ts:59` applies `requireAdmin` again even though `/api/admin/*` already applies it at `backend/src/routes/admin/index.ts:88`? Actually `adminContactRoutes` is mounted separately on `/api/admin` at `backend/src/index.ts:29`, so `requireAdmin` runs once per contact admin request.)*

### Edge caching of `/api/public`
Yes, `/api/public` is cached in Cloudflare's `caches.default` for 30 seconds (`s-maxage=30`) once `catalogue.seeded` is true (`backend/src/routes/public.ts:18-30`):
```ts
export const publicCacheKey = (url: string) => new Request(new URL('/api/public', url).toString(), { method: 'GET' })

publicRoutes.get('/public', async (c) => {
  const key = publicCacheKey(c.req.url)
  const cached = await caches.default.match(key)
  if (cached) return cached
  const catalogue = await readCatalogue(c.env.DB, true)
  const res = c.json(catalogue)
  if (!catalogue.seeded) return res // a brand-new, still empty shop must never be cached (it is about to be seeded)
  res.headers.set('Cache-Control', 'public, max-age=0, s-maxage=30')
  c.executionCtx.waitUntil(caches.default.put(key, res.clone()))
  return res
})
```
Cache invalidation via `caches.default.delete(publicCacheKey(c.req.url))` happens in `/bootstrap` (`public.ts:50`), `PUT /api/admin/state` (`admin/index.ts:168`), and `POST /api/admin/restore` (`admin/index.ts:222`).

### [CODE] Global error handler & CORS (`backend/src/index.ts:19-39`, `backend/src/middleware/cors.ts:26-40`)
```ts
const app = new Hono<AppEnv>()

app.use('*', securityHeaders)
app.use('*', cors) // answers the browser's pre-flight questions and adds the allow-origin headers; runs before the limiter so even a 429 can be read by the site
app.use('/api/*', rateLimit((e) => e.GLOBAL_LIMITER))

app.get('/', (c) => c.json({ ok: true, name: c.env.SITE_NAME, message: 'This is the shop API. The website is hosted separately.' }))
app.route('/api', publicRoutes)
app.route('/api', publicContactRoutes)        // POST /api/contact — public, rate-limited
app.route('/api/admin', adminRoutes)
app.route('/api/admin', adminContactRoutes)   // GET /api/admin/contacts etc — behind requireAdmin
app.route('/uploads', uploadsRoutes)

app.onError((err, c) => {
  if (err instanceof HttpError) return c.json({ error: err.message }, err.status as 400)
  console.error(err)
  return c.json({ error: 'Server error' }, 500)
})

app.notFound((c) => c.json({ error: 'Not found' }, 404))
```
```ts
export const cors: MiddlewareHandler<AppEnv> = async (c, next) => {
  const origin = c.req.header('Origin')
  const allowed = isAllowedOrigin(c.env, origin)

  if (c.req.method === 'OPTIONS') {
    // A browser "pre-flight" question: may this page make this request? Only for our own site.
    return origin && allowed ? new Response(null, { status: 204, headers: corsHeaders(origin) }) : new Response(null, { status: 403 })
  }

  await next()
  // Answers can come from the edge cache with read-only headers, so work on a copy.
  c.res = new Response(c.res.body, c.res)
  c.res.headers.append('Vary', 'Origin')
  if (origin && allowed) for (const [k, v] of Object.entries(corsHeaders(origin))) if (k !== 'Vary') c.res.headers.set(k, v)
}
```
- **Error mapping:** `HttpError` returns `{ error: err.message }` with `err.status`. **Any D1 error, D1 quota error, or unexpected exception** falls into `app.onError` (`backend/src/index.ts:34-35`) and returns **HTTP `500` with `{"error":"Server error"}`**. Because Hono traps route errors inside `await next()` and sets `c.res` via `app.onError`, `cors` (`cors.ts:35-39`) still attaches `Access-Control-Allow-Origin` for allowed origins on Worker-caught 500s. However, if **Cloudflare's Worker platform itself** aborts/throttles the request (e.g., Worker daily request cap or CPU limit exceeded before/outside Hono `onError`), Cloudflare returns its own error page **without CORS headers**.

---

## 5. Customer Order Flow (Most Important)

### Step-by-step flow
1. Customer adds items in `ShopSection` (`frontend/src/hooks/useShopCart.ts:85-92`), persisted in `localStorage` key `'shop-cart'` (`2h` TTL, `useShopCart.ts:3-4,55-56`).
2. Customer opens `BasketPage` (`My order`) and clicks Checkout, opening `OrderModal` (`frontend/src/App.tsx:69-80`).
3. Inside `OrderModal` (`frontend/src/components/Order/OrderModal.tsx:53`), a 128-bit hex `orderKey` is created once per modal mount (`newOrderKey()`). Customer optionally fills `fullName`, `phone`, `email` (`OrderModal.tsx:58-62,259-295`).
4. Customer clicks **"Send on WhatsApp"** (`OrderModal.tsx:299`).
5. `submit()` validates optional `phone`/`email`, opens a blank tab synchronously (`window.open('', '_blank')` at `OrderModal.tsx:101`) to avoid popup blockers, and calls `placeOrder(...)` (`StoreContext.tsx:279-286`) → `POST /api/orders` with `Idempotency-Key` header.
6. **Backend `POST /api/orders`:** validates lines & optional customer, checks idempotency key, checks per-IP (`15/hr`) and site-wide (`300/hr`) limits in `order_limits`, looks up active product prices in D1, atomically increments `counters`, inserts `orders`, `order_items`, and `idempotency` in one `db.batch()`, and returns `201 { id, total, createdAt }`.
7. **Frontend post-response (`OrderModal.tsx:115-139`):**
   - Builds WhatsApp text via `buildBasketMessage(...)` (`frontend/src/lib/order.ts:114-132`).
   - Calls `saveRecentOrder(...)` (`frontend/src/hooks/useRecentOrders.ts:50-59`) with `id ?? 'WA-' + Date.now().toString(36).toUpperCase()` (`2h` TTL in `localStorage` `'recent-orders'`).
   - Immediately calls `onOrderPlaced?.()` (`OrderModal.tsx:134`) → `clearCart()` (`App.tsx:73`, `useShopCart.ts:94-101`), wiping `'shop-cart'` from state and `localStorage`.
   - Sets `placed` state (`OrderModal.tsx:135`) and navigates the opened tab (or current window) to `wa.me/<number>?text=...`.
   - Shows the confirmation screen (`OrderModal.tsx:157-217`), with "View receipt" / `ReceiptDialog` **only rendered if `placed.id` is truthy** (`OrderModal.tsx:160,201`).

### [CODE] `OrderModal.tsx` `submit` and confirmation rendering (`frontend/src/components/Order/OrderModal.tsx:16-19,48-55,76-217`)
```tsx
function newOrderKey(): string {
  const b = crypto.getRandomValues(new Uint8Array(16))
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
}
```
```tsx
  const submit = async () => {
    const trimmedName = fullName.trim()
    const trimmedPhone = phone.trim()
    const trimmedEmail = email.trim()
    const errs: { phone?: string; email?: string } = {}
    if (trimmedPhone && trimmedPhone.replace(/\D/g, '').length < 7) errs.phone = t('invalidPhone')
    if (trimmedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) errs.email = t('invalidEmail')
    if (errs.phone || errs.email) {
      setFieldErrors(errs)
      setShowDetails(true)
      return
    }
    setFieldErrors({})
    const customer: OrderCustomerInfo | undefined =
      trimmedName || trimmedPhone || trimmedEmail
        ? {
            ...(trimmedName ? { name: trimmedName } : {}),
            ...(trimmedPhone ? { phone: trimmedPhone } : {}),
            ...(trimmedEmail ? { email: trimmedEmail } : {}),
          }
        : undefined

    setBusy(true)
    setError('')
    // Open the chat tab right now, inside the tap, so the browser doesn't block it; it gets its address once the order is saved.
    const tab = window.open('', '_blank')
    let id: string | undefined
    let saved = true
    try {
      id = (await placeOrder({ key: orderKey.current, items: items.map((i) => ({ id: i.id, qty: i.qty })), customer })).id
    } catch (err) {
      if (err instanceof ApiError && err.status >= 400 && err.status < 500) {
        tab?.close()
        setError(err.message)
        setBusy(false)
        return
      }
      saved = false // server unreachable: still send the WhatsApp message so the order isn't lost
    }
    const snapshotItems = items.map((i) => ({ ...i }))
    const text = buildBasketMessage(snapshotItems, settings.business, settings.whatsapp, id, undefined, customer)
    const waUrl = whatsappUrl(settings, text)
    saveRecentOrder({
      id: id ?? `WA-${Date.now().toString(36).toUpperCase()}`,
      createdAt: new Date().toISOString(),
      items: snapshotItems.map((i) => ({
        id: i.id,
        name: i.name,
        company: i.company ?? '',
        categoryId: '',
        size: i.size ?? '',
        price: i.price,
        qty: i.qty,
      })),
      total,
      ...(customer ? { customer } : {}),
    })
    // Clear the active basket right away so localStorage & the cart badge only retain recent orders after completion.
    onOrderPlaced?.()
    setPlaced({ id, total, items: snapshotItems, customer, text, waUrl, webUrl: whatsappWebUrl(settings, text), saved })
    setBusy(false)
    if (tab && !tab.closed) tab.location.href = waUrl
    else window.location.href = waUrl
  }
```
And in confirmation JSX (`OrderModal.tsx:157-211`):
```tsx
  if (placed) {
    return (
      <>
        {receiptOpen && placed.id && (
          <ReceiptDialog
            order={{
              id: placed.id,
              createdAt: new Date().toISOString(),
              items: placed.items.map(i => ({ id: i.id, name: i.name, company: i.company ?? '', categoryId: '', size: i.size ?? '', price: i.price, qty: i.qty })),
              total: placed.total,
              ...(placed.customer ? { customer: placed.customer } : {}),
            }}
            onClose={() => setReceiptOpen(false)}
          />
        )}
...
            {placed.id && (
              <button
                type="button"
                onClick={() => setReceiptOpen(true)}
                className="flex h-10 cursor-pointer items-center justify-center gap-2 rounded-full border-0 bg-brand/10 text-[13px] font-semibold text-brand transition-colors hover:bg-brand hover:text-white dark:bg-brand/20"
              >
                {t('viewReceipt')} <span aria-hidden className="h-4 w-px bg-current opacity-30" /> <ReceiptText size={14} aria-hidden />
              </button>
            )}
```
(`StoreContext.tsx:279-286` `placeOrder`):
```ts
  const placeOrder = useCallback(async (o: NewOrder): Promise<PlacedOrder> => {
    // Only what was ordered is sent: product ids and quantities (plus optional customer details if provided). Prices come from the server's catalogue.
    const r = await api<{ id: string; total: number }>('/orders', {
      body: { items: o.items.map((i) => ({ id: i.id, qty: i.qty })), ...(o.customer ? { customer: o.customer } : {}) },
      headers: o.key ? { 'Idempotency-Key': o.key } : undefined,
    })
    return { id: r.id, total: r.total }
  }, [])
```

### [CODE] Backend `POST /api/orders` handler (`backend/src/routes/public.ts:55-93`, `backend/src/db/orders.ts:18-72`)
```ts
const ORDERS_PER_VISITOR_PER_HOUR = 15
const ORDERS_SITE_WIDE_PER_HOUR = 300

publicRoutes.post('/orders', maxBody(32 * KB), async (c) => {
  requireJson(c)
  const body = (await c.req.json().catch(() => null)) as { items?: unknown; customer?: unknown } | null
  const lines = cleanOrderLines(body?.items)
  const customer = cleanOrderCustomer(body?.customer)

  // Optional "Idempotency-Key": the browser makes one per order and re-sends the same one on a retry, so a double tap or a
  // flaky connection can never create two orders. The same key with a different basket is refused.
  let idem: Idempotency | undefined
  const rawKey = c.req.header('Idempotency-Key')
  if (rawKey !== undefined) {
    if (!/^[A-Za-z0-9_-]{8,64}$/.test(rawKey)) throw new HttpError(400, 'Invalid Idempotency-Key (8–64 letters, numbers, - or _).')
    const fingerprint = await sha256Hex([...lines].sort((a, b) => a.id.localeCompare(b.id)).map((l) => `${l.id}:${l.qty}`).join('|'))
    idem = { key: rawKey, fingerprint }
    const prior = await findIdempotent(c.env.DB, rawKey)
    if (prior) {
      if (prior.fingerprint !== fingerprint) throw new HttpError(422, 'That order key was already used for a different order.')
      c.header('Idempotent-Replayed', 'true')
      return c.json({ id: prior.id, total: prior.total, createdAt: prior.createdAt }, 200)
    }
  }

  if ((await hit(c.env.DB, await visitorKey('order', clientIp(c)), 3600_000)) > ORDERS_PER_VISITOR_PER_HOUR) throw new HttpError(429, 'Too many orders from this device. Please try again later.')
  if ((await hit(c.env.DB, 'order:all', 3600_000)) > ORDERS_SITE_WIDE_PER_HOUR) throw new HttpError(429, 'We are receiving a lot of orders right now. Please try again in a little while, or message us on WhatsApp.')
  const placed = await placeOrder(c.env.DB, lines, idem, customer)
  if (placed.replayed) {
    if (idem && placed.replayed.fingerprint !== idem.fingerprint) throw new HttpError(422, 'That order key was already used for a different order.')
    c.header('Idempotent-Replayed', 'true')
    return c.json({ id: placed.id, total: placed.total, createdAt: placed.createdAt }, 200)
  }
  return c.json({ id: placed.id, total: placed.total, createdAt: placed.createdAt }, 201)
})
```
```ts
const ORDER_ID = "'RT-' || (SELECT value FROM counters WHERE name = 'order')"

export async function placeOrder(
  db: D1Database,
  lines: { id: string; qty: number }[],
  idem?: Idempotency,
  customer?: OrderCustomerDTO,
): Promise<PlacedOrder & { replayed?: { fingerprint: string } }> {
  const ids = lines.map((l) => l.id)
  const found = await db
    .prepare('SELECT id, name, company, category_id, size, price FROM products WHERE active = 1 AND id IN (SELECT value FROM json_each(?1))')
    .bind(JSON.stringify(ids))
    .all<{ id: string; name: string; company: string; category_id: string; size: string; price: number }>()
  const byId = new Map(found.results.map((p) => [p.id, p]))
  const items = lines.map((l) => {
    const p = byId.get(l.id)
    if (!p) throw new HttpError(409, 'A product in your order is no longer available. Please refresh and try again.')
    return { orderId: '', productId: p.id, name: p.name, company: p.company, categoryId: p.category_id, size: p.size, price: p.price, qty: l.qty }
  })
  const total = items.reduce((s, i) => s + i.price * i.qty, 0)

  const statements = [
    db.prepare("UPDATE counters SET value = value + 1 WHERE name = 'order'"),
    db
      .prepare(`INSERT INTO orders (id, total, customer_name, customer_phone, customer_email) VALUES (${ORDER_ID}, ?1, ?2, ?3, ?4)`)
      .bind(total, customer?.name ?? '', customer?.phone ?? '', customer?.email ?? ''),
    db
      .prepare(
        `INSERT INTO order_items (order_id, product_id, name, company, category_id, size, price, qty)
         SELECT ${ORDER_ID}, json_extract(value,'$.productId'), json_extract(value,'$.name'), json_extract(value,'$.company'), json_extract(value,'$.categoryId'),
                json_extract(value,'$.size'), json_extract(value,'$.price'), json_extract(value,'$.qty')
         FROM json_each(?1)`,
      )
      .bind(JSON.stringify(items)),
  ]
  if (idem) statements.push(db.prepare(`INSERT INTO idempotency (key, order_id, fingerprint, created_at) VALUES (?1, ${ORDER_ID}, ?2, ?3)`).bind(idem.key, idem.fingerprint, Date.now()))
  statements.push(db.prepare(`SELECT id, created_at FROM orders WHERE id = ${ORDER_ID}`))

  let res: D1Result[]
  try {
    res = await db.batch(statements)
  } catch (e) {
    const prior = idem ? await findIdempotent(db, idem.key) : null
    if (prior) return { id: prior.id, total: prior.total, createdAt: prior.createdAt, replayed: { fingerprint: prior.fingerprint } }
    throw e
  }
  const row = res[res.length - 1].results[0] as { id: string; created_at: string }
  return { id: row.id, total, createdAt: row.created_at }
}
```

### Order flow behavior matrix & details
- **Order ID generation:** Server-side via `counters` row `'order'` initialized at `1000` (`0001_init.sql:91`), incremented inside the `db.batch()` (`orders.ts:44-46`), producing `'RT-1001'`, etc. Client only creates a synthetic `'WA-<base36>'` ID for `saveRecentOrder` when `id` is `undefined` (`OrderModal.tsx:119`).
- **Idempotency key:** Client creates 32-char hex string (`OrderModal.tsx:16-19,53`) per `OrderModal` mount. Server computes `SHA-256` fingerprint of sorted `id:qty` pairs (`public.ts:74`, note: `customer` is **not** part of the fingerprint), checks `idempotency` before rate-limiting (`public.ts:76-82`), and inserts into `idempotency` inside the same `db.batch()` (`orders.ts:59`). Reusing the key with a different basket returns `422`.
- **Outcome cases:**
  - **DB success (`201`):** `id` is `'RT-xxxx'`, `saved = true`, `saveRecentOrder` writes `'recent-orders'`, `clearCart()` clears `'shop-cart'`, WhatsApp opens with `id` in message, confirmation shows `id` and **"View receipt"** button.
  - **DB `500` (e.g. D1 quota exceeded or DB error):** `api()` throws `ApiError(500, 'Server error')`. `OrderModal.tsx:107` only aborts for `400 <= status < 500`, so `500` falls through to `saved = false`, `id = undefined` (`OrderModal.tsx:113`). WhatsApp opens *without* an order ID; `clearCart()` **still runs** (`OrderModal.tsx:134`); `saveRecentOrder` saves a `WA-...` entry to `'recent-orders'`; confirmation screen shows warning icon & `orderReadyWa`, **hides the order number**, and **hides the "View receipt" button** because `placed.id` is `undefined` (`OrderModal.tsx:160,201`)!
  - **Network error (`ApiError(0, ...)`):** Same as DB `500` (`status === 0` is not `400..499`, so `saved = false`, `id = undefined`, basket cleared, WhatsApp opens, receipt button hidden).
  - **Worker request limit hit (or Cloudflare platform 429/503/HTML):**
    - If `GLOBAL_LIMITER` returns `429`: `OrderModal.tsx:107` hits `400 <= 429 < 500`, closes the WhatsApp tab (`tab?.close()`), shows error banner, does **not** clear basket or open WhatsApp.
    - If Cloudflare's edge returns a `502/503/504` or an HTML error without CORS headers (making browser `fetch()` fail with a network `TypeError` → `ApiError(0)`): treated identically to DB `500`/network error (`saved = false`, basket cleared, WhatsApp opens without ID, receipt button hidden).
  - **User never taps WhatsApp send:** If DB succeeded, the order is **already saved in D1** (`RT-xxxx`), `'shop-cart'` is already cleared, and `'recent-orders'` has it for 2h.
- **Receipt data source:**
  - Confirmation modal (`OrderModal.tsx:160-170`): passes in-memory `placed` object (not fetched from DB); `createdAt` is `new Date().toISOString()` on each render (`OrderModal.tsx:164`).
  - Re-opening receipt later (`BasketPage.tsx:28,47-81`): reads `localStorage` `'recent-orders'` (`2h` TTL, max `10` entries, `useRecentOrders.ts:6-7`).
  - Admin receipt (`OrdersPage.tsx:204-206`): reads `StoreContext.orders` (`GET /api/admin/orders`).
  - PDF export (`ReceiptDialog.tsx:56-75`, `frontend/src/lib/receiptPdf.ts`): renders an A4 JPEG-backed PDF purely client-side via `<canvas>`.
- **Stock & price validation:** Prices and `active = 1` are **re-validated from D1** (`orders.ts:31-41`); client prices/totals are ignored. **Stock/inventory count is NOT PRESENT** in the schema or code.

### [CODE] `backend/src/db/limits.ts` (`backend/src/db/limits.ts:1-28`)
```ts
/** Counts hits per key inside a time window (used to slow down abuse of the public order endpoint). Returns the hit count including this one. */
export async function hit(db: D1Database, key: string, windowMs: number): Promise<number> {
  const now = Date.now()
  const r = await db
    .prepare(
      `INSERT INTO order_limits (key, hits, window_start) VALUES (?1, 1, ?2)
       ON CONFLICT(key) DO UPDATE SET
         hits = CASE WHEN ?2 - window_start > ?3 THEN 1 ELSE hits + 1 END,
         window_start = CASE WHEN ?2 - window_start > ?3 THEN ?2 ELSE window_start END
       RETURNING hits`,
    )
    .bind(key, now, windowMs)
    .first<{ hits: number }>()
  return r?.hits ?? 1
}

/** Daily housekeeping (run by the cron trigger). */
export async function purgeExpired(db: D1Database): Promise<void> {
  const now = Date.now()
  const dayAgo = now - 24 * 3600 * 1000
  await db.batch([
    db.prepare('DELETE FROM sessions WHERE expires_at < ?1').bind(now),
    db.prepare('DELETE FROM login_attempts WHERE window_start < ?1 AND locked_until < ?2').bind(dayAgo, now),
    db.prepare('DELETE FROM order_limits WHERE window_start < ?1').bind(dayAgo),
    db.prepare("DELETE FROM audit_log WHERE at < datetime('now', '-180 days')"),
    db.prepare('DELETE FROM idempotency WHERE created_at < ?1').bind(now - 48 * 3600 * 1000),
  ])
}
```
Note: `hit()` performs **1 D1 write (upsert)** per key (`order:<iphash>` and `'order:all'` = **2 D1 writes per order**). `hitContact()` in `backend/src/db/contacts.ts:107-134` uses `SELECT` + `INSERT`/`UPDATE` against `contact_limits` (**2 queries, 1 write per key** = **2 writes per contact message**).

---

## 6. Admin Flow

### [CODE] Login & session creation (`backend/src/routes/admin/index.ts:39-86`, `backend/src/db/sessions.ts:4-29`)
```ts
adminRoutes.post('/login', rateLimit((e) => e.LOGIN_LIMITER), maxBody(8 * KB), async (c) => {
  if (!(c.req.header('Content-Type') ?? '').includes('application/json')) throw new HttpError(415, 'JSON required')
  assertOriginAllowed(c)

  const b = await bodyOf(c)
  const username = typeof b.user === 'string' ? b.user.trim().slice(0, 100) : ''
  const password = typeof b.pass === 'string' ? b.pass.slice(0, 200) : ''
  const db = c.env.DB
  const ip = clientIp(c)
  const who = username.toLowerCase()
  const keys = { visitorAccount: `ui:${who}|${ip}`, visitor: `ip:${ip}`, account: `user:${who}` }
  await assertNotLocked(db, Object.values(keys))
  const pepper = pepperOf(c.env)
  const iterations = iterationsFrom(c.env.PBKDF2_ITERATIONS)

  let admin: AdminRow | null = null
  if ((await countAdmins(db)) === 0) {
    if (!c.env.ADMIN_USER || !c.env.ADMIN_PASSWORD) throw new HttpError(503, 'The admin account has not been set up yet. Set the ADMIN_USER and ADMIN_PASSWORD secrets.')
    if (!isLocalHost(c.req.url)) {
      const weak = usernameProblem(c.env.ADMIN_USER) ?? passwordProblem(c.env.ADMIN_PASSWORD, c.env.ADMIN_USER) ?? (c.env.ADMIN_PASSWORD.length < 10 ? 'too short' : null)
      if (weak) throw new HttpError(503, 'The ADMIN_PASSWORD secret is too weak for a public site. Set a longer, harder one (10+ characters) and try again.')
    }
    if (username.toLowerCase() === c.env.ADMIN_USER.toLowerCase() && password === c.env.ADMIN_PASSWORD) {
      try {
        admin = await createAdmin(db, c.env.ADMIN_USER, await hashPassword(password, pepper, iterations), true)
      } catch {
        admin = await findAdminByUsername(db, username)
      }
    }
  } else {
    admin = await findAdminByUsername(db, username)
    const ok = await verifyPassword(password, admin?.password_hash ?? dummyHash(iterations), pepper)
    if (admin && ok && needsRehash(admin.password_hash, iterations)) await setPasswordHash(db, admin.id, await hashPassword(password, pepper, iterations))
    if (!admin || !ok) admin = null
  }

  if (!admin) {
    const locked = await Promise.all([registerFailure(db, keys.visitorAccount, 5), registerFailure(db, keys.visitor, 20), registerFailure(db, keys.account, 30)])
    if (locked.some(Boolean)) await audit(db, who || '(blank)', 'login.locked')
    throw new HttpError(401, 'Incorrect username or password')
  }
  await clearAttempts(db, [keys.visitorAccount])
  const token = await createSession(db, admin.id)
  await audit(db, admin.username, 'login')
  return c.json({ ...meBody(admin), token, expiresInSeconds: SESSION_MS / 1000 })
})
```
```ts
export const SESSION_MS = 7 * 24 * 3600 * 1000

export async function createSession(db: D1Database, adminId: number): Promise<string> {
  const token = randomHex(32)
  const now = Date.now()
  await db.prepare('INSERT INTO sessions (id, admin_id, created_at, expires_at) VALUES (?1, ?2, ?3, ?4)').bind(await sha256Hex(token), adminId, now, now + SESSION_MS).run()
  return token
}

export async function findSessionAdmin(db: D1Database, token: string): Promise<AdminRow | null> {
  if (!/^[0-9a-f]{64}$/.test(token)) return null
  return db
    .prepare('SELECT a.* FROM sessions s JOIN admins a ON a.id = s.admin_id WHERE s.id = ?1 AND s.expires_at > ?2')
    .bind(await sha256Hex(token), Date.now())
    .first<AdminRow>()
}

export async function endSession(db: D1Database, token: string): Promise<void> {
  await db.prepare('DELETE FROM sessions WHERE id = ?1').bind(await sha256Hex(token)).run()
}

export async function endOtherSessions(db: D1Database, adminId: number, keepToken: string): Promise<void> {
  await db.prepare('DELETE FROM sessions WHERE admin_id = ?1 AND id != ?2').bind(adminId, await sha256Hex(keepToken)).run()
}
```

### [CODE] `requireAdmin` & `audit` (`backend/src/middleware/security.ts:25-54`, `backend/src/db/audit.ts:2-8`)
```ts
export const bearerToken = (c: Context<AppEnv>): string | null => /^Bearer ([0-9a-f]{64})$/.exec(c.req.header('Authorization') ?? '')?.[1] ?? null

const ALLOWED_BEFORE_PASSWORD_CHANGE = new Set(['/api/admin/credentials', '/api/admin/logout'])

export function assertOriginAllowed(c: Context<AppEnv>): void {
  const origin = c.req.header('Origin')
  if (origin && !isAllowedOrigin(c.env, origin)) throw new HttpError(403, 'This site is not allowed to use the API.')
}

export const requireAdmin: MiddlewareHandler<AppEnv> = async (c, next) => {
  const token = bearerToken(c)
  const admin = token ? await findSessionAdmin(c.env.DB, token) : null
  if (!admin) throw new HttpError(401, 'Please sign in')
  if (c.req.method !== 'GET' && c.req.method !== 'HEAD') {
    if (!(c.req.header('Content-Type') ?? '').includes('application/json')) throw new HttpError(415, 'JSON required')
    assertOriginAllowed(c)
    if (admin.must_change && !ALLOWED_BEFORE_PASSWORD_CHANGE.has(c.req.path)) throw new HttpError(403, 'Please choose a new password first (Admin → My account).')
  }
  c.set('admin', admin)
  await next()
}
```
```ts
export async function audit(db: D1Database, actor: string, action: string, detail = ''): Promise<void> {
  try {
    await db.prepare('INSERT INTO audit_log (actor, action, detail) VALUES (?1, ?2, ?3)').bind(actor.slice(0, 100), action.slice(0, 60), detail.slice(0, 300)).run()
  } catch (e) {
    console.error('audit log failed', e) // an audit problem must never break the action itself
  }
}
```
- **Session expiry/revocation:** Sessions expire after 7 days (`SESSION_MS`, `sessions.ts:4`) and are purged daily (`limits.ts:22`). `POST /api/admin/logout` deletes the current session (`endSession`); `POST /api/admin/credentials` deletes all *other* sessions when password changes (`endOtherSessions`, `admin/index.ts:146`); client stores token in `sessionStorage` (`frontend/src/lib/api.ts:22-37`), cleared on tab close, logout, or any `401` on non-login routes (`api.ts:61`).

### [CODE] `StoreContext.tsx`: initial load, autosave, and polling (`frontend/src/store/StoreContext.tsx:117,134-228`)
```tsx
const POLL_MS = 10000
...
  // ---- load: public catalogue for visitors, full state for the signed-in admin
  useEffect(() => {
    if (authed === null) return
    let alive = true
    dirty.current = false
    known.current = null
    ;(async () => {
      try {
        let pub = await api<Catalogue & { seeded: boolean }>('/public')
        if (!pub.seeded) {
          // First run: initialise the server with an empty catalogue so the admin fills it in.
          await api('/bootstrap', { body: toServer(emptyCatalogue()) }).catch(() => {})
          pub = await api<Catalogue & { seeded: boolean }>('/public')
        }
        if (!alive) return
        let data: Catalogue = pub
        if (authed) {
          data = await api<Catalogue>('/admin/state')
          version.current = data.version
          const list = await api<Order[]>('/admin/orders')
          if (!alive) return
          known.current = new Set(list.map((o) => o.id))
          setOrders(list)
        } else {
          setOrders([])
        }
        setCat(fromServer(data))
        setOffline(false)
      } catch {
        if (!alive) return
        setCat(emptyCatalogue())
        setOffline(true)
      } finally {
        if (alive) setReady(true)
      }
    })()
    return () => {
      alive = false
    }
  }, [authed])

  // ---- admin: save catalogue changes (debounced)
  useEffect(() => {
    if (!authed || !dirty.current) return
    const t = setTimeout(async () => {
      dirty.current = false
      setSaving(true)
      try {
        const out = await api<Pick<Catalogue, 'products' | 'brands' | 'slides' | 'version'>>('/admin/state', { method: 'PUT', body: { ...toServer(cat), version: version.current } })
        if (out.version) version.current = out.version
        setCat((c) => ({ ...c, products: out.products.map((p) => ({ ...p, image: imageFromStored(p.image) })), brands: out.brands.map((b) => ({ ...b, logo: imageFromStored(b.logo) })), slides: out.slides.map((x) => ({ ...x, image: imageFromStored(x.image) })) }))
        setSaveError('')
        toast.success('Changes saved to server')
      } catch (e) {
        const msg = (e as Error).message || 'Could not save changes'
        setSaveError(msg)
        toast.error(`Save failed: ${msg}`)
      } finally {
        setSaving(false)
      }
    }, 600)
    return () => clearTimeout(t)
  }, [cat, authed, toast])

  const mutate = useCallback((fn: (c: Omit<StoreState, 'orders'>) => Omit<StoreState, 'orders'>) => {
    dirty.current = true
    setCat(fn)
  }, [])

  // ---- admin: poll for new orders
  const refreshOrders = useCallback(async () => {
    if (!authed) return
    try {
      const list = await api<Order[]>('/admin/orders')
      setOrders(list)
      if (known.current) {
        const fresh = list.filter((o) => !known.current!.has(o.id))
        if (fresh.length) setNewOrders((n) => ({ seq: n.seq + 1, orders: fresh }))
      }
      known.current = new Set(list.map((o) => o.id))
    } catch {
      /* keep showing the last data; the next poll will retry */
    }
  }, [authed])

  useEffect(() => {
    if (!authed) return
    const tick = () => document.visibilityState === 'visible' && void refreshOrders()
    const id = setInterval(tick, POLL_MS)
    document.addEventListener('visibilitychange', tick)
    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [authed, refreshOrders])
```
- **Polling:** Every `10,000 ms` (`10s`) to `GET /api/admin/orders`, **paused when tab is hidden** (`document.visibilityState === 'visible'` at line `221`), plus immediately fires on `visibilitychange` when returning to the tab. Separately, `AdminLayout.tsx:16-26` polls `GET /api/admin/contacts/unread` every `60,000 ms` (does *not* check `visibilityState`).
- **Autosave:** Triggered `600 ms` after any call to `mutate()` (`saveProduct`, `deleteProduct`, `saveCategory`, `deleteCategory`, `setSlides`, `saveBrand`, `deleteBrand`, `updateSettings`, `resetAll`, `StoreContext.tsx:231-276`).

### CRITICAL TRACE: Can autosave send an empty or stale catalogue and wipe D1?
**YES — there is a destructive data-loss bug when a load fails:**
1. Suppose `auth.tsx:76-78` succeeds (`GET /api/admin/me` returns 200, so `authed = true`), **or** the admin signs in (`authed = true`).
2. `StoreContext.tsx:134-168` runs. If `GET /api/public`, `GET /api/admin/state`, or `GET /api/admin/orders` fails (e.g., transient error, D1 read quota hit, or `/admin/orders` timing out), execution enters `catch` (`StoreContext.tsx:161-165`):
   - `setCat(emptyCatalogue())` sets `products: []`, `categories: []`, `brands: []`, `slides: []`.
   - `setOffline(true)` is set, `ready` becomes `true` (`line 166`).
   - **`version.current` remains `undefined`!** (Unless `/admin/state` succeeded and `/admin/orders` threw afterward, in which case `version.current` holds the version while `cat` is `emptyCatalogue()`!)
3. `AdminLayout.tsx:96-97` only checks `if (authed === null || (authed && !ready))` and `if (!authed)` — **it does NOT check `offline`**. So the admin UI renders normally with an empty catalogue.
4. If the admin adds 1 product/category or edits settings, `mutate()` sets `dirty.current = true` (`StoreContext.tsx:198-200`).
5. After `600 ms`, `StoreContext.tsx:181` sends `PUT /api/admin/state` with `{ ...toServer(cat), version: version.current }`:
   - Because `version.current` is `undefined`, the JSON body omits `version`.
   - On the backend (`admin/index.ts:159-167`), `sent` is `undefined`.
   - In `writeCatalogue(db, catalogue, undefined)` (`catalogue.ts:70-72`), `if (expectedVersion !== undefined)` is **skipped**!
   - `db.batch(...)` executes `DELETE FROM products`, `DELETE FROM categories`, `DELETE FROM brands`, `DELETE FROM slides`, **wiping the entire live catalogue in D1** and replacing it with the empty/single-item `cat`!
- Additionally, `StoreContext.tsx:178` sets `dirty.current = false` *before* the `PUT` finishes. If the `PUT` fails, `saveError` shows, and `cat` holds unpersisted local edits without retrying until another `mutate()` occurs.

### [CODE] `backend/src/db/catalogue.ts` `writeCatalogue()` (`backend/src/db/catalogue.ts:65-105`)
```ts
export async function writeCatalogue(db: D1Database, c: Catalogue, expectedVersion?: number): Promise<number> {
  const rows = c.products.map((p) => ({ ...p, isLogo: p.isLogo ? 1 : 0, active: p.active ? 1 : 0, mrp: p.mrp ?? null }))
  const stmts: D1PreparedStatement[] = []
  if (expectedVersion !== undefined) {
    stmts.push(db.prepare("INSERT INTO meta (key, value) SELECT 'version-guard', NULL WHERE CAST(COALESCE((SELECT value FROM meta WHERE key = 'catalogue_version'), '1') AS INTEGER) != ?1").bind(expectedVersion))
  }
  stmts.push(
    db.prepare('DELETE FROM products'),
    db.prepare('DELETE FROM categories'),
    db.prepare('DELETE FROM brands'),
    db.prepare('DELETE FROM slides'),
    db.prepare(
      `INSERT INTO products (id, name, company, category_id, description, size, price, mrp, image, is_logo, active, sort)
       SELECT json_extract(value,'$.id'), json_extract(value,'$.name'), json_extract(value,'$.company'), json_extract(value,'$.categoryId'),
              json_extract(value,'$.description'), json_extract(value,'$.size'), json_extract(value,'$.price'), json_extract(value,'$.mrp'),
              json_extract(value,'$.image'), json_extract(value,'$.isLogo'), json_extract(value,'$.active'), key
       FROM json_each(?1)`,
    ).bind(json(rows, 'products')),
    db.prepare("INSERT INTO categories (id, name, sort) SELECT json_extract(value,'$.id'), json_extract(value,'$.name'), key FROM json_each(?1)").bind(json(c.categories, 'categories')),
    db.prepare("INSERT INTO brands (id, name, logo, sort) SELECT json_extract(value,'$.id'), json_extract(value,'$.name'), json_extract(value,'$.logo'), key FROM json_each(?1)").bind(json(c.brands, 'brands')),
    db.prepare("INSERT INTO slides (id, title, image, scale, sort) SELECT json_extract(value,'$.id'), json_extract(value,'$.title'), json_extract(value,'$.image'), json_extract(value,'$.scale'), key FROM json_each(?1)").bind(json(c.slides, 'slides')),
    db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('seeded', '1')"),
    db.prepare("INSERT INTO meta (key, value) VALUES ('catalogue_version', '2') ON CONFLICT(key) DO UPDATE SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT)"),
  )
  if (c.settings) {
    stmts.push(
      db
        .prepare("INSERT INTO settings (key, value, updated_at) VALUES ('site', ?1, datetime('now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at")
        .bind(JSON.stringify(c.settings)),
    )
  }
  try {
    await db.batch(stmts)
  } catch (e) {
    if (expectedVersion !== undefined && /NOT NULL/i.test(String(e))) throw new HttpError(409, 'The shop was changed by someone else (or in another tab) since you opened it. Reload the page to get their changes, then make your edit again.')
    throw e
  }
  return Number((await db.prepare("SELECT value FROM meta WHERE key = 'catalogue_version'").first<{ value: string }>())?.value ?? 1)
}
```
Yes, `DELETE` + `INSERT` are inside **one atomic `db.batch(stmts)`** (`catalogue.ts:99`).

### [CODE] `backend/src/db/orders.ts` `listOrders()` (`backend/src/db/orders.ts:74-106`)
```ts
export async function listOrders(db: D1Database, limit = 2000): Promise<OrderDTO[]> {
  const [orders, items] = await db.batch([
    db.prepare('SELECT id, created_at, total, sample, customer_name, customer_phone, customer_email FROM orders ORDER BY created_at DESC, id DESC LIMIT ?1').bind(limit),
    db.prepare(
      `SELECT order_id, product_id, name, company, category_id, size, price, qty FROM order_items
       WHERE order_id IN (SELECT id FROM orders ORDER BY created_at DESC, id DESC LIMIT ?1)`,
    ).bind(limit),
  ])
  const lines = new Map<string, OrderItemDTO[]>()
  for (const r of items.results as { order_id: string; product_id: string; name: string; company: string; category_id: string; size: string; price: number; qty: number }[]) {
    const list = lines.get(r.order_id) ?? []
    list.push({ id: r.product_id, name: r.name, company: r.company, categoryId: r.category_id, size: r.size, price: r.price, qty: r.qty })
    lines.set(r.order_id, list)
  }
  return (orders.results as { id: string; created_at: string; total: number; sample: number; customer_name?: string; customer_phone?: string; customer_email?: string }[]).map((o) => {
    const customer: OrderCustomerDTO | undefined =
      o.customer_name || o.customer_phone || o.customer_email
        ? {
            ...(o.customer_name ? { name: o.customer_name } : {}),
            ...(o.customer_phone ? { phone: o.customer_phone } : {}),
            ...(o.customer_email ? { email: o.customer_email } : {}),
          }
        : undefined
    return {
      id: o.id,
      createdAt: o.created_at,
      items: lines.get(o.id) ?? [],
      total: o.total,
      ...(customer ? { customer } : {}),
      ...(o.sample ? { sample: true } : {}),
    }
  })
}
```
No N+1 queries; it runs 2 batched queries (`LIMIT 2000`). However, on every call it scans/returns up to **2,000 `orders` + all their `order_items`**.

### Is any admin data cached locally (`localStorage`)?
- **No** catalogue or order data is cached in `localStorage`.
- Only admin UI preferences (`rt-admin-prefs`, `frontend/src/admin/auth.tsx:9,29,86`) and product view mode (`ProductsPage.tsx:148,158`) are in `localStorage`. The session token is in `sessionStorage` (`frontend/src/lib/api.ts:22-37`).

---

## 7. D1 Usage Estimate

Assumptions for example calculation:
- Catalogue: `150` products (`120` active), `15` categories, `20` brands, `4` slides = `189` catalogue rows (`159` active).
- Stored orders: `500` orders averaging `3` items = `1,500` `order_items` (`2,000` rows read per `listOrders()`).

### Per-action estimates
| Action | Rows Read | Rows Written | Notes |
|---|---|---|---|
| **One admin login** | `~2–4` (`login_attempts`, `admins`, `sessions` on `/me`) | `3` (`login_attempts` delete, `sessions` insert, `audit_log` insert) | Fail = `3` writes (`login_attempts`) |
| **One catalogue edit/save** | `~2` (`sessions JOIN admins`, `meta` version) | **`381+`** (`2 × 189` full delete+reinsert + `meta` + `settings` + `audit_log` + new image BLOBs) | Scales linearly with `2 × catalogue_size`! |
| **One orders poll** | **`~2,001`** (`1` session + `500` orders + `1,500` items; up to `~8,000+` at `2,000` orders) | `0` | Runs every `10s` while admin tab is visible! |
| **One customer page load** | `0` on edge cache hit; `~162` on 30s cache miss (`readCatalogue`) + `1` per uncached `/uploads/<id>` | `0` | Edge cache (`s-maxage=30`) absorbs concurrent visitors |
| **One order placed** (3 items) | `~5` (`products` lookup, `idempotency`, `order_limits` ×2) | **`~8`** (`2` `order_limits` + `1` `counters` + `1` `orders` + `3` `order_items` + `1` `idempotency`) | Double-writes `order_limits` |

### Daily totals (Free plan limits: **5M rows read / 100k rows written / 100k Worker requests**)
- **Typical day** (`200` visitors, `25` orders, `10` admin edits, admin tab visible `2 hrs`):
  - **Worker requests:** `~200` `/public` + `~800` `/uploads` + `25` `/orders` + `720` `/admin/orders` polls (`2*360`) + `120` `/contacts/unread` = **`~1,865` requests/day**
  - **Rows read:** `~720 × 2,001` (`~1.44M` from order polling alone!) + `~20k` storefront = **`~1.46M` rows read/day**
  - **Rows written:** `10 × 381` (`3,810`) + `25 × 8` (`200`) + `~10` auth = **`~4,020` rows written/day**
- **Busy day** (`1,500` visitors, `150` orders, `60` admin edits across product prices/toggles, `1,500` historical orders with 3 items each = `6,000` rows/poll, admin tab open `8 hrs`):
  - **Worker requests:** `~1,500` `/public` + `~5,000` `/uploads` + `150` `/orders` + `2,880` `/admin/orders` polls + `480` `/contacts/unread` = **`~10,000` requests/day**
  - **Rows read:** `2,880 × 6,001` = **`~17.28M` rows read/day → EXCEEDS 5M D1 FREE LIMIT!** (Even with 500 orders over 8 hrs: `2,880 × 2,001 = 5.76M` → exceeds 5M!)
  - **Rows written:** If catalogue has 400 items (`~805` writes/save) × `125` saves = **`~100,625` writes → EXCEEDS 100k D1 FREE LIMIT!** (Also a single `loadSampleOrders` + `restore` + edits can burn tens of thousands of writes rapidly.)

---

## 8. Current Failure Behaviour

### What users see when D1 fails or quota is hit
- **(a) Customer placing an order:**
  - `POST /api/orders` throws `500 {"error":"Server error"}` (`backend/src/index.ts:35`).
  - `OrderModal.tsx:106-114` catches non-4xx errors, sets `saved = false`, `id = undefined`, **clears `'shop-cart'` immediately** (`line 134`), saves a `'WA-...'` fallback entry to `'recent-orders'` (`line 119`), opens WhatsApp *without* an order ID (`line 116`), and shows the confirmation dialog **without an order number and without the "View receipt" button** (`OrderModal.tsx:160,178-183,201`).
- **(b) Admin logging in:**
  - `POST /api/admin/login` attempts `createSession()` / `registerFailure()` (`admin/index.ts:77,82`), which hits D1 write failure → `500 {"error":"Server error"}`.
  - `LoginPage.tsx:26-28` / `auth.tsx:100-102` displays `"Server error"` (or `"Can't reach the server..."` if Cloudflare platform returns non-JSON/CORS-less error). Admin **cannot log in at all**.
- **(c) Admin already logged in:**
  - On page load/refresh: if `GET /api/admin/me` returns `500`, `auth.tsx:78` sets `authed = false`, and `AdminLayout.tsx:97` redirects to `/admin/login`. If `/me` succeeds (reads may work when write quota is hit) but `/admin/state` or `/admin/orders` fails, `StoreContext.tsx:161-164` wipes UI state to `emptyCatalogue()`, sets `orders = []` and `offline = true`, and shows an empty dashboard/catalogue (with the autosave overwrite risk described in §6).
  - If already loaded and D1 writes fail on edit: `StoreContext.tsx:187-191` shows `"Save failed: Server error"` toast and the red banner in `AdminLayout.tsx:243-247`.

### Network errors & non-JSON responses (e.g. Cloudflare edge HTML error with no CORS)
- Handled in `frontend/src/lib/api.ts:46-63`:
  - `fetch()` throwing (network down OR browser blocking a CORS-less Cloudflare error response) is caught at `api.ts:54-56` and throws `ApiError(0, "Can't reach the server. Check your connection and try again.")`.
  - Non-JSON response bodies with CORS headers hit `res.json().catch(() => ({}))` (`api.ts:57`), and `502`/`503`/`504` map to `"The shop's server isn't reachable right now. Please try again in a moment."` (`api.ts:58-60`).

---

## 9. Known Issues

1. **Receipt disappears on DB failure (`frontend/src/components/Order/OrderModal.tsx:113-209`):** When `placeOrder()` fails (`500`/network), `id` stays `undefined`, `clearCart()` runs immediately, and `ReceiptDialog` + "View receipt" button are hidden because both check `placed.id`.
2. **Catastrophic catalogue wipe on failed load + edit (`frontend/src/store/StoreContext.tsx:161-165,181` + `backend/src/db/catalogue.ts:70-75`):** Failed load resets `cat` to `emptyCatalogue()` and leaves `version.current === undefined`; `AdminLayout.tsx` does not block edits when `offline === true`, so any subsequent edit sends `PUT /api/admin/state` without `version`, bypassing optimistic locking and deleting all D1 catalogue rows.
3. **Full-table delete/reinsert on every admin edit (`backend/src/db/catalogue.ts:73-90`):** Causes `2 × N` D1 writes per `600ms`-debounced edit.
4. **Full 2,000-order ledger polled every 10s (`frontend/src/store/StoreContext.tsx:117,204-228` + `backend/src/db/orders.ts:74-81`):** Reads all rows on every poll while admin tab is visible, risking 5M/day D1 read exhaustion.
5. **Failing backend test (`backend/tests/api.test.mjs:68-75`):** Test asserts `!'customer' in o1` and no `Ramesh` stored, which conflicts with `0004_order_customer.sql` and `cleanOrderCustomer` (`backend/src/routes/public.ts:66`).
6. **Untested contacts subsystem (`backend/src/routes/contacts.ts`, `backend/src/db/contacts.ts`):** Zero tests exist in `backend/tests/` for `/api/contact` or `/api/admin/contacts*`.
7. **Backup restore drops order customer info (`backend/src/lib/clean.ts:140-157`, `backend/src/db/orders.ts:155-159`):** `GET /api/admin/backup` exports `customer`, but `cleanImportOrders` strips it and `importOrders` omits `customer_name`, `customer_phone`, `customer_email`.
8. **`contact_limits` never purged (`backend/src/db/limits.ts:18-27`):** `purgeExpired()` cleans `order_limits` but ignores `contact_limits` (`0003_contact_messages.sql:17-21`).
9. **`clearSampleOrders` leaves `idempotency` / `orders` sample constraint (`backend/src/db/orders.ts:112-117`):** Deletes sample `order_items` and `orders` but not `idempotency` (minor, sample orders don't use idempotency keys).
10. **ReceiptDialog drops `customer` in WhatsApp share (`frontend/src/components/Order/ReceiptDialog.tsx:40-53`):** Calls `buildBasketMessage(...)` without the 6th `customer` argument, so re-sharing from ReceiptDialog omits customer details; `OrderReceipt.tsx:121-126` also hardcodes `"Confirmed"`/`"Order placed"` even for `WA-` fallback receipts.
11. **Dead/legacy files & outdated docs/comments:**
    - Unused `frontend/src/context/CartContext.tsx` and `frontend/src/lib/whatsapp.ts` remain in `src/`.
    - `backend/docs/ARCHITECTURE.md`, `0001_init.sql:2`, `public.ts:60`, `OrdersPage.tsx:14`, `StoreContext.tsx:10`, `auth.tsx:6` contain outdated claims ("no customer data", "Node server", "HttpOnly cookie", `.github/workflows/deploy-frontend.yml`).
    - `OrdersPage.tsx:173` search filter only searches `o.id`, item `name`, and `company` — not `o.customer?.name`/`phone`/`email`.
    - `backend/src/db/contacts.ts:107-134` (`hitContact`) runs 2 separate D1 round-trips instead of 1 `ON CONFLICT ... RETURNING` query like `limits.ts:4-13`.

---

## 10. Constraints

- **Free plan only, no extra accounts, no paid upgrade:**
  - **D1 Free Plan limits:** `100k` rows written/day, `5M` rows read/day, `5 GB` total storage, `~50` queries/request, `~2 MB` max SQL row/value.
  - **Workers Free Plan limits:** `100k` requests/day, `~10 ms` CPU time/request.
- **Conflicts in current code/docs against these constraints:**
  1. `writeCatalogue()` (`catalogue.ts:73-90`) + `600ms` autosave (`StoreContext.tsx:194`) directly conflicts with the **100k rows written/day** cap.
  2. `10s` polling of `listOrders(db, 2000)` (`StoreContext.tsx:117`, `orders.ts:74`) directly conflicts with the **5M rows read/day** and **100k Worker requests/day** caps.
  3. Storing product/brand/slide images in D1 (`images` table) causes **1 Worker request + 1 D1 BLOB read** per uncached `/uploads/<id>` fetch (`backend/docs/ARCHITECTURE.md:94`), eating into the 100k Worker requests/day limit.
  4. `PBKDF2_ITERATIONS = 5000` (`wrangler.jsonc:53`) has **not been verified on real Cloudflare free-tier CPU limits** (`backend/docs/ARCHITECTURE.md:60,142`) and could hit `Exceeded CPU limit` on login.
  5. Site-wide `ORDERS_SITE_WIDE_PER_HOUR = 300` (`public.ts:56`) allows an attacker to block legitimate orders without CAPTCHA/Turnstile (`backend/docs/SECURITY-REVIEW.md:70`).

---

## Files to Review Next

1. [`frontend/src/components/Order/OrderModal.tsx`](file:///home/rohan/web_thinks/org/black_rose/ganesh_raut/frontend/src/components/Order/OrderModal.tsx) — Checkout submission, cart clearing, WhatsApp redirect, and the `placed.id` bug that hides receipts on server failure.
2. [`frontend/src/store/StoreContext.tsx`](file:///home/rohan/web_thinks/org/black_rose/ganesh_raut/frontend/src/store/StoreContext.tsx) — Initial load error reset (`emptyCatalogue()`), `10s` order polling, and `600ms` autosave race/wipe risk.
3. [`backend/src/db/catalogue.ts`](file:///home/rohan/web_thinks/org/black_rose/ganesh_raut/backend/src/db/catalogue.ts) — Full-table `DELETE` + `INSERT` in `writeCatalogue()` driving D1 row-write exhaustion and version-guard handling.
4. [`backend/src/db/orders.ts`](file:///home/rohan/web_thinks/org/black_rose/ganesh_raut/backend/src/db/orders.ts) — Atomic order batching, `listOrders()` 2,000-row polling query, and `importOrders()` dropping customer columns.
5. [`backend/src/routes/public.ts`](file:///home/rohan/web_thinks/org/black_rose/ganesh_raut/backend/src/routes/public.ts) — `/api/public` edge caching, `/api/orders` idempotency + rate-limit logic, and `/uploads/:file` BLOB serving.
6. [`backend/src/routes/admin/index.ts`](file:///home/rohan/web_thinks/org/black_rose/ganesh_raut/backend/src/routes/admin/index.ts) — Admin login (D1 writes blocking login during quota exhaustion), state save, and backup/restore.
7. [`backend/src/index.ts`](file:///home/rohan/web_thinks/org/black_rose/ganesh_raut/backend/src/index.ts) — Middleware ordering, cron cleanup hook, and global `onError` returning opaque `500` for D1/quota errors.
8. [`backend/src/db/limits.ts`](file:///home/rohan/web_thinks/org/black_rose/ganesh_raut/backend/src/db/limits.ts) — D1-backed rate-limit writes (`order_limits`) and daily `purgeExpired()` missing `contact_limits`.
9. [`backend/src/middleware/security.ts`](file:///home/rohan/web_thinks/org/black_rose/ganesh_raut/backend/src/middleware/security.ts) — `requireAdmin` DB session lookup, `must_change` enforcement, and `assertOriginAllowed`.
10. [`frontend/src/lib/api.ts`](file:///home/rohan/web_thinks/org/black_rose/ganesh_raut/frontend/src/lib/api.ts) — Cross-origin `Bearer` token handling, `sessionStorage` auth clear on `401`, and network/non-JSON error mapping.
