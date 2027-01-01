import { Hono, type Context } from 'hono'
import { countAdmins, createAdmin, findAdminByUsername, setPasswordHash, updateAdminCredentials, updateAdminProfile } from '../../db/admins'
import { audit, recentAudit } from '../../db/audit'
import { assertNotLocked, clearAttempts, registerFailure } from '../../db/attempts'
import { readCatalogue, writeCatalogue } from '../../db/catalogue'
import { externalizeImages, listImagesBatch } from '../../db/images'
import { clearSampleOrders, deleteOrder, deleteOrdersOlderThan, importOrders, listOrders, listOrdersSince, placeAdminOrder, updateOrderItemPrice, updateOrderItemQty, wipeOrders } from '../../db/orders'
import { createSession, endOtherSessions, endSession, SESSION_MS } from '../../db/sessions'
import { assignOrderShop, assignOrdersShop, createShop, deleteShop, findShopById, importShops, listShops, renameShop } from '../../db/shops'
import type { AdminRow, AppEnv, Env } from '../../env'
import { buildBackupPayload } from '../../lib/backup'
import { cleanAdminOrderLines, cleanCatalogue, cleanImportOrders, cleanImportShops, cleanOrderCustomer } from '../../lib/clean'
import { dummyHash, hashPassword, iterationsFrom, needsRehash, verifyPassword } from '../../lib/crypto'
import { HttpError, str } from '../../lib/http'
import { cleanId, cleanImageRef, cleanMoney, cleanText, emailProblem, passwordProblem, usernameProblem } from '../../lib/validate'
import { KB, MB, maxBody, rateLimit } from '../../middleware/limits'
import { assertOriginAllowed, bearerToken, clientIp, isLocalHost, requireAdmin } from '../../middleware/security'
import { publicCacheKey } from '../public'

export const adminRoutes = new Hono<AppEnv>()

/** The pepper is mandatory: refuse to hash or check passwords without it rather than silently weakening security. */
function pepperOf(env: Env): string {
  if (!env.PASSWORD_PEPPER || env.PASSWORD_PEPPER.length < 24) throw new HttpError(503, 'The server is not configured yet. Set the PASSWORD_PEPPER secret (at least 24 random characters).')
  return env.PASSWORD_PEPPER
}

const meBody = (a: AdminRow) => ({ user: a.username, profile: { name: a.name, email: a.email, photo: a.photo }, mustChange: !!a.must_change })

/** Reads a JSON object body; anything else (broken JSON, an array, null) is a clean 400. */
async function bodyOf(c: { req: { json: () => Promise<unknown> } }): Promise<Record<string, unknown>> {
  const b = await c.req.json().catch(() => null)
  if (typeof b !== 'object' || b === null || Array.isArray(b)) throw new HttpError(400, 'Invalid JSON')
  return b as Record<string, unknown>
}

const purgePublicCache = (c: Context<AppEnv>) => c.executionCtx.waitUntil(caches.default.delete(publicCacheKey(c.req.url)))

// ───────────── sign in (the only admin route that does not need a session) ─────────────
// Layers: Cloudflare rate limiter (10 tries/min per address) → body ≤ 8 KB → lock checks → password check.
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
    // First ever sign-in: the account is created from the ADMIN_USER / ADMIN_PASSWORD secrets, and must change the password at once.
    if (!c.env.ADMIN_USER || !c.env.ADMIN_PASSWORD) throw new HttpError(503, 'The admin account has not been set up yet. Set the ADMIN_USER and ADMIN_PASSWORD secrets.')
    if (!isLocalHost(c.req.url)) {
      const weak = usernameProblem(c.env.ADMIN_USER) ?? passwordProblem(c.env.ADMIN_PASSWORD, c.env.ADMIN_USER) ?? (c.env.ADMIN_PASSWORD.length < 10 ? 'too short' : null)
      if (weak) throw new HttpError(503, 'The ADMIN_PASSWORD secret is too weak for a public site. Set a longer, harder one (10+ characters) and try again.')
    }
    if (username.toLowerCase() === c.env.ADMIN_USER.toLowerCase() && password === c.env.ADMIN_PASSWORD) {
      try {
        admin = await createAdmin(db, c.env.ADMIN_USER, await hashPassword(password, pepper, iterations), true)
      } catch {
        admin = await findAdminByUsername(db, username) // two first sign-ins at the same moment: the other one won
      }
    }
  } else {
    admin = await findAdminByUsername(db, username)
    const ok = await verifyPassword(password, admin?.password_hash ?? dummyHash(iterations), pepper) // same work whether or not the user exists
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
  // The token goes in the response body (never a cookie). The site keeps it for this browser tab and sends it back in a header.
  return c.json({ ...meBody(admin), token, expiresInSeconds: SESSION_MS / 1000 })
})

