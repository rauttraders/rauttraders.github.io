# Operations & Recovery Guide (Raut Traders)

This document explains how to monitor, diagnose, back up, and recover the Raut Traders Cloudflare Worker + D1 backend on the free plan.

---

## 1. Free-Plan Quotas & Reset Time

Cloudflare Workers + D1 free plan limits (check current Cloudflare Dashboard for exact numbers):

- **D1 Rows Read:** 5,000,000 / day
- **D1 Rows Written:** 100,000 / day *(note: verify in Cloudflare docs/metrics whether secondary index writes count toward rows written on your current D1 engine)*
- **Worker Requests:** 100,000 / day (note: `/uploads/:file` image cache misses count as Worker requests; cached immutable images cost 0 at the edge)
- **Worker CPU Time:** ~10 ms / request (`PBKDF2_ITERATIONS` is set to `5000`; keep admin passphrase 16+ characters)

**Daily Quota Reset:** **00:00 UTC**, which is **05:30 IST** (India Standard Time).  
If a daily D1 read/write or Worker request limit is hit, normal service resumes automatically at **05:30 IST**, while:
- Storefront browsing continues using the 24 h stale fallback copy in `caches.default` (`X-Served-Stale: 1`).
- Customers placing orders still receive a `WA-XXXXXXXX` reference, WhatsApp order text, pending receipt, and background auto-retry.

---

## 2. Where to Check Metrics & Live Logs

### Cloudflare Dashboard
1. Log in to **Cloudflare Dashboard → Workers & Pages → `raut-traders`**.
   - Check **Metrics → Requests** for daily Worker request volume and 5xx counts.
   - Check `/uploads/*` share vs `/api/*` share to confirm uncached image fetches aren't consuming the 100k/day request budget.
2. Go to **Storage & Databases → D1 SQL Database → `raut-traders` → Metrics**.
   - Monitor **Rows Read** and **Rows Written** per hour/day.

### Live Worker Logs (`wrangler tail`)
From `backend/`:
```bash
npx wrangler tail
```
Every unhandled error or D1/quota failure logs one structured JSON line with **no personal data**:
```json
{"route":"/api/orders","method":"POST","error":"...","ts":"..."}
```
*(After deploying, run `npx wrangler tail` and sign in once to verify login CPU stays inside the free-plan 10 ms budget.)*

---

## 3. Backups & Restores

### Exporting a Backup
1. Sign in to **Admin → My account → Backup & session**.
2. Click **Download backup** (recommended at least every 14 days; Admin shows a reminder after 14 days).
3. Keep downloaded `.json` files **outside git** (e.g. `info/backup/`, which is gitignored).

### Restoring from a JSON Backup
1. Sign in to **Admin → My account → Backup & session**.
2. Click **Restore from file** and select `raut-traders-backup-YYYY-MM-DD.json`.
3. Confirm the prompt. The server validates everything before writing, restores products, categories, brands, slides, settings, orders (including customer contact details), and purges the `/api/public` edge cache.

---

## 4. D1 Time Travel (Point-in-Time Restore)

Cloudflare D1 includes Time Travel bookmarks to restore the database to an earlier timestamp without touching a JSON file:

```bash
cd backend
# Check current bookmark or restore to a timestamp (UTC):
npx wrangler d1 time-travel info raut-traders
npx wrangler d1 time-travel restore raut-traders --timestamp="2026-11-29T10:00:00Z"
```
> **Verify retention window:** Check Cloudflare's current D1 Time Travel documentation for the free plan's exact retention window (typically 7 days on free vs 30 days on paid) before relying on it for older incidents.

---

## 5. Changelog (Hardening & Quota Protection)

### Behaviour Changes
- **Admin offline / load protection:** `/admin/state` and `/admin/orders` load via `Promise.allSettled`; failed orders no longer blank the catalogue. `loadedOk` ref and offline overlay block editing/autosave until state is confirmed loaded. `dirty` clears only after `PUT` succeeds. Only one `PUT` runs at a time, debounced to `1500 ms`.
- **Optimistic + shrink guards (`PUT /api/admin/state`):** Missing `version` returns **428** (instead of wiping tables). Shrinking products (≥5 → <50%), categories (≥3 → <50%), or brands (≥3 → <50%) returns **409** unless `confirmShrink: true` (sent only by `resetAll`).
- **Diffed catalogue writes (`writeCatalogue`):** Reads existing rows first and writes only changed/added/deleted products, categories, brands, slides, and settings. Unchanged saves perform zero DB writes and do not bump `catalogue_version`.
- **Cheap admin polling:** Poll interval raised `10 s` → `30 s`; uses delta endpoint `/api/admin/orders/since`; `listOrders` avoids scanning `orders` twice; `/contacts/unread` poll now pauses while hidden.
- **Resilient checkout & receipts:** Always generates `WA-XXXXXXXX` fallback reference; uses server `items`/`total`/`createdAt` when saved; shows pending badge & `"Sent on WhatsApp, awaiting confirmation"` on both receipt UI and PDF when unsaved; auto-retries (`5 s`, `20 s`, `60 s`) in modal + manual Retry button; retries once per site visit via `pending-orders`; clears basket only when persisted; fixes `ReceiptDialog` WhatsApp re-share to include `customer`.
- **Backup & housekeeping:** Restore preserves customer contact fields (`customer_name`, `customer_phone`, `customer_email`); `purgeExpired` also purges `contact_limits`; admin search covers customer details; manual order cleanup exports backup first.
- **No-D1 rate limits & outage survival:** `POST /orders` (`5/min` per IP + `600/min` site-wide) and `POST /contact` (`5/min` per IP) use Cloudflare Workers rate-limit bindings instead of D1 `hit()` writes. `/api/public` maintains a 24 h stale fallback copy served with `X-Served-Stale: 1` if D1 fails. `app.onError` logs structured JSON and returns `503` + `Retry-After: 60` on D1/quota errors.

### New Endpoints
- `GET /api/admin/orders/since?ts=<ISO>` — incremental orders poll (registered before `/orders/:id`).
- `POST /api/admin/orders` — manual order creation by signed-in admin (validates lines, re-prices from D1, audits `order.manual`).
- `DELETE /api/admin/orders/older-than?months=N` — manual retention cleanup of non-sample orders (audits `orders.purge`).

### New `localStorage` Keys
- `pending-orders` — 7-day retry queue of customer WhatsApp orders submitted while the API/D1 was unreachable.
- `rt-last-backup` — ISO timestamp of the most recent admin backup download (drives the 14-day backup reminder).
