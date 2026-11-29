# README_FIXES.md: Raut Traders fix plan (for the AI coding agent)

You are a senior full-stack engineer. Implement the fixes below in this repository (React/Vite frontend on GitHub Pages, Hono on Cloudflare Workers, D1/SQLite backend). Work phase by phase, in order. After each phase, run the checks listed in it and stop to summarise before starting the next.

## Hard rules

- **Free plan only.** No paid services, no extra Cloudflare accounts, no workarounds that violate Cloudflare's terms. Stay inside one Worker, one D1 database, and the Workers rate-limit binding.
- **Do not guess.** Read the real code before editing. Line numbers in this file are from an audit and may have shifted. If something does not exist, say so.
- **Never print or commit secrets** (`PASSWORD_PEPPER`, `ADMIN_PASSWORD`, `.dev.vars`).
- **Do not rewrite what already works** (see "Already correct, leave alone").
- **Keep changes small and reviewable.** One phase, one logical commit. Do not reformat unrelated files.
- **Add or update tests** in `backend/tests/` for every backend change. Run the existing test suite (`backend/tests/run.mjs`) before and after each phase and report results.
- **No destructive migrations.** Any schema change goes in a new numbered file (`0005_*.sql`, ...) and must be additive.
- **Back up first.** Before touching catalogue code, tell the user to download a backup from Admin and to verify D1 Time Travel (point-in-time restore) in the current Cloudflare docs. Do not proceed to Phase 1 until you have told them this.

## Background (why we are doing this)

Orders sent through the shop sometimes reach WhatsApp but are not stored in D1, the admin panel stops opening, and the customer's receipt disappears. Suspected causes are D1 free-plan limits (100k rows written/day, 5M rows read/day) and Worker limits (100k requests/day), plus bugs in failure handling. Storage (5 GB) is not the problem.

The root cause of the original outage is **not yet confirmed**. Add the logging in Phase 6 so that next time we know.

## Already correct, leave alone

- The catalogue delete-and-insert already runs in one atomic `db.batch()`.
- Order polling already pauses while the tab is hidden (`visibilityState`).
- Indexes exist on `orders(created_at)`, and `order_items` is keyed by `(order_id, product_id)`.
- `/api/public` is already edge-cached with `s-maxage=30`.
- `placeOrder` already re-prices items from D1 and inserts order, items, counter and idempotency in a single batch.
- Server-issued order numbers (`RT-1001`, ...) stay. Do **not** move order-ID generation to the client.
- CORS headers are already attached to Worker-caught 500s.
- Do **not** implement stateless HMAC sessions or a WhatsApp-text import parser.

---

## Phase 1 (P0): stop the catalogue wipe bug

### The bug

In `frontend/src/store/StoreContext.tsx`, if an authenticated load fails (`/admin/state` or `/admin/orders`), the `catch` block runs `setCat(emptyCatalogue())` and `setOffline(true)`, but `AdminLayout` still renders the editor. Any edit then calls `mutate()`, and 600 ms later the autosave sends `PUT /api/admin/state` with the empty or near-empty catalogue.

- If `/admin/state` never loaded, `version.current` is `undefined`, the body omits `version`, and `writeCatalogue(db, c, undefined)` skips the version guard. All products, categories, brands and slides are deleted.
- If `/admin/state` loaded but `/admin/orders` failed, `version.current` is valid and the guard passes anyway.

### Required client changes (`StoreContext.tsx`, `AdminLayout.tsx`)

1. Load `/admin/state` and `/admin/orders` **independently** (for example `Promise.allSettled`). A failed orders request must never blank the catalogue.
2. In the authenticated `catch` path, do **not** replace `cat` with `emptyCatalogue()`. Keep the last good data if there is any. For visitors (not signed in), falling back to an empty catalogue is fine.
3. Add a `loadedOk` ref that becomes `true` only after `/admin/state` succeeded and `version.current` was set. Reset it to `false` when `authed` changes.
4. `mutate()` must refuse to run when `loadedOk` is false: show an error toast ("Not connected to the server. Editing is disabled. Reload.") and return without setting `dirty`.
5. The autosave effect must also bail out unless `loadedOk.current` is true and `version.current` is a number.
6. `AdminLayout` must show a blocking, clearly visible banner when `offline` is true, with a Retry button that re-runs the load. Editing controls must be disabled or hidden while offline.
7. Do not set `dirty.current = false` before the PUT succeeds. If the PUT fails, keep `dirty` true and show the error. Do not auto-retry in a tight loop; retry only on the next edit or on a manual "Retry save" button.

