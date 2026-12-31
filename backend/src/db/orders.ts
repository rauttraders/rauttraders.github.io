import { HttpError } from '../lib/http'

/** The order ledger: what was ordered, optional customer contact details, and the calculated total. */
export interface OrderCustomerDTO { name?: string; shopName?: string; phone?: string; email?: string }
export interface OrderItemDTO { id: string; name: string; company: string; categoryId: string; size: string; price: number; qty: number }
export interface OrderDTO { id: string; createdAt: string; items: OrderItemDTO[]; total: number; customer?: OrderCustomerDTO; shopId?: string; sample?: boolean }

const ORDER_ID = "'RT-' || (SELECT value FROM counters WHERE name = 'order')"

/**
 * Places an order. Prices come from the products table, never from the browser. The counter bump, the order row and
 * its lines go in ONE atomic batch, so order numbers never repeat even if two shops order at the same moment.
 */
export interface Idempotency { key: string; fingerprint: string }
export interface PlacedOrder { id: string; total: number; createdAt: string; items: OrderItemDTO[] }

type OrderRow = { id: string; created_at: string; total: number; sample: number; customer_name?: string; customer_shop_name?: string; customer_phone?: string; customer_email?: string; shop_id?: string | null }
type OrderItemRow = { order_id: string; product_id: string; name: string; company: string; category_id: string; size: string; price: number; qty: number }

function hydrateOrders(orderRows: OrderRow[], itemRows: OrderItemRow[]): OrderDTO[] {
  const lines = new Map<string, OrderItemDTO[]>()
  for (const r of itemRows) {
    const list = lines.get(r.order_id) ?? []
    list.push({ id: r.product_id, name: r.name, company: r.company, categoryId: r.category_id, size: r.size, price: r.price, qty: r.qty })
    lines.set(r.order_id, list)
  }
  return orderRows.map((o) => {
    const customer: OrderCustomerDTO | undefined =
      o.customer_name || o.customer_shop_name || o.customer_phone || o.customer_email
        ? {
            ...(o.customer_name ? { name: o.customer_name } : {}),
            ...(o.customer_shop_name ? { shopName: o.customer_shop_name } : {}),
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
      ...(o.shop_id ? { shopId: o.shop_id } : {}),
      ...(o.sample ? { sample: true } : {}),
    }
  })
}

/** The order that an Idempotency-Key already produced, if any (with its stored line items). */
export async function findIdempotent(db: D1Database, key: string): Promise<(PlacedOrder & { fingerprint: string }) | null> {
  const head = await db
    .prepare('SELECT i.order_id AS id, i.fingerprint, o.total, o.created_at AS createdAt FROM idempotency i JOIN orders o ON o.id = i.order_id WHERE i.key = ?1')
    .bind(key)
    .first<{ id: string; fingerprint: string; total: number; createdAt: string }>()
  if (!head) return null
  const itemRes = await db
    .prepare('SELECT product_id, name, company, category_id, size, price, qty FROM order_items WHERE order_id = ?1')
    .bind(head.id)
    .all<{ product_id: string; name: string; company: string; category_id: string; size: string; price: number; qty: number }>()
  const items: OrderItemDTO[] = itemRes.results.map((r) => ({
    id: r.product_id,
    name: r.name,
    company: r.company,
    categoryId: r.category_id,
    size: r.size,
    price: r.price,
    qty: r.qty,
  }))
  return { ...head, items }
}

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
  // Compute exact subtotal in integer paise (immune to binary float drift) and round only the grand total HALF_UP (>= 0.50 -> next rupee).
  const subtotalPaise = items.reduce((s, i) => s + Math.round((i.price + Number.EPSILON) * 100) * i.qty, 0)
  const total = Math.floor(subtotalPaise / 100) + (subtotalPaise % 100 >= 50 ? 1 : 0)
  const dtoItems: OrderItemDTO[] = items.map((i) => ({
    id: i.productId,
    name: i.name,
    company: i.company,
    categoryId: i.categoryId,
    size: i.size,
    price: i.price,
    qty: i.qty,
  }))

  const statements = [
    db.prepare("UPDATE counters SET value = value + 1 WHERE name = 'order'"),
    db
      .prepare(`INSERT INTO orders (id, total, customer_name, customer_shop_name, customer_phone, customer_email) VALUES (${ORDER_ID}, ?1, ?2, ?3, ?4, ?5)`)
      .bind(total, customer?.name ?? '', customer?.shopName ?? '', customer?.phone ?? '', customer?.email ?? ''),
    db
      .prepare(
        `INSERT INTO order_items (order_id, product_id, name, company, category_id, size, price, qty)
         SELECT ${ORDER_ID}, json_extract(value,'$.productId'), json_extract(value,'$.name'), json_extract(value,'$.company'), json_extract(value,'$.categoryId'),
                json_extract(value,'$.size'), json_extract(value,'$.price'), json_extract(value,'$.qty')
         FROM json_each(?1)`,
      )
      .bind(JSON.stringify(items)),
  ]
  // The key is saved in the SAME atomic batch as the order. If two copies of one order arrive together, only one batch
  // can win (the key is unique); the other is rolled back completely and simply returns the winner's order.
  if (idem) statements.push(db.prepare(`INSERT INTO idempotency (key, order_id, fingerprint, created_at) VALUES (?1, ${ORDER_ID}, ?2, ?3)`).bind(idem.key, idem.fingerprint, Date.now()))
  statements.push(db.prepare(`SELECT id, created_at FROM orders WHERE id = ${ORDER_ID}`))

  let res: D1Result[]
  try {
    res = await db.batch(statements)
  } catch (e) {
    const prior = idem ? await findIdempotent(db, idem.key) : null
    if (prior) return { id: prior.id, total: prior.total, createdAt: prior.createdAt, items: prior.items, replayed: { fingerprint: prior.fingerprint } }
    throw e
  }
  const row = res[res.length - 1].results[0] as { id: string; created_at: string }
  return { id: row.id, total, createdAt: row.created_at, items: dtoItems }
}

