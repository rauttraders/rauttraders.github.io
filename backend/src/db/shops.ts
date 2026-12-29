import { HttpError } from '../lib/http'

export interface ShopDTO {
  id: string
  name: string
  createdAt: string
  orderCount: number
  lastOrderAt: string | null
  totalRevenue: number
}

export interface ShopSummaryRow {
  id: string
  name: string
  created_at: string
  order_count: number
  last_order_at: string | null
  total_revenue: number
}

const slugify = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48)
    .replace(/-$/, '') || 'shop'

/** Lists all saved shops with live order aggregates (count, last order date, total value). */
export async function listShops(db: D1Database): Promise<ShopDTO[]> {
  const res = await db
    .prepare(
      `SELECT s.id,
              s.name,
              s.created_at,
              COUNT(o.id) AS order_count,
              MAX(o.created_at) AS last_order_at,
              COALESCE(SUM(o.total), 0) AS total_revenue
         FROM shops s
         LEFT JOIN orders o ON o.shop_id = s.id
        GROUP BY s.id
        ORDER BY s.name COLLATE NOCASE ASC, s.id ASC`,
    )
    .all<ShopSummaryRow>()
  return res.results.map((r) => ({
    id: r.id,
    name: r.name,
    createdAt: r.created_at,
    orderCount: Number(r.order_count) || 0,
    lastOrderAt: r.last_order_at ?? null,
    totalRevenue: Number(r.total_revenue) || 0,
  }))
}

export async function findShopById(db: D1Database, id: string): Promise<{ id: string; name: string } | null> {
  return (await db.prepare('SELECT id, name FROM shops WHERE id = ?1').bind(id).first<{ id: string; name: string }>()) ?? null
}

/** Creates a new shop with a case-insensitively unique name. */
export async function createShop(db: D1Database, name: string): Promise<ShopDTO> {
  const trimmed = name.trim()
  const dup = await db.prepare('SELECT id FROM shops WHERE name = ?1 COLLATE NOCASE').bind(trimmed).first<{ id: string }>()
  if (dup) throw new HttpError(409, 'A shop with that name already exists.')

  const base = slugify(trimmed)
  let id = base
  for (let i = 2; i < 1000; i++) {
    const taken = await db.prepare('SELECT id FROM shops WHERE id = ?1').bind(id).first<{ id: string }>()
    if (!taken) break
    id = `${base}-${i}`
  }

  try {
    await db.prepare('INSERT INTO shops (id, name) VALUES (?1, ?2)').bind(id, trimmed).run()
  } catch {
    throw new HttpError(409, 'A shop with that name already exists.')
  }
  const row = await db
    .prepare('SELECT id, name, created_at FROM shops WHERE id = ?1')
    .bind(id)
    .first<{ id: string; name: string; created_at: string }>()
  if (!row) throw new HttpError(500, 'Could not save shop.')
  return {
    id: row.id,
    name: row.name,
    createdAt: row.created_at,
    orderCount: 0,
    lastOrderAt: null,
    totalRevenue: 0,
  }
}

/** Renames a shop without touching any order rows or historical customer fields. */
export async function renameShop(db: D1Database, id: string, name: string): Promise<ShopDTO> {
  const existing = await findShopById(db, id)
  if (!existing) throw new HttpError(404, 'Shop not found.')
  const trimmed = name.trim()
  const dup = await db
    .prepare('SELECT id FROM shops WHERE name = ?1 COLLATE NOCASE AND id != ?2')
    .bind(trimmed, id)
    .first<{ id: string }>()
  if (dup) throw new HttpError(409, 'A shop with that name already exists.')

  try {
    await db.prepare('UPDATE shops SET name = ?1 WHERE id = ?2').bind(trimmed, id).run()
  } catch {
    throw new HttpError(409, 'A shop with that name already exists.')
  }
  const row = await db
    .prepare(
      `SELECT s.id,
              s.name,
              s.created_at,
              COUNT(o.id) AS order_count,
              MAX(o.created_at) AS last_order_at,
              COALESCE(SUM(o.total), 0) AS total_revenue
         FROM shops s
         LEFT JOIN orders o ON o.shop_id = s.id
        WHERE s.id = ?1
        GROUP BY s.id`,
    )
    .bind(id)
    .first<ShopSummaryRow>()
  if (!row) throw new HttpError(404, 'Shop not found.')
  return {
    id: row.id,
    name: row.name,
    createdAt: row.created_at,
    orderCount: Number(row.order_count) || 0,
    lastOrderAt: row.last_order_at ?? null,
    totalRevenue: Number(row.total_revenue) || 0,
  }
}