### Required server changes (`backend/src/routes/admin/index.ts`, `backend/src/db/catalogue.ts`)

1. `PUT /api/admin/state` must **reject a missing or non-integer `version`** with HTTP 428 and a clear message ("Reload the admin panel before saving.").
2. Add a **shrink guard**: read the current product count. If the current count is at least 5 and the incoming product count is less than 50% of it, reject with HTTP 409 unless the body contains `confirmShrink: true`. Apply the same idea to categories and brands with sensible minimums.
3. Only the explicit "reset everything" action in the client may send `confirmShrink: true`. Find which action that is (`resetAll`) and require a confirmation dialog there.
4. `writeCatalogue` must never be called with `expectedVersion === undefined` from the admin route. `POST /api/bootstrap` and `POST /api/admin/restore` are the only callers allowed to skip it, and they must keep their own protections.

### Tests

- PUT without `version` returns 428 and the catalogue is unchanged.
- PUT with a stale `version` returns 409.
- PUT that shrinks products below 50% without `confirmShrink` returns 409 and the catalogue is unchanged.
- PUT with `confirmShrink: true` succeeds.
- Frontend (manual or test): simulate `/admin/orders` failing after `/admin/state` succeeded. The catalogue stays visible, and no PUT is sent without a user edit.

**Acceptance:** with `/admin/state` returning 500 on load, the admin UI shows the offline banner, editing is disabled, and no network request to `PUT /admin/state` can be produced from the UI.

---

## Phase 2 (P1): diffed catalogue writes

### Problem

`writeCatalogue()` runs `DELETE FROM products/categories/brands/slides` and re-inserts every row on every save. That is roughly `2 x (P + C + B + S)` rows written per save, plus index writes, and the cost grows with the catalogue. With the 600 ms debounce this burns the 100k/day write budget during bulk edits.

### Required change (`backend/src/db/catalogue.ts`)

1. Before building statements, read the current rows of `products`, `categories`, `brands` and `slides` (reads are 50x cheaper than writes on this plan).
2. Compare incoming rows with existing ones by `id`, including the `sort` value (array index) and every column.
3. Build statements only for what changed:
   - new or changed rows: `INSERT ... ON CONFLICT(id) DO UPDATE SET ...`
   - removed ids: `DELETE FROM <table> WHERE id IN (SELECT value FROM json_each(?1))`
   - unchanged rows: no statement at all
4. Skip the `settings` upsert when the JSON is identical to the stored value.
5. If nothing changed at all, return the current version without writing and without incrementing `catalogue_version`.
6. Keep the version-guard statement **first** in the batch, keep everything in a single `db.batch()`, and keep the existing 409 mapping for a version conflict.
7. Keep the `seeded` marker and the version increment (only when something changed).
8. Keep response shape and image handling (`I_new`) unchanged. Do not touch the images table logic.
9. Note in a code comment: inserting an item at the top shifts `sort` for every row after it, so appending is cheaper than reordering. If the admin UI sends a full reorder, that is acceptable.
10. Increase the client autosave debounce from 600 ms to about 1500 ms, and keep one in-flight save at a time (queue the latest state, do not stack requests).

### Tests

- Editing one product price changes exactly 1 product row (verify via a write counter or by checking `meta.changes` / `rows_written` from batch results if available).
- Adding one product: 1 insert + version bump.
- Deleting one product: 1 delete + version bump.
- Saving an unchanged catalogue: zero writes and the version is unchanged.
- Round-trip: `readCatalogue` after the save equals the submitted catalogue, including order (`sort`).
- Concurrency: a stale version still yields 409 and no partial changes.