/**
 * Admin-only order placement: supports optional per-line unit price overrides without modifying the products table.
 * Public customer orders MUST continue using placeOrder() so they are always priced from the catalogue.
 */
export async function placeAdminOrder(
  db: D1Database,
  lines: { id: string; qty: number; price?: number }[],
  customer?: OrderCustomerDTO,
  shopId?: string | null,
): Promise<PlacedOrder & { overrideCount: number; shopId?: string }> {
  const ids = lines.map((l) => l.id)
  const found = await db
    .prepare('SELECT id, name, company, category_id, size, price FROM products WHERE active = 1 AND id IN (SELECT value FROM json_each(?1))')
    .bind(JSON.stringify(ids))
    .all<{ id: string; name: string; company: string; category_id: string; size: string; price: number }>()
  const byId = new Map(found.results.map((p) => [p.id, p]))
  let overrideCount = 0
  const items = lines.map((l) => {
    const p = byId.get(l.id)
    if (!p) throw new HttpError(409, 'A product in your order is no longer available. Please refresh and try again.')
    const unitPrice = l.price !== undefined ? l.price : p.price
    if (l.price !== undefined && Math.round((l.price + Number.EPSILON) * 100) !== Math.round((p.price + Number.EPSILON) * 100)) {
      overrideCount++
    }
    return { orderId: '', productId: p.id, name: p.name, company: p.company, categoryId: p.category_id, size: p.size, price: unitPrice, qty: l.qty }
  })
  // Exact integer paise subtotal; round only the final grand total HALF_UP (>= 0.50 -> next rupee).
  const subtotalPaise = items.reduce((s, i) => s + Math.round((i.price + Number.EPSILON) * 100) * i.qty, 0)
  const total = Math.floor(subtotalPaise / 100) + (subtotalPaise % 100 >= 50 ? 1 : 0)
  const dtoItems: OrderItemDTO[] = items.map((i) => ({
    id: i.productId,
    name: i.name,
    company: i.company,
    categoryId: i.categoryId,
    size: i.size,
    price: i.price,
    qty: i.qty,
  }))

  const res = await db.batch([
    db.prepare("UPDATE counters SET value = value + 1 WHERE name = 'order'"),
    db
      .prepare(`INSERT INTO orders (id, total, customer_name, customer_shop_name, customer_phone, customer_email, shop_id) VALUES (${ORDER_ID}, ?1, ?2, ?3, ?4, ?5, ?6)`)
      .bind(total, customer?.name ?? '', customer?.shopName ?? '', customer?.phone ?? '', customer?.email ?? '', shopId ?? null),
    db
      .prepare(
        `INSERT INTO order_items (order_id, product_id, name, company, category_id, size, price, qty)
         SELECT ${ORDER_ID}, json_extract(value,'$.productId'), json_extract(value,'$.name'), json_extract(value,'$.company'), json_extract(value,'$.categoryId'),
                json_extract(value,'$.size'), json_extract(value,'$.price'), json_extract(value,'$.qty')
         FROM json_each(?1)`,
      )
      .bind(JSON.stringify(items)),
    db.prepare(`SELECT id, created_at FROM orders WHERE id = ${ORDER_ID}`),
  ])
  const row = res[res.length - 1].results[0] as { id: string; created_at: string }
  return { id: row.id, total, createdAt: row.created_at, items: dtoItems, overrideCount, ...(shopId ? { shopId } : {}) }
}