adminRoutes.use('*', requireAdmin)
adminRoutes.use('*', maxBody(25 * MB))
adminRoutes.use('/credentials', maxBody(8 * KB))
adminRoutes.use('/profile', maxBody(4 * MB))

// ───────────── account ─────────────
adminRoutes.get('/me', (c) => c.json(meBody(c.get('admin'))))

adminRoutes.post('/logout', async (c) => {
  const token = bearerToken(c)
  if (token) await endSession(c.env.DB, token)
  await audit(c.env.DB, c.get('admin').username, 'logout')
  return c.json({ ok: true })
})

adminRoutes.put('/profile', async (c) => {
  const b = await bodyOf(c)
  const email = cleanText(b.email, 200, 'E-mail')
  const problem = emailProblem(email)
  if (problem) throw new HttpError(400, problem)
  const [photo] = await externalizeImages(c.env.DB, [cleanImageRef(b.photo, 'Photo')])
  const name = str(b.name, 100) || 'Administrator'
  const updated = await updateAdminProfile(c.env.DB, c.get('admin').id, { name, email, photo })
  await audit(c.env.DB, c.get('admin').username, 'profile.update')
  return c.json(meBody(updated ?? c.get('admin')))
})

adminRoutes.post('/credentials', async (c) => {
  const admin = c.get('admin')
  const db = c.env.DB
  const b = await bodyOf(c)
  const key = `cred:${admin.id}`
  await assertNotLocked(db, [key])
  const pepper = pepperOf(c.env)
  const current = typeof b.currentPassword === 'string' ? b.currentPassword.slice(0, 200) : ''
  if (!(await verifyPassword(current, admin.password_hash, pepper))) {
    if (await registerFailure(db, key, 5)) await audit(db, admin.username, 'credentials.locked')
    throw new HttpError(403, 'Your current password is incorrect.')
  }
  const newUsername = typeof b.newUsername === 'string' && b.newUsername.trim() ? b.newUsername.trim() : admin.username
  const userProblem = usernameProblem(newUsername)
  if (userProblem) throw new HttpError(400, userProblem)
  let hash: string | null = null
  if (b.newPassword !== undefined && b.newPassword !== '') {
    if (typeof b.newPassword !== 'string') throw new HttpError(400, 'The new password must be text.')
    const problem = passwordProblem(b.newPassword, newUsername)
    if (problem) throw new HttpError(400, problem)
    hash = await hashPassword(b.newPassword, pepper, iterationsFrom(c.env.PBKDF2_ITERATIONS))
  } else if (admin.must_change) {
    throw new HttpError(400, 'Please choose a new password.')
  }
  let updated: AdminRow | null
  try {
    updated = await updateAdminCredentials(db, admin.id, newUsername, hash)
  } catch {
    throw new HttpError(409, 'That username is already taken.')
  }
  await clearAttempts(db, [key])
  if (hash) await endOtherSessions(db, admin.id, bearerToken(c) ?? '')
  await audit(db, newUsername, hash ? 'credentials.password' : 'credentials.username', hash ? 'other sessions signed out' : `was ${admin.username}`)
  return c.json(meBody(updated ?? admin))
})

adminRoutes.get('/audit', async (c) => c.json(await recentAudit(c.env.DB)))

// ───────────── catalogue (what the admin panel edits) ─────────────
adminRoutes.get('/state', async (c) => c.json(await readCatalogue(c.env.DB, false)))