**Acceptance:** a single-product edit on a 200-item catalogue writes single-digit rows instead of 400+.

---

## Phase 3 (P1): admin orders, load once and poll cheaply

### Problem

The admin store polls `GET /api/admin/orders` every 10 s. Each call reads up to 2,000 orders plus all their items, and `listOrders` scans the `ORDER BY ... LIMIT` twice. With about 500 stored orders, one poll reads about 2,000 rows, which over 8 hours is about 5.7M rows and exceeds the 5M/day limit.

### Required changes

**Backend (`backend/src/db/orders.ts`, `backend/src/routes/admin/index.ts`)**

1. Keep `GET /api/admin/orders` for the initial full load only. Fix its double scan: run the orders query first, then fetch items with `WHERE order_id IN (SELECT value FROM json_each(?1))` using the ids returned, instead of repeating the subquery.
2. Add `GET /api/admin/orders/since?ts=<ISO created_at>`:
   - Validate `ts` as an ISO timestamp (400 otherwise).
   - Return orders where `created_at >= ts`, ordered ascending, capped at 200, with their items (fetched only for the returned ids).
   - It must read about 1 row when nothing is new. Do **not** use `COUNT(*)`.
3. Register the new route **before** `/orders/:id` style routes so it is not shadowed.

**Frontend (`StoreContext.tsx`)**

1. Do the full load once when the admin panel opens (as now).
2. Poll `/admin/orders/since` using the newest known `createdAt`. Merge the result into state by id (the `>=` boundary can return the last known order again, so dedupe). Keep detecting genuinely new orders for the notification feature.
3. Change `POLL_MS` from 10 s to 30 s.
4. Keep the visibility pause. When the tab becomes visible again, do one delta poll immediately.
5. Add a manual "Refresh" button that triggers a delta poll, and a "Reload all orders" action that does the full load.
6. Deleting an order or loading/clearing sample orders must update local state correctly (remove by id) without needing the full list.
7. In `AdminLayout.tsx`, the 60 s `/contacts/unread` poll must also pause while the tab is hidden, and refresh once on becoming visible.

### Tests

- `/orders/since` with a timestamp in the future returns `[]`.
- It returns a newly inserted order and not older ones.
- Boundary dedupe works on the client (the same order is never shown twice).
- Full `/admin/orders` still returns the same shape as before.

**Acceptance:** an idle admin tab causes about 1 row read per poll instead of thousands.

---

## Phase 4 (P1): never lose the customer's order or receipt

### Problems (all in `frontend/src/components/Order/OrderModal.tsx` unless noted)

- When `placeOrder()` fails with a network error or 5xx, `id` stays `undefined`. The confirmation screen hides the order number and the "View receipt" button, because both check `placed.id`. Meanwhile `saveRecentOrder` stores a `WA-...` id, so the two screens disagree.
- The basket is cleared immediately, even when the order was not saved.
- `StoreContext.placeOrder` discards the server's `total` and `createdAt`, so receipts use client-side prices that may be stale by up to 30 s, and the receipt time is `new Date()` on every render.
- `OrderReceipt.tsx` always says "Confirmed" / "Order placed", even for unsaved orders.
- `ReceiptDialog` re-share builds the WhatsApp text without the customer argument.

### Required changes

