import { readCatalogue } from '../db/catalogue'
import { listOrders } from '../db/orders'
import { listShops } from '../db/shops'

/**
 * Builds the restore-compatible JSON backup payload (without image BLOBs, admins, sessions, or rate-limit tables).
 * Reused by GET /api/admin/backup (admin download) and GET /api/backup/export (read-only scheduled backup).
 */
export async function buildBackupPayload(db: D1Database) {
  const [catalogue, orders, shops] = await Promise.all([
    readCatalogue(db, false),
    listOrders(db, 100000),
    listShops(db),
  ])
  return {
    app: 'raut-traders' as const,
    exportedAt: new Date().toISOString(),
    products: catalogue.products,
    categories: catalogue.categories,
    brands: catalogue.brands,
    slides: catalogue.slides,
    settings: catalogue.settings,
    shops,
    orders,
  }
}