adminRoutes.put('/state', async (c) => {
  const raw = await c.req.json().catch(() => null)
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new HttpError(400, 'Invalid catalogue data')
  // The page says which version of the shop data it started from; if someone saved in between, the save is refused (409).
  const sent = (raw as { version?: unknown }).version
  // Phase-1: require a numeric version. Missing version means the panel never finished loading — refuse with 428.
  if (sent === undefined || sent === null) throw new HttpError(428, 'Reload the admin panel before saving.')
  if (typeof sent !== 'number' || !Number.isInteger(sent) || sent < 1) throw new HttpError(400, 'Invalid version.')
  const catalogue = cleanCatalogue(raw)

  // Phase-1 shrink guard: refuse accidental bulk wipes unless the user explicitly clicked reset (confirmShrink: true).
  const confirmShrink = (raw as { confirmShrink?: unknown }).confirmShrink === true
  if (!confirmShrink) {
    const [pRow, cRow, bRow] = await c.env.DB.batch([
      c.env.DB.prepare('SELECT COUNT(*) AS n FROM products'),
      c.env.DB.prepare('SELECT COUNT(*) AS n FROM categories'),
      c.env.DB.prepare('SELECT COUNT(*) AS n FROM brands'),
    ])
    const curProds = (pRow.results[0] as { n: number } | undefined)?.n ?? 0
    const curCats = (cRow.results[0] as { n: number } | undefined)?.n ?? 0
    const curBrands = (bRow.results[0] as { n: number } | undefined)?.n ?? 0
    if (
      (curProds >= 5 && catalogue.products.length < curProds * 0.5) ||
      (curCats >= 3 && catalogue.categories.length < curCats * 0.5) ||
      (curBrands >= 3 && catalogue.brands.length < curBrands * 0.5)
    ) {
      throw new HttpError(409, 'This save would remove more than half your catalogue. Reload the page or confirm reset before continuing.')
    }
  }

  const refs = await externalizeImages(c.env.DB, [...catalogue.products.map((p) => p.image), ...catalogue.brands.map((b) => b.logo), ...catalogue.slides.map((s) => s.image)])
  let i = 0
  for (const p of catalogue.products) p.image = refs[i++]
  for (const b of catalogue.brands) b.logo = refs[i++]
  for (const s of catalogue.slides) s.image = refs[i++]
  const version = await writeCatalogue(c.env.DB, catalogue, sent)
  purgePublicCache(c)
  await audit(c.env.DB, c.get('admin').username, 'catalogue.save', `${catalogue.products.length} products`)
  // Uploaded pictures come back as /uploads/<id> links so the panel can swap them in, plus the new version number.
  return c.json({ products: catalogue.products, brands: catalogue.brands, slides: catalogue.slides, version })
})

// ───────────── shops (classification directory — never modifies historical orders) ─────────────
adminRoutes.get('/shops', async (c) => c.json(await listShops(c.env.DB)))

adminRoutes.post('/shops', async (c) => {
  const b = await bodyOf(c)
  const name = cleanText(b.name, 120, 'Shop name', true)
  const created = await createShop(c.env.DB, name)
  await audit(c.env.DB, c.get('admin').username, 'shop.create', created.name)
  return c.json(created, 201)
})

adminRoutes.put('/shops/:id', async (c) => {
  const id = cleanId(c.req.param('id'), 'shop')
  const b = await bodyOf(c)
  const name = cleanText(b.name, 120, 'Shop name', true)
  const updated = await renameShop(c.env.DB, id, name)
  await audit(c.env.DB, c.get('admin').username, 'shop.rename', `${id} -> ${updated.name}`)
  return c.json(updated)
})

adminRoutes.delete('/shops/:id', async (c) => {
  const id = cleanId(c.req.param('id'), 'shop')
  await deleteShop(c.env.DB, id)
  await audit(c.env.DB, c.get('admin').username, 'shop.delete', id)
  return c.json({ ok: true })
})

// ───────────── orders (the ledger) ─────────────
adminRoutes.get('/orders', async (c) => c.json(await listOrders(c.env.DB)))