export async function listOrders(db: D1Database, limit = 2000): Promise<OrderDTO[]> {
  // Fetch order headers first, then fetch items strictly for those ids (avoids double-scanning orders).
  const orders = await db
    .prepare('SELECT id, created_at, total, sample, customer_name, customer_shop_name, customer_phone, customer_email, shop_id FROM orders ORDER BY created_at DESC, id DESC LIMIT ?1')
    .bind(limit)
    .all<OrderRow>()
  if (orders.results.length === 0) return []
  const ids = orders.results.map((o) => o.id)
  const items = await db
    .prepare('SELECT order_id, product_id, name, company, category_id, size, price, qty FROM order_items WHERE order_id IN (SELECT value FROM json_each(?1))')
    .bind(JSON.stringify(ids))
    .all<OrderItemRow>()
  return hydrateOrders(orders.results, items.results)
}

export async function deleteOrder(db: D1Database, id: string): Promise<void> {
  await db.batch([db.prepare('DELETE FROM idempotency WHERE order_id = ?1').bind(id), db.prepare('DELETE FROM order_items WHERE order_id = ?1').bind(id), db.prepare('DELETE FROM orders WHERE id = ?1').bind(id)])
}

/**
 * Updates a single line item's unit price on an already placed order and recalculates ONLY that order's grand total
 * using exact integer-paise HALF_UP rounding. Never touches products, shop_id, customer fields, created_at, or qty.
 */
export async function updateOrderItemPrice(
  db: D1Database,
  orderId: string,
  productId: string,
  newPrice: number,
): Promise<{ order: OrderDTO; oldPrice: number; newPrice: number }> {
  const orderRow = await db
    .prepare('SELECT id, created_at, total, sample, customer_name, customer_shop_name, customer_phone, customer_email, shop_id FROM orders WHERE id = ?1')
    .bind(orderId)
    .first<OrderRow>()
  if (!orderRow) throw new HttpError(404, 'Order not found.')

  const itemsRes = await db
    .prepare('SELECT order_id, product_id, name, company, category_id, size, price, qty FROM order_items WHERE order_id = ?1')
    .bind(orderId)
    .all<OrderItemRow>()
  const target = itemsRes.results.find((r) => r.product_id === productId)
  if (!target) throw new HttpError(404, 'Product not found in this order.')

  const oldPrice = target.price
  const updatedRows = itemsRes.results.map((r) => (r.product_id === productId ? { ...r, price: newPrice } : r))
  const subtotalPaise = updatedRows.reduce((s, i) => s + Math.round((i.price + Number.EPSILON) * 100) * i.qty, 0)
  const newTotal = Math.floor(subtotalPaise / 100) + (subtotalPaise % 100 >= 50 ? 1 : 0)

  await db.batch([
    db.prepare('UPDATE order_items SET price = ?1 WHERE order_id = ?2 AND product_id = ?3').bind(newPrice, orderId, productId),
    db.prepare('UPDATE orders SET total = ?1 WHERE id = ?2').bind(newTotal, orderId),
  ])

  const [hydrated] = hydrateOrders([{ ...orderRow, total: newTotal }], updatedRows)
  return { order: hydrated, oldPrice, newPrice }
}

/**
 * Updates a single line item's quantity (1..999) on an already placed order and recalculates ONLY that order's grand total
 * using exact integer-paise HALF_UP rounding. Never touches products, unit prices, shop_id, customer fields, or created_at.
 */