/** Deletes a shop only when no orders are classified under it (protects historical organization). */
export async function deleteShop(db: D1Database, id: string): Promise<void> {
  const existing = await findShopById(db, id)
  if (!existing) throw new HttpError(404, 'Shop not found.')
  const cnt = await db.prepare('SELECT COUNT(*) AS n FROM orders WHERE shop_id = ?1').bind(id).first<{ n: number }>()
  if ((cnt?.n ?? 0) > 0) {
    throw new HttpError(409, 'Move or unassign all orders from this shop before deleting it.')
  }
  await db.prepare('DELETE FROM shops WHERE id = ?1').bind(id).run()
}

/**
 * Updates ONLY the `orders.shop_id` classification column for an order.
 * Historical customer details, items, prices, total, and created_at are NEVER touched.
 */
export async function assignOrderShop(db: D1Database, orderId: string, shopId: string | null): Promise<{ id: string; shopId: string | null; shopName: string | null }> {
  const order = await db.prepare('SELECT id FROM orders WHERE id = ?1').bind(orderId).first<{ id: string }>()
  if (!order) throw new HttpError(404, 'Order not found.')

  let shopName: string | null = null
  if (shopId !== null) {
    const shop = await findShopById(db, shopId)
    if (!shop) throw new HttpError(404, 'Selected shop not found.')
    shopName = shop.name
  }

  await db.prepare('UPDATE orders SET shop_id = ?1 WHERE id = ?2').bind(shopId, orderId).run()
  return { id: orderId, shopId, shopName }
}

/**
 * Bulk-moves multiple existing orders under one shop classification.
 * Updates ONLY `orders.shop_id`; historical customer details, items, prices, totals, and dates stay untouched.
 */
export async function assignOrdersShop(
  db: D1Database,
  orderIds: string[],
  shopId: string | null,
): Promise<{ moved: number; shopId: string | null; shopName: string | null }> {
  let shopName: string | null = null
  if (shopId !== null) {
    const shop = await findShopById(db, shopId)
    if (!shop) throw new HttpError(404, 'Selected shop not found.')
    shopName = shop.name
  }
  const uniqueIds = [...new Set(orderIds)]
  if (uniqueIds.length === 0) return { moved: 0, shopId, shopName }

  const res = await db
    .prepare('UPDATE orders SET shop_id = ?1 WHERE id IN (SELECT value FROM json_each(?2))')
    .bind(shopId, JSON.stringify(uniqueIds))
    .run()
  return { moved: res.meta?.changes ?? 0, shopId, shopName }
}

/** Bulk-restores shops from a backup without disturbing existing data when a backup has no shops list. */
export async function importShops(db: D1Database, list: { id: string; name: string; createdAt?: string }[]): Promise<void> {
  if (!list.length) return
  const payload = JSON.stringify(list)
  await db
    .prepare(
      `INSERT OR IGNORE INTO shops (id, name, created_at)
       SELECT json_extract(value, '$.id'),
              json_extract(value, '$.name'),
              COALESCE(json_extract(value, '$.createdAt'), strftime('%Y-%m-%dT%H:%M:%fZ','now'))
         FROM json_each(?1)`,
    )
    .bind(payload)
    .run()
}