// Phase-3: delta poll — returns only orders at or newer than ?ts=<ISO>. MUST be before /orders/:id.
adminRoutes.get('/orders/since', async (c) => {
  const ts = c.req.query('ts')
  const parsed = ts ? Date.parse(ts) : Number.NaN
  if (!ts || Number.isNaN(parsed)) throw new HttpError(400, 'Missing or invalid ?ts= parameter (ISO 8601 required).')
  return c.json(await listOrdersSince(c.env.DB, new Date(parsed).toISOString()))
})

// Phase-4: manual / admin order creation (supports optional admin-only per-line unit price overrides and REQUIRED shop classification).
adminRoutes.post('/orders', async (c) => {
  const b = await bodyOf(c)
  const lines = cleanAdminOrderLines(b.items)
  if (typeof b.shopId !== 'string' || !b.shopId.trim()) {
    throw new HttpError(400, 'Please select or add a shop name before placing the order.')
  }
  const shopId = cleanId(b.shopId, 'shop')
  const shop = await findShopById(c.env.DB, shopId)
  if (!shop) throw new HttpError(400, 'Selected shop was not found. Please pick a valid shop.')
  const rawCustomer = cleanOrderCustomer(b.customer)
  const customer = rawCustomer?.shopName ? rawCustomer : { ...(rawCustomer ?? {}), shopName: shop.name }
  const placed = await placeAdminOrder(c.env.DB, lines, customer, shopId)
  const auditDetail = placed.overrideCount > 0 ? `${placed.id} (${placed.overrideCount} price adj.)` : placed.id
  await audit(c.env.DB, c.get('admin').username, 'order.manual', auditDetail)
  return c.json({ id: placed.id, total: placed.total, createdAt: placed.createdAt, items: placed.items, customer, shopId }, 201)
})

// Bulk-move multiple existing orders to one shop classification (updates ONLY orders.shop_id).
adminRoutes.patch('/orders/move', async (c) => {
  const b = await bodyOf(c)
  if (!Array.isArray(b.ids) || b.ids.length === 0) throw new HttpError(400, 'Select at least one order to move.')
  if (b.ids.length > 500) throw new HttpError(413, 'Too many orders selected at once (maximum 500).')
  const ids = b.ids.map((x) => {
    if (typeof x !== 'string' || !/^RT-\d{1,9}$/.test(x)) throw new HttpError(400, 'Invalid order id.')
    return x
  })
  const shopId = b.shopId === null || b.shopId === undefined || b.shopId === '' ? null : cleanId(b.shopId, 'shop')
  const res = await assignOrdersShop(c.env.DB, ids, shopId)
  await audit(c.env.DB, c.get('admin').username, 'orders.move', `${res.moved} orders -> ${res.shopName ?? 'Unassigned'}`)
  return c.json(res)
})

// Move an existing order to a shop classification (updates ONLY orders.shop_id; original order details stay untouched).
adminRoutes.patch('/orders/:id/shop', async (c) => {
  const id = c.req.param('id')
  if (!/^RT-\d{1,9}$/.test(id)) throw new HttpError(404, 'Order not found')
  const b = await bodyOf(c)
  const shopId = b.shopId === null || b.shopId === undefined || b.shopId === '' ? null : cleanId(b.shopId, 'shop')
  const res = await assignOrderShop(c.env.DB, id, shopId)
  await audit(c.env.DB, c.get('admin').username, 'order.move', `${id} -> ${res.shopName ?? 'Unassigned'}`)
  return c.json(res)
})