1. **Fallback reference, computed once.** Before calling `placeOrder`, derive `fallbackRef = 'WA-' + <short form of the idempotency key>` (uppercase, for example the first 8 characters). Use the same value for the WhatsApp message, `saveRecentOrder`, and the confirmation screen. If the server returns a real id, the real id wins everywhere.
2. **Receipt always available.** The confirmation screen and the "View receipt" button must render whenever there is *any* reference (`placed.id ?? fallbackRef`).
3. **Pending state.** Add a `status: 'confirmed' | 'pending'` to the placed-order state and to the `recent-orders` entries. In `OrderReceipt.tsx` (and the PDF in `lib/receiptPdf.ts`), a pending receipt must say clearly "Sent on WhatsApp, awaiting confirmation" and must **not** say "Confirmed". Add the strings in `i18n/translations.ts` for en, hi and mr.
4. **Auto-retry with the same Idempotency-Key.** While the dialog is open and the order is pending, retry `POST /orders` with the same key after about 5 s, 20 s and 60 s, plus a visible "Retry saving" button. On success, upgrade the receipt to the real `RT-` number and `confirmed` status, and update the stored recent order. Never generate a new key for a retry. Do not retry on 4xx responses.
5. **Pending queue.** Keep unsynced orders in a separate `localStorage` list (key such as `pending-orders`) with `{ key, items, customer, fallbackRef, createdAt }`, **without** the 2-hour TTL of recent orders. On the next site visit, retry them once in the background using the stored key. Treat this as best effort: the server purges idempotency rows after 48 h, and prices may have changed, so if the server answers 409 or 422, mark the entry "needs manual follow-up" and stop retrying. Drop entries older than 7 days.
6. **Basket clearing.** Clear the basket only after one of: the order was saved, or it was written to the pending queue and the WhatsApp tab was opened. Never clear it if nothing was persisted anywhere.
7. **Use server values.** Extend `POST /api/orders` (backend `public.ts`) to also return the priced `items` it stored (id, name, company, size, price, qty). `StoreContext.placeOrder` must return `id`, `total`, `createdAt`, `items`. The confirmation and receipt must render these server values, and the WhatsApp message must use the server's total when available. Keep the response backward compatible (additive fields only).
8. **Stable receipt time.** Store `createdAt` once in the placed state and reuse it. Do not call `new Date()` on each render.
9. **Re-share fix.** Pass the customer argument to `buildBasketMessage` in `ReceiptDialog.tsx` so re-sharing keeps customer details.
10. **Admin manual order (safety net when D1 was down).** Add `POST /api/admin/orders` (requireAdmin, JSON only) that accepts `{ items: [{id, qty}], customer? }` and reuses `placeOrder()` and the existing validation, writing an audit entry. Add a small "Add order manually" form in `OrdersPage.tsx`. This replaces any WhatsApp-text parsing.
11. Keep the existing behaviour for 4xx: show the error and do not open WhatsApp.

### Tests

- Simulate a 500 from `/orders`: confirmation shows `WA-...`, the receipt button is visible, the receipt says "awaiting confirmation", the pending queue contains the order, WhatsApp text contains the same `WA-...` reference.
- Simulate recovery: the retry with the same key returns an `RT-` id, and the receipt upgrades.
- A retry never creates a duplicate order (idempotency), verified in backend tests.
- A 4xx error does not clear the basket and does not open WhatsApp.
- The receipt total matches the server total even when the client price was stale.

**Acceptance:** with the backend returning 500, the customer still sees an order reference, a working receipt marked as pending, and the order is retried automatically when the server is back.

---

## Phase 5 (P2): backup integrity and housekeeping

1. **Restore drops customer data.** `GET /api/admin/backup` exports `customer`, but `cleanImportOrders` (`backend/src/lib/clean.ts`) strips it and `importOrders` (`backend/src/db/orders.ts`) omits `customer_name`, `customer_phone`, `customer_email`. Fix both, reusing `cleanOrderCustomer`. Add a backup then restore round-trip test.
2. Purge `contact_limits` in `purgeExpired()` (`backend/src/db/limits.ts`), same 24 h rule as `order_limits`.
3. Fix the failing test in `backend/tests/api.test.mjs` (around lines 68-75). It asserts no customer data is stored, which is no longer true since migration 0004. Update the test to match current behaviour.
4. Update outdated comments and docs that claim "no shopper personal data" (`0001_init.sql` header, `public.ts`, `OrdersPage.tsx`, `StoreContext.tsx`, `auth.tsx`, `backend/docs/ARCHITECTURE.md`). Do not edit the existing migration SQL statements, only comments in docs and source. Flag to the user that the website's privacy text should be updated because names, phones and emails are now stored.
5. Include customer name, phone and email in the `OrdersPage.tsx` search filter.
6. Add a "Last backup" indicator in the admin panel (store the timestamp in `localStorage` when a backup is downloaded) and show a reminder if it is older than 14 days.
7. Add a simple retention action in Admin: export a backup, then delete orders older than N months (confirmation dialog, audit log entry). Do not delete anything automatically.
8. Optional: make `hitContact` a single `INSERT ... ON CONFLICT ... RETURNING` query like `hit()`.

