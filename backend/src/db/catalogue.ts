import { HttpError } from '../lib/http'

/** Catalogue + site settings. Writes replace whole tables with a handful of statements (JSON → rows with json_each), well inside D1's free per-request query limit. */

export interface ProductDTO {
  id: string
  name: string
  company: string
  categoryId: string
  description: string
  size: string
  price: number
  mrp?: number
  image: string
  isLogo?: boolean
  active: boolean
}
export interface CategoryDTO { id: string; name: string }
export interface BrandDTO { id: string; name: string; logo: string }
export interface SlideDTO { id: string; title: string; image: string; scale: number }

export interface Catalogue {
  products: ProductDTO[]
  categories: CategoryDTO[]
  brands: BrandDTO[]
  slides: SlideDTO[]
  settings: unknown | null
}

interface ProductRow { id: string; name: string; company: string; category_id: string; description: string; size: string; price: number; mrp: number | null; image: string; is_logo: number; active: number }

export async function readCatalogue(db: D1Database, onlyActive: boolean): Promise<Catalogue & { seeded: boolean; version: number }> {
  const [products, categories, brands, slides, settings, seeded, version] = await db.batch([
    db.prepare(`SELECT * FROM products ${onlyActive ? 'WHERE active = 1' : ''} ORDER BY sort`),
    db.prepare('SELECT id, name FROM categories ORDER BY sort'),
    db.prepare('SELECT id, name, logo FROM brands ORDER BY sort'),
    db.prepare('SELECT id, title, image, scale FROM slides ORDER BY sort'),
    db.prepare("SELECT value FROM settings WHERE key = 'site'"),
    db.prepare("SELECT value FROM meta WHERE key = 'seeded'"),
    db.prepare("SELECT value FROM meta WHERE key = 'catalogue_version'"),
  ])
  const site = (settings.results[0] as { value: string } | undefined)?.value
  return {
    seeded: seeded.results.length > 0,
    version: Number((version.results[0] as { value: string } | undefined)?.value ?? 1) || 1,
    products: (products.results as unknown as ProductRow[]).map((p) => ({
      id: p.id, name: p.name, company: p.company, categoryId: p.category_id, description: p.description, size: p.size, price: p.price,
      ...(p.mrp ? { mrp: p.mrp } : {}), image: p.image, ...(p.is_logo ? { isLogo: true } : {}), active: !!p.active,
    })),
    categories: categories.results as unknown as CategoryDTO[],
    brands: brands.results as unknown as BrandDTO[],
    slides: slides.results as unknown as SlideDTO[],
    settings: site ? JSON.parse(site) : null,
  }
}

/** D1 refuses a single value over ~2 MB; fail with a clear message instead of a crash. */
const json = (v: unknown, what: string): string => {
  const s = JSON.stringify(v)
  if (s.length > 1_900_000) throw new HttpError(413, `The ${what} are too large to save in one go.`)
  return s
}

/**
 * Diffs and updates the catalogue in one atomic batch. Input must already be sanitised (see lib/clean.ts).
 * Note: inserting or removing an item at the top shifts `sort` for every row after it, so appending is cheaper than reordering.
 */