// Re-edit a single line item's unit price on an already placed order (exact 2-decimal validation + HALF_UP total recalc).
adminRoutes.patch('/orders/:id/items/:productId/price', async (c) => {
  const id = c.req.param('id')
  if (!/^RT-\d{1,9}$/.test(id)) throw new HttpError(404, 'Order not found')
  const productId = cleanId(c.req.param('productId'), 'product')
  const b = await bodyOf(c)
  if (b.price === undefined || b.price === null || b.price === '') {
    throw new HttpError(400, 'Enter a valid unit price.')
  }
  const priceText =
    typeof b.price === 'number' && Number.isFinite(b.price)
      ? String(b.price)
      : typeof b.price === 'string'
        ? b.price.trim()
        : ''
  if (!/^\d+(\.\d{1,2})?$/.test(priceText)) {
    const asNum = Number(priceText)
    if (Number.isFinite(asNum) && asNum >= 0 && asNum <= 10_000_000) {
      throw new HttpError(400, 'Unit price can have at most 2 decimal places (paise).')
    }
    throw new HttpError(400, 'Enter a valid unit price.')
  }
  const newPrice = cleanMoney(b.price, 'Unit price')
  const res = await updateOrderItemPrice(c.env.DB, id, productId, newPrice)
  if (Math.round((res.oldPrice + Number.EPSILON) * 100) !== Math.round((res.newPrice + Number.EPSILON) * 100)) {
    await audit(c.env.DB, c.get('admin').username, 'order.price.edit', `${id} ${productId}: ${res.oldPrice} -> ${res.newPrice}`)
  }
  return c.json(res.order)
})

// Re-edit a single line item's quantity (whole number 1..999) on an already placed order with HALF_UP total recalc.
adminRoutes.patch('/orders/:id/items/:productId/qty', async (c) => {
  const id = c.req.param('id')
  if (!/^RT-\d{1,9}$/.test(id)) throw new HttpError(404, 'Order not found')
  const productId = cleanId(c.req.param('productId'), 'product')
  const b = await bodyOf(c)
  if (typeof b.qty !== 'number' || !Number.isInteger(b.qty) || b.qty < 1 || b.qty > 999) {
    throw new HttpError(400, 'Quantity must be a whole number between 1 and 999.')
  }
  const res = await updateOrderItemQty(c.env.DB, id, productId, b.qty)
  if (res.oldQty !== res.newQty) {
    await audit(c.env.DB, c.get('admin').username, 'order.qty.edit', `${id} ${productId}: ${res.oldQty} -> ${res.newQty}`)
  }
  return c.json(res.order)
})

adminRoutes.post('/orders/sample', async (c) => {
  const b = await bodyOf(c)
  await importOrders(c.env.DB, cleanImportOrders(b.orders, 500).map((o) => ({ ...o, id: '', sample: true })))
  await audit(c.env.DB, c.get('admin').username, 'orders.sample.add')
  return c.json(await listOrders(c.env.DB))
})

adminRoutes.delete('/orders/sample', async (c) => {
  await clearSampleOrders(c.env.DB)
  await audit(c.env.DB, c.get('admin').username, 'orders.sample.clear')
  return c.json(await listOrders(c.env.DB))
})

// Phase-5: manual retention purge (export backup first in UI; deletes non-sample orders older than N months).
// MUST come before /orders/:id.
adminRoutes.delete('/orders/older-than', async (c) => {
  const monthsRaw = Number(c.req.query('months'))
  if (!Number.isInteger(monthsRaw) || monthsRaw < 1 || monthsRaw > 120) {
    throw new HttpError(400, 'Specify months as a whole number between 1 and 120.')
  }
  const cutoff = new Date()
  cutoff.setUTCMonth(cutoff.getUTCMonth() - monthsRaw)
  const cutoffIso = cutoff.toISOString()
  const deleted = await deleteOrdersOlderThan(c.env.DB, cutoffIso)
  await audit(c.env.DB, c.get('admin').username, 'orders.purge', `${deleted} orders older than ${monthsRaw} months`)
  return c.json({ ok: true, deleted, cutoff: cutoffIso })
})

// (must come after /orders/sample, otherwise "sample" would be read as an order number)
adminRoutes.delete('/orders/:id', async (c) => {
  const id = c.req.param('id')
  if (!/^RT-\d{1,9}$/.test(id)) throw new HttpError(404, 'Order not found')
  await deleteOrder(c.env.DB, id)
  await audit(c.env.DB, c.get('admin').username, 'order.delete', id)
  return c.json({ ok: true })
})