---

## Phase 6 (P2): resilience and observability

1. **Rate limits without D1 writes.** The Workers rate-limit binding supports only 10 s or 60 s periods, so it cannot replace the per-hour D1 counters one for one.
   - Add per-minute bindings in `wrangler.jsonc` for orders (per visitor) and for the site as a whole, and enforce them in `POST /orders` and `POST /contact`.
   - Remove the D1 `hit()` calls (about 4 writes per order) once the bindings are in place.
   - Remove the site-wide 300/hour D1 limit, since one attacker could block real orders with it.
   - Use sensible limits, for example 5 orders/min per visitor.
   - Keep the `Idempotency-Key` logic untouched.
   - Do this carefully: the binding's `namespace_id` values must be unique.
2. **Clear error mapping.** In `app.onError` (`backend/src/index.ts`), keep `HttpError` handling. For other errors, log `err.message` with `console.error`, and return 503 `{ error: 'Service temporarily unavailable. Please try again shortly.' }` when the error text looks like a D1 failure or limit (match case-insensitively on "D1", "quota", "limit", "overloaded"), otherwise 500. Treat the message matching as best effort. Add a `Retry-After` header on the 503.
3. **Storefront survives a D1 outage.** In `GET /api/public`, after computing the response, also store a second copy in `caches.default` under a different key with a long TTL (for example 24 h). If `readCatalogue` throws, serve that copy with `Cache-Control: no-store` and an `X-Served-Stale: 1` header. Do not raise the main `s-maxage`.
4. **Frontend.** Make sure `api.ts` treats 502, 503, 504, network errors and non-JSON bodies uniformly as "server unavailable", so the customer flow in Phase 4 triggers its fallback.
5. **Observability.** Log one structured line per failed D1 operation (route, method, error message) with no personal data, so the next outage can be diagnosed from Worker logs. Add a short `backend/docs/OPERATIONS.md` explaining: where to check D1 metrics and Worker logs, when limits reset (00:00 UTC, which is 05:30 IST), how to restore from a JSON backup, and how to use D1 Time Travel (verify the current retention window in Cloudflare's docs).
6. Optional: a daily cron check that warns when usage is high, only if Cloudflare's analytics API is reachable on the free plan. Verify before building it, and skip it if it needs paid features.

---

## Things to verify and report back (do not assume)

- Whether D1 on this plan counts index writes in "rows written" (our estimate assumes yes) and the current Time Travel retention window.
- The real Worker CPU time of login with `PBKDF2_ITERATIONS=5000`. Do not change the value without measuring. Recommend a long passphrase (16+ characters) for the admin account.
- That every `/api/admin/*` route that was changed still passes `requireAdmin`, the JSON content-type check and the origin check.
- That uploaded images (`/uploads/:file`, each one a Worker request) are not the main consumer of the 100k/day request budget. Report the numbers if you can see them.

## Definition of done

- All existing tests pass, and new tests exist for every phase.
- Admin edit of one product writes only a few rows.
- An idle admin panel makes about 1 row read per poll.
- With the backend down, a customer always gets an order reference, a pending receipt, and an automatic retry.
- No UI path can send an empty or stale catalogue to the server.
- A short `CHANGELOG` section (in your final message or `backend/docs/OPERATIONS.md`) lists every behaviour change, new endpoint and new `localStorage` key.
- Nothing in the repo contains secrets.

## How to work

1. Read the files named in each phase first. Summarise what you found in 3-5 lines.
2. Implement the phase, add tests, and run the whole suite.
3. Report: files changed, tests added, test results, anything you could not verify.
4. Wait for the user's go-ahead before starting the next phase.