export async function writeCatalogue(db: D1Database, c: Catalogue, expectedVersion?: number): Promise<number> {
  const rows = c.products.map((p, sort) => ({ ...p, isLogo: p.isLogo ? 1 : 0, active: p.active ? 1 : 0, mrp: p.mrp ?? null, sort }))
  const catRows = c.categories.map((x, sort) => ({ id: x.id, name: x.name, sort }))
  const brandRows = c.brands.map((x, sort) => ({ id: x.id, name: x.name, logo: x.logo, sort }))
  const slideRows = c.slides.map((x, sort) => ({ id: x.id, title: x.title, image: x.image, scale: x.scale, sort }))

  // Read existing state first so we only write changed rows (reads are 50x cheaper than writes on D1 free).
  const [existProd, existCat, existBrand, existSlide, existSite, existMeta] = await db.batch([
    db.prepare('SELECT id, name, company, category_id, description, size, price, mrp, image, is_logo, active, sort FROM products ORDER BY sort'),
    db.prepare('SELECT id, name, sort FROM categories ORDER BY sort'),
    db.prepare('SELECT id, name, logo, sort FROM brands ORDER BY sort'),
    db.prepare('SELECT id, title, image, scale, sort FROM slides ORDER BY sort'),
    db.prepare("SELECT value FROM settings WHERE key = 'site'"),
    db.prepare("SELECT key, value FROM meta WHERE key IN ('seeded', 'catalogue_version')"),
  ])

  const metaMap = new Map((existMeta.results as { key: string; value: string }[]).map((m) => [m.key, m.value]))
  const currentVersion = Number(metaMap.get('catalogue_version') ?? 1) || 1
  const alreadySeeded = metaMap.get('seeded') === '1'

  const diffStmts: D1PreparedStatement[] = []

  // Products diff
  type PRow = { id: string; name: string; company: string; category_id: string; description: string; size: string; price: number; mrp: number | null; image: string; is_logo: number; active: number; sort: number }
  const existProdMap = new Map((existProd.results as PRow[]).map((p) => [p.id, p]))
  const incomingProdIds = new Set(rows.map((r) => r.id))
  const delProds = [...existProdMap.keys()].filter((id) => !incomingProdIds.has(id))
  if (delProds.length > 0) {
    diffStmts.push(db.prepare('DELETE FROM products WHERE id IN (SELECT value FROM json_each(?1))').bind(JSON.stringify(delProds)))
  }
  const upsertProds = rows.filter((r) => {
    const e = existProdMap.get(r.id)
    if (!e) return true
    return e.name !== r.name || e.company !== r.company || e.category_id !== r.categoryId ||
      e.description !== r.description || e.size !== r.size || e.price !== r.price ||
      (e.mrp ?? null) !== (r.mrp ?? null) || e.image !== r.image ||
      (e.is_logo ? 1 : 0) !== r.isLogo || (e.active ? 1 : 0) !== r.active || e.sort !== r.sort
  })
  if (upsertProds.length > 0) {
    diffStmts.push(
      db.prepare(
        `INSERT INTO products (id, name, company, category_id, description, size, price, mrp, image, is_logo, active, sort)
         SELECT json_extract(value,'$.id'), json_extract(value,'$.name'), json_extract(value,'$.company'), json_extract(value,'$.categoryId'),
                json_extract(value,'$.description'), json_extract(value,'$.size'), json_extract(value,'$.price'), json_extract(value,'$.mrp'),
                json_extract(value,'$.image'), json_extract(value,'$.isLogo'), json_extract(value,'$.active'), json_extract(value,'$.sort')
         FROM json_each(?1)
         WHERE true
         ON CONFLICT(id) DO UPDATE SET name=excluded.name, company=excluded.company, category_id=excluded.category_id,
           description=excluded.description, size=excluded.size, price=excluded.price, mrp=excluded.mrp, image=excluded.image,
           is_logo=excluded.is_logo, active=excluded.active, sort=excluded.sort`,
      ).bind(json(upsertProds, 'products')),
    )
  }

  // Categories diff
  type CRow = { id: string; name: string; sort: number }
  const existCatMap = new Map((existCat.results as CRow[]).map((x) => [x.id, x]))
  const incomingCatIds = new Set(catRows.map((x) => x.id))
  const delCats = [...existCatMap.keys()].filter((id) => !incomingCatIds.has(id))
  if (delCats.length > 0) {
    diffStmts.push(db.prepare('DELETE FROM categories WHERE id IN (SELECT value FROM json_each(?1))').bind(JSON.stringify(delCats)))
  }
  const upsertCats = catRows.filter((r) => {
    const e = existCatMap.get(r.id)
    return !e || e.name !== r.name || e.sort !== r.sort
  })
  if (upsertCats.length > 0) {
    diffStmts.push(
      db.prepare(
        `INSERT INTO categories (id, name, sort)
         SELECT json_extract(value,'$.id'), json_extract(value,'$.name'), json_extract(value,'$.sort')
         FROM json_each(?1)
         WHERE true
         ON CONFLICT(id) DO UPDATE SET name=excluded.name, sort=excluded.sort`,
      ).bind(json(upsertCats, 'categories')),
    )
  }

  // Brands diff
  type BRow = { id: string; name: string; logo: string; sort: number }
  const existBrandMap = new Map((existBrand.results as BRow[]).map((x) => [x.id, x]))
  const incomingBrandIds = new Set(brandRows.map((x) => x.id))
  const delBrands = [...existBrandMap.keys()].filter((id) => !incomingBrandIds.has(id))
  if (delBrands.length > 0) {
    diffStmts.push(db.prepare('DELETE FROM brands WHERE id IN (SELECT value FROM json_each(?1))').bind(JSON.stringify(delBrands)))
  }
  const upsertBrands = brandRows.filter((r) => {
    const e = existBrandMap.get(r.id)
    return !e || e.name !== r.name || e.logo !== r.logo || e.sort !== r.sort
  })
  if (upsertBrands.length > 0) {
    diffStmts.push(
      db.prepare(
        `INSERT INTO brands (id, name, logo, sort)
         SELECT json_extract(value,'$.id'), json_extract(value,'$.name'), json_extract(value,'$.logo'), json_extract(value,'$.sort')
         FROM json_each(?1)
         WHERE true
         ON CONFLICT(id) DO UPDATE SET name=excluded.name, logo=excluded.logo, sort=excluded.sort`,
      ).bind(json(upsertBrands, 'brands')),
    )
  }

  // Slides diff
  type SRow = { id: string; title: string; image: string; scale: number; sort: number }
  const existSlideMap = new Map((existSlide.results as SRow[]).map((x) => [x.id, x]))
  const incomingSlideIds = new Set(slideRows.map((x) => x.id))
  const delSlides = [...existSlideMap.keys()].filter((id) => !incomingSlideIds.has(id))
  if (delSlides.length > 0) {
    diffStmts.push(db.prepare('DELETE FROM slides WHERE id IN (SELECT value FROM json_each(?1))').bind(JSON.stringify(delSlides)))
  }
  const upsertSlides = slideRows.filter((r) => {
    const e = existSlideMap.get(r.id)
    return !e || e.title !== r.title || e.image !== r.image || e.scale !== r.scale || e.sort !== r.sort
  })
  if (upsertSlides.length > 0) {
    diffStmts.push(
      db.prepare(
        `INSERT INTO slides (id, title, image, scale, sort)
         SELECT json_extract(value,'$.id'), json_extract(value,'$.title'), json_extract(value,'$.image'), json_extract(value,'$.scale'), json_extract(value,'$.sort')
         FROM json_each(?1)
         WHERE true
         ON CONFLICT(id) DO UPDATE SET title=excluded.title, image=excluded.image, scale=excluded.scale, sort=excluded.sort`,
      ).bind(json(upsertSlides, 'slides')),
    )
  }

  // Settings diff
  const newSiteJson = c.settings ? JSON.stringify(c.settings) : null
  const oldSiteJson = (existSite.results[0] as { value: string } | undefined)?.value ?? null
  if (newSiteJson && newSiteJson !== oldSiteJson) {
    diffStmts.push(db.prepare("INSERT INTO settings (key, value, updated_at) VALUES ('site', ?1, datetime('now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at").bind(newSiteJson))
  }

  // Check optimistic version before deciding whether to return no-op.
  if (expectedVersion !== undefined && currentVersion !== expectedVersion) {
    throw new HttpError(409, 'The shop was changed by someone else (or in another tab) since you opened it. Reload the page to get their changes, then make your edit again.')
  }

  // Nothing changed and already seeded -> zero DB writes, version stays unchanged.
  if (diffStmts.length === 0 && alreadySeeded) {
    return currentVersion
  }

  const stmts: D1PreparedStatement[] = []
  // Optimistic locking guard FIRST in the batch so concurrent saves between our read and write fail atomically.
  if (expectedVersion !== undefined) {
    stmts.push(db.prepare("INSERT INTO meta (key, value) SELECT 'version-guard', NULL WHERE CAST(COALESCE((SELECT value FROM meta WHERE key = 'catalogue_version'), '1') AS INTEGER) != ?1").bind(expectedVersion))
  }
  stmts.push(...diffStmts)
  if (!alreadySeeded) {
    stmts.push(db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('seeded', '1')"))
  }
  if (diffStmts.length > 0) {
    stmts.push(db.prepare("INSERT INTO meta (key, value) VALUES ('catalogue_version', '2') ON CONFLICT(key) DO UPDATE SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT)"))
  }

  if (stmts.length === 0) return currentVersion

  try {
    await db.batch(stmts)
  } catch (e) {
    if (expectedVersion !== undefined && /NOT NULL/i.test(String(e))) throw new HttpError(409, 'The shop was changed by someone else (or in another tab) since you opened it. Reload the page to get their changes, then make your edit again.')
    throw e
  }
  return diffStmts.length > 0 ? currentVersion + 1 : currentVersion
}