// ───────────── lab test (admin-only diagnostics) ─────────────
const BACKUP_WORKFLOW_REPO = 'rauttraders/rauttraders.github.io'
const BACKUP_WORKFLOW_FILE = 'daily-backup.yml'
const BACKUP_WORKFLOW_URL = `https://github.com/${BACKUP_WORKFLOW_REPO}/actions/workflows/${BACKUP_WORKFLOW_FILE}`

// Triggers the exact daily backup email GitHub Actions workflow so admin can test email delivery anytime.
adminRoutes.post('/lab/backup-email', async (c) => {
  const token = (c.env.GITHUB_DISPATCH_TOKEN ?? '').trim()
  if (!token) {
    return c.json(
      {
        error: 'One-click test is not configured yet. Set the GITHUB_DISPATCH_TOKEN secret in Cloudflare (Actions: Read and write) or click Run workflow on GitHub.',
        workflowUrl: BACKUP_WORKFLOW_URL,
      },
      503,
    )
  }
  const ghRes = await fetch(
    `https://api.github.com/repos/${BACKUP_WORKFLOW_REPO}/actions/workflows/${BACKUP_WORKFLOW_FILE}/dispatches`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json',
        'User-Agent': 'raut-traders-admin-lab/1.0',
        'X-GitHub-Api-Version': '2022-11-28',
      },
      body: JSON.stringify({ ref: 'main' }),
    },
  )
  if (!ghRes.ok) {
    await audit(c.env.DB, c.get('admin').username, 'lab.backup_email.fail', `HTTP ${ghRes.status}`)
    throw new HttpError(502, `GitHub could not start the backup workflow (HTTP ${ghRes.status}). Check GITHUB_DISPATCH_TOKEN permissions.`)
  }
  await audit(c.env.DB, c.get('admin').username, 'lab.backup_email', 'triggered daily-backup.yml')
  return c.json({ ok: true, workflowUrl: BACKUP_WORKFLOW_URL })
})

// ───────────── backup / restore ─────────────
adminRoutes.get('/backup', async (c) => {
  const payload = await buildBackupPayload(c.env.DB)
  await audit(c.env.DB, c.get('admin').username, 'backup.download', `${payload.orders.length} orders`)
  return c.json(payload)
})

// Paginated read-only image export so the admin Download Backup button can bundle all images into a ZIP without hitting /uploads rate limits.
adminRoutes.get('/backup/images', async (c) => {
  const rawOffset = Number(c.req.query('offset') ?? '0')
  const rawLimit = Number(c.req.query('limit') ?? '25')
  const offset = Number.isFinite(rawOffset) && rawOffset >= 0 ? Math.floor(rawOffset) : 0
  const limit = Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.min(40, Math.floor(rawLimit)) : 25
  const page = await listImagesBatch(c.env.DB, offset, limit)
  return c.json(page)
})

adminRoutes.post('/restore', async (c) => {
  const b = await bodyOf(c)
  if (b.app !== 'raut-traders') throw new HttpError(400, 'This file is not a backup from this site.')
  // Everything is checked BEFORE anything is changed, so a bad file cannot leave a half-restored shop.
  const catalogue = cleanCatalogue(b)
  const shops = cleanImportShops(b.shops)
  const orders = cleanImportOrders(b.orders)
  const refs = await externalizeImages(c.env.DB, [...catalogue.products.map((p) => p.image), ...catalogue.brands.map((x) => x.logo), ...catalogue.slides.map((s) => s.image)])
  let i = 0
  for (const p of catalogue.products) p.image = refs[i++]
  for (const x of catalogue.brands) x.logo = refs[i++]
  for (const s of catalogue.slides) s.image = refs[i++]
  await writeCatalogue(c.env.DB, catalogue)
  if (shops.length > 0) await importShops(c.env.DB, shops)
  if (Array.isArray(b.orders)) {
    await wipeOrders(c.env.DB) // a restore replaces the ledger with the backup's
    await importOrders(c.env.DB, orders)
  }
  purgePublicCache(c)
  await audit(c.env.DB, c.get('admin').username, 'backup.restore', `${catalogue.products.length} products, ${orders.length} orders`)
  return c.json({ ok: true })
})