export async function updateOrderItemQty(
  db: D1Database,
  orderId: string,
  productId: string,
  newQty: number,
): Promise<{ order: OrderDTO; oldQty: number; newQty: number }> {
  const orderRow = await db
    .prepare('SELECT id, created_at, total, sample, customer_name, customer_shop_name, customer_phone, customer_email, shop_id FROM orders WHERE id = ?1')
    .bind(orderId)
    .first<OrderRow>()
  if (!orderRow) throw new HttpError(404, 'Order not found.')

  const itemsRes = await db
    .prepare('SELECT order_id, product_id, name, company, category_id, size, price, qty FROM order_items WHERE order_id = ?1')
    .bind(orderId)
    .all<OrderItemRow>()
  const target = itemsRes.results.find((r) => r.product_id === productId)
  if (!target) throw new HttpError(404, 'Product not found in this order.')

  const oldQty = target.qty
  const updatedRows = itemsRes.results.map((r) => (r.product_id === productId ? { ...r, qty: newQty } : r))
  const subtotalPaise = updatedRows.reduce((s, i) => s + Math.round((i.price + Number.EPSILON) * 100) * i.qty, 0)
  const newTotal = Math.floor(subtotalPaise / 100) + (subtotalPaise % 100 >= 50 ? 1 : 0)

  await db.batch([
    db.prepare('UPDATE order_items SET qty = ?1 WHERE order_id = ?2 AND product_id = ?3').bind(newQty, orderId, productId),
    db.prepare('UPDATE orders SET total = ?1 WHERE id = ?2').bind(newTotal, orderId),
  ])

  const [hydrated] = hydrateOrders([{ ...orderRow, total: newTotal }], updatedRows)
  return { order: hydrated, oldQty, newQty }
}

/**
 * Deletes real (non-sample) orders older than `cutoffIso` cleanly with their items and idempotency rows.
 */
export async function deleteOrdersOlderThan(db: D1Database, cutoffIso: string): Promise<number> {
  const [, , delOrders] = await db.batch([
    db.prepare('DELETE FROM idempotency WHERE order_id IN (SELECT id FROM orders WHERE sample = 0 AND created_at < ?1)').bind(cutoffIso),
    db.prepare('DELETE FROM order_items WHERE order_id IN (SELECT id FROM orders WHERE sample = 0 AND created_at < ?1)').bind(cutoffIso),
    db.prepare('DELETE FROM orders WHERE sample = 0 AND created_at < ?1').bind(cutoffIso),
  ])
  return delOrders.meta?.changes ?? 0
}

/**
 * Phase-3: Returns orders created at or after `since` (ISO timestamp), ordered ascending, capped at `limit`.
 * Reads ~1 index row when nothing is new; uses `>=` so orders sharing a timestamp boundary are never skipped.
 */
export async function listOrdersSince(db: D1Database, since: string, limit = 200): Promise<OrderDTO[]> {
  const orders = await db
    .prepare('SELECT id, created_at, total, sample, customer_name, customer_shop_name, customer_phone, customer_email, shop_id FROM orders WHERE created_at >= ?1 ORDER BY created_at ASC, id ASC LIMIT ?2')
    .bind(since, limit)
    .all<OrderRow>()
  if (orders.results.length === 0) return []
  const ids = orders.results.map((o) => o.id)
  const items = await db
    .prepare('SELECT order_id, product_id, name, company, category_id, size, price, qty FROM order_items WHERE order_id IN (SELECT value FROM json_each(?1))')
    .bind(JSON.stringify(ids))
    .all<OrderItemRow>()
  return hydrateOrders(orders.results, items.results)
}

export async function clearSampleOrders(db: D1Database): Promise<void> {
  await db.batch([
    db.prepare('DELETE FROM order_items WHERE order_id IN (SELECT id FROM orders WHERE sample = 1)'),
    db.prepare('DELETE FROM orders WHERE sample = 1'),
  ])
}

export interface ImportOrder { id?: string; createdAt: string; items: OrderItemDTO[]; sample?: boolean; customer?: OrderCustomerDTO; shopId?: string }

const LINES_PER_CHUNK = 4000 // keeps each JSON parameter well under D1's ~2 MB limit

/** Removes every order (used by "restore", which replaces the ledger with the backup's). */
export async function wipeOrders(db: D1Database): Promise<void> {
  await db.batch([db.prepare('DELETE FROM idempotency'), db.prepare('DELETE FROM order_items'), db.prepare('DELETE FROM orders')])
}

/**
 * Bulk-inserts orders (demo data or a restored backup). Ids are kept when valid, otherwise numbered from the counter.
 * Large lists are split into chunks of ~4 000 lines, one database batch each, so nothing is cut off and no single
 * request exceeds the database's limits. The caller has already capped the total (see cleanImportOrders).
 */
export async function importOrders(db: D1Database, list: ImportOrder[]): Promise<void> {
  if (!list.length) return
  let next = (await db.prepare("SELECT value FROM counters WHERE name = 'order'").first<{ value: number }>())?.value ?? 1000
  const seen = new Set<string>()
  const prepared = list.map((o) => {
    let id = o.id && /^RT-\d+$/.test(o.id) ? o.id : ''
    if (!id || seen.has(id)) id = `RT-${++next}`
    seen.add(id)
    // Phase-5: carry customer details (and optional shopId classification) through restore so nothing is lost.
    return { id, createdAt: o.createdAt, sample: o.sample ? 1 : 0, lines: o.items.filter((i) => i.id && i.qty >= 1), customer: o.customer, shopId: o.shopId ?? null }
  })
  const maxId = Math.max(next, ...prepared.map((o) => Number(o.id.slice(3))))

  let chunk: typeof prepared = []
  let lines = 0
  const flush = async (last: boolean) => {
    if (!chunk.length) return
    // Phase-5: include customer_name/shop_name/phone/email and nullable shop_id (only if the shop exists) in the INSERT.
    // Compute exact integer-paise HALF_UP total (matching placeOrder / placeAdminOrder) so restored bills never store unrounded floats.
    const orders = chunk.map((o) => {
      const subtotalPaise = o.lines.reduce((s, i) => s + Math.round((i.price + Number.EPSILON) * 100) * i.qty, 0)
      const total = Math.floor(subtotalPaise / 100) + (subtotalPaise % 100 >= 50 ? 1 : 0)
      return { id: o.id, createdAt: o.createdAt, total, sample: o.sample, customerName: o.customer?.name ?? '', customerShopName: o.customer?.shopName ?? '', customerPhone: o.customer?.phone ?? '', customerEmail: o.customer?.email ?? '', shopId: o.shopId }
    })
    const items = chunk.flatMap((o) => o.lines.map((i) => ({ orderId: o.id, productId: i.id, name: i.name, company: i.company, categoryId: i.categoryId, size: i.size, price: i.price, qty: Math.min(999, Math.floor(i.qty)) })))
    const idsJson = JSON.stringify(orders.map((o) => o.id))
    await db.batch([
      db.prepare("DELETE FROM order_items WHERE order_id IN (SELECT value FROM json_each(?1))").bind(idsJson),
      db
        .prepare(
          `INSERT OR REPLACE INTO orders (id, created_at, total, sample, customer_name, customer_shop_name, customer_phone, customer_email, shop_id)
           SELECT json_extract(value,'$.id'), json_extract(value,'$.createdAt'), json_extract(value,'$.total'), json_extract(value,'$.sample'),
                  json_extract(value,'$.customerName'), COALESCE(json_extract(value,'$.customerShopName'), ''), json_extract(value,'$.customerPhone'), json_extract(value,'$.customerEmail'),
                  CASE WHEN json_extract(value,'$.shopId') IS NOT NULL AND EXISTS(SELECT 1 FROM shops WHERE id = json_extract(value,'$.shopId')) THEN json_extract(value,'$.shopId') ELSE NULL END
             FROM json_each(?1)`,
        )
        .bind(JSON.stringify(orders)),
      db
        .prepare(
          `INSERT OR REPLACE INTO order_items (order_id, product_id, name, company, category_id, size, price, qty)
           SELECT json_extract(value,'$.orderId'), json_extract(value,'$.productId'), json_extract(value,'$.name'), json_extract(value,'$.company'),
                  json_extract(value,'$.categoryId'), json_extract(value,'$.size'), json_extract(value,'$.price'), json_extract(value,'$.qty') FROM json_each(?1)`,
        )
        .bind(JSON.stringify(items)),
      db.prepare("UPDATE counters SET value = MAX(value, ?1) WHERE name = 'order'").bind(last ? maxId : next),
    ])
    chunk = []
    lines = 0
  }
  for (const o of prepared) {
    if (lines + o.lines.length > LINES_PER_CHUNK && chunk.length) await flush(false)
    chunk.push(o)
    lines += o.lines.length
  }
  await flush(true)
}
