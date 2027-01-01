import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useAuth } from '../admin/auth'
import { useToast } from '../components/ui/Toast'
import { defaultSettings } from '../data/company'
import { flushPendingOrdersOnce } from '../hooks/usePendingOrders'
import { upgradeRecentOrder } from '../hooks/useRecentOrders'
import { api } from '../lib/api'
import { buildZipBlob, type ZipEntry } from '../lib/zip'
import { imageFromStored, imageToStored, makeSampleOrders, seedLogoFor, slugify } from './seed'
import type { Brand, Category, Order, OrderCustomerInfo, OrderItem, Product, Settings, Shop, Slide, StoreState } from './types'

/**
 * All shared data lives in the Cloudflare Worker + D1 API (backend/):
 *  - everyone loads the public catalogue from it (/api/public, edge-cached 30 s with stale fallback);
 *  - customers' orders are posted to it (items + optional customer delivery details);
 *  - the signed-in admin loads/edits everything and polls incrementally for new orders.
 * If the server can't be reached, the storefront stays read-only and admin editing is blocked until connected.
 */

function mergeSettings(saved: Partial<Settings> | null | undefined): Settings {
  const d = structuredClone(defaultSettings)
  if (!saved) return d
  return {
    business: { ...d.business, ...saved.business },
    // Older saved settings still say "Sign up"; the second hero button now opens "My order".
    hero: { ...d.hero, ...saved.hero, badges: saved.hero?.badges ?? d.hero.badges, secondaryLabel: !saved.hero?.secondaryLabel || saved.hero.secondaryLabel === 'Sign up' ? d.hero.secondaryLabel : saved.hero.secondaryLabel },
    shop: { ...d.shop, ...saved.shop },
    about: { ...d.about, ...saved.about, highlights: saved.about?.highlights ?? d.about.highlights },
    contact: { ...d.contact, ...saved.contact },
    whatsapp: { ...d.whatsapp, ...saved.whatsapp },
  }
}

interface Catalogue {
  products: Product[]
  categories: Category[]
  brands: Brand[]
  slides: Slide[]
  settings: Settings | null
  /** Version of the shop data; sent back on save so two people (or tabs) cannot silently overwrite each other. */
  version?: number
}

/** Server → app: bundled-asset keys become real URLs; blank brand logos get the shipped one when we have it. */
function fromServer(c: Catalogue): Omit<StoreState, 'orders'> {
  return {
    products: c.products.map((p) => ({ ...p, image: imageFromStored(p.image) })),
    categories: c.categories,
    brands: c.brands.map((b) => ({ ...b, logo: imageFromStored(b.logo) || seedLogoFor(b.name) })),
    slides: c.slides.map((x) => ({ ...x, image: imageFromStored(x.image) })),
    settings: mergeSettings(c.settings),
  }
}

/** App → server: bundled asset URLs become stable keys (they change on every build). */
function toServer(s: Omit<StoreState, 'orders'>): Catalogue {
  return {
    products: s.products.map((p) => ({ ...p, image: imageToStored(p.image) })),
    categories: s.categories,
    brands: s.brands.map((b) => ({ ...b, logo: imageToStored(b.logo) })),
    slides: s.slides.map((x) => ({ ...x, image: imageToStored(x.image) })),
    settings: s.settings,
  }
}

const emptyCatalogue = (): Omit<StoreState, 'orders'> => ({
  products: [],
  categories: [],
  brands: [],
  slides: [],
  settings: mergeSettings(null),
})

export interface NewOrder {
  /** One random key per order attempt, re-sent on a retry, so the server never creates the same order twice. */
  key?: string
  items: Pick<OrderItem, 'id' | 'qty'>[]
  customer?: OrderCustomerInfo
  /** Admin manual order only: optional shop classification id. Ignored by public storefront orders. */
  shopId?: string
}

/** Admin-only order line allowing an optional per-order unit price override. */
export interface AdminOrderLine {
  id: string
  qty: number
  price?: number
}

export interface AdminNewOrder {
  items: AdminOrderLine[]
  customer?: OrderCustomerInfo
  /** Optional shop classification id for automatic order grouping. */
  shopId?: string
}

export interface PlacedOrder {
  id: string
  total: number
  createdAt: string
  items: OrderItem[]
}

interface StoreApi extends StoreState {
  /** Admin-only saved shop names for order classification. */
  shops: Shop[]
  /** False until the first load from the server finishes. */
  ready: boolean
  /** True when the server couldn't be reached (storefront shows cached/sample view; admin editing disabled). */
  offline: boolean
  saving: boolean
  saveError: string
  /** Increments whenever new orders arrive while the admin is signed in. */
  newOrders: { seq: number; orders: Order[] }
  /** Retry initial / offline load from the server. */
  retryLoad: () => Promise<void>
  /** Retry a failed catalogue save. */
  retrySave: () => Promise<void>
  saveProduct: (p: Product) => void
  deleteProduct: (id: string) => void
  saveCategory: (c: Category) => void
  /** Returns false when products still use the category. */
  deleteCategory: (id: string) => boolean
  setSlides: (slides: Slide[]) => void
  /** Rename keeps products in sync. */
  saveBrand: (b: Brand) => void
  /** Returns false when products still use the brand. */
  deleteBrand: (id: string) => boolean
  updateSettings: (s: Settings) => void
  /** Customer: place an order on the server. Prices are re-checked there. */
  placeOrder: (o: NewOrder) => Promise<PlacedOrder>
  /** Admin: manually add a customer order (safety net when D1 was unreachable during WhatsApp checkout). */
  createManualOrder: (o: NewOrder) => Promise<Order>
  /** Admin: place an order with optional per-line unit price adjustments (never modifies catalogue prices). */
  createAdminOrder: (o: AdminNewOrder) => Promise<Order>
  /** Admin: shop classification directory management. */
  refreshShops: () => Promise<void>
  createShop: (name: string) => Promise<Shop>
  renameShop: (id: string, name: string) => Promise<Shop>
  deleteShop: (id: string) => Promise<void>
  /** Admin: move an existing order to a shop classification (updates ONLY orders.shop_id). */
  moveOrderToShop: (orderId: string, shopId: string | null) => Promise<void>
  /** Admin: bulk-move multiple existing orders to a shop classification (updates ONLY orders.shop_id). */
  moveOrdersToShop: (orderIds: string[], shopId: string | null) => Promise<number>
  /** Admin: re-edit a single line item's unit price on an already placed order (recalculates HALF_UP total). */
  updateOrderItemPrice: (orderId: string, productId: string, price: number) => Promise<Order>
  /** Admin: re-edit a single line item's quantity (1..999) on an already placed order (recalculates HALF_UP total). */
  updateOrderItemQty: (orderId: string, productId: string, qty: number) => Promise<Order>
  deleteOrder: (id: string) => void
  /** Manual / periodic delta poll for new orders. */
  refreshOrders: () => Promise<void>
  /** Full reload of the order ledger. */
  refreshAllOrders: () => Promise<void>
  /** Delete non-sample orders older than N months (returns deleted count). */
  deleteOrdersOlderThan: (months: number) => Promise<number>
  loadSampleOrders: () => Promise<void>
  clearSampleOrders: () => Promise<void>
  resetAll: () => void
  /** All catalogue and order data as a JSON string (for backups). */
  exportJson: () => Promise<string>
  /** All uploaded images bundled as a ZIP archive (for full backups alongside the JSON file). */
  exportImagesZip: (onProgress?: (done: number, total: number) => void) => Promise<{ blob: Blob; count: number; totalBytes: number }>
  /** Replace everything from a backup. Returns an error message, or null on success. */
  importJson: (text: string) => Promise<string | null>
}

const Ctx = createContext<StoreApi | null>(null)
const POLL_MS = 30000

export function StoreProvider({ children }: { children: ReactNode }) {
  const { authed } = useAuth()
  const toast = useToast()
  const [cat, setCat] = useState<Omit<StoreState, 'orders'>>(() => ({ products: [], categories: [], brands: [], slides: [], settings: mergeSettings(null) }))
  const [orders, setOrders] = useState<Order[]>([])
  const [shops, setShops] = useState<Shop[]>([])
  const [ready, setReady] = useState(false)
  const [offline, setOffline] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [newOrders, setNewOrders] = useState<{ seq: number; orders: Order[] }>({ seq: 0, orders: [] })
  const dirty = useRef(false)
  const version = useRef<number | undefined>(undefined)
  const known = useRef<Set<string> | null>(null)
  /**
   * Phase-1 guard: set to true only after /admin/state succeeds and version.current is a number.
   * Reset whenever authed changes. mutate() and the autosave effect both check this before writing.
   */
  const loadedOk = useRef(false)
  /** Phase-3: ISO timestamp of the newest order we have; used by the delta poll. */
  const latestOrderTs = useRef<string | null>(null)
  /** Explicit shrink confirmation flag — only set by resetAll(). */
  const confirmShrinkRef = useRef(false)
  /** Serialized autosave state so only one PUT runs at a time. */
  const savingRef = useRef(false)
  const queuedSaveRef = useRef<Omit<StoreState, 'orders'> | null>(null)
  const latestCatRef = useRef(cat)
  latestCatRef.current = cat
  const pendingRetryRan = useRef(false)

  const runLoad = useCallback(async (isAuthed: boolean | null, isAlive: () => boolean) => {
    if (isAuthed === null) return
    dirty.current = false
    loadedOk.current = false
    version.current = undefined
    known.current = null
    latestOrderTs.current = null
    try {
      let pub = await api<Catalogue & { seeded: boolean }>('/public')
      if (!pub.seeded) {
        // First run: initialise the server with an empty catalogue so the admin fills it in.
        await api('/bootstrap', { body: toServer(emptyCatalogue()) }).catch(() => {})
        pub = await api<Catalogue & { seeded: boolean }>('/public')
      }
      if (!isAlive()) return
      if (isAuthed) {
        // Load /admin/state, /admin/orders and /admin/shops independently so a failed fetch never blanks the catalogue.
        const [stateRes, ordersRes, shopsRes] = await Promise.allSettled([
          api<Catalogue>('/admin/state'),
          api<Order[]>('/admin/orders'),
          api<Shop[]>('/admin/shops'),
        ])
        if (!isAlive()) return
        if (stateRes.status === 'rejected') {
          // Keep existing good data if any; do NOT overwrite with emptyCatalogue().
          setOffline(true)
          return
        }
        const data = stateRes.value
        version.current = data.version
        loadedOk.current = typeof data.version === 'number'
        setCat(fromServer(data))
        if (ordersRes.status === 'fulfilled') {
          known.current = new Set(ordersRes.value.map((o) => o.id))
          setOrders(ordersRes.value)
          const newest = ordersRes.value.reduce<string | null>((max, o) => (!max || o.createdAt > max ? o.createdAt : max), null)
          latestOrderTs.current = newest ?? new Date(0).toISOString()
        }
        if (shopsRes.status === 'fulfilled') {
          setShops(shopsRes.value)
        }
      } else {
        setCat(fromServer(pub))
        setOrders([])
        setShops([])
      }
      setOffline(false)
    } catch {
      if (!isAlive()) return
      setOffline(true)
    } finally {
      if (isAlive()) setReady(true)
    }
  }, [])

  // ---- load: public catalogue for visitors, full state for the signed-in admin
  useEffect(() => {
    if (authed === null) return
    let alive = true
    void runLoad(authed, () => alive)
    return () => {
      alive = false
    }
  }, [authed, runLoad])

  const retryLoad = useCallback(async () => {
    await runLoad(authed, () => true)
  }, [authed, runLoad])

  const flushSave = useCallback(
    async (snapshot: Omit<StoreState, 'orders'>) => {
      if (!authed || !loadedOk.current || typeof version.current !== 'number') return
      if (savingRef.current) {
        queuedSaveRef.current = snapshot
        return
      }
      savingRef.current = true
      setSaving(true)
      try {
        const out = await api<Pick<Catalogue, 'products' | 'brands' | 'slides' | 'version'>>('/admin/state', {
          method: 'PUT',
          body: { ...toServer(snapshot), version: version.current, ...(confirmShrinkRef.current ? { confirmShrink: true } : {}) },
        })
        dirty.current = false // only clear after PUT succeeds
        confirmShrinkRef.current = false
        if (out.version) version.current = out.version
        // Uploaded images came back as /uploads URLs; swap them in without triggering another save.
        setCat((c) => ({
          ...c,
          products: out.products.map((p) => ({ ...p, image: imageFromStored(p.image) })),
          brands: out.brands.map((b) => ({ ...b, logo: imageFromStored(b.logo) })),
          slides: out.slides.map((x) => ({ ...x, image: imageFromStored(x.image) })),
        }))
        setSaveError('')
        toast.success('Changes saved to server')
      } catch (e) {
        const msg = (e as Error).message || 'Could not save changes'
        setSaveError(msg)
        toast.error(`Save failed: ${msg}`)
      } finally {
        savingRef.current = false
        setSaving(false)
        const nextSnapshot = queuedSaveRef.current
        queuedSaveRef.current = null
        if (nextSnapshot && dirty.current) {
          void flushSave(nextSnapshot)
        }
      }
    },
    [authed, toast],
  )

  // ---- admin: save catalogue changes (debounced 1500 ms, serialized)
  useEffect(() => {
    if (!authed || !dirty.current || !loadedOk.current || typeof version.current !== 'number') return
    const t = setTimeout(() => {
      void flushSave(cat)
    }, 1500)
    return () => clearTimeout(t)
  }, [cat, authed, flushSave])

  const retrySave = useCallback(async () => {
    await flushSave(latestCatRef.current)
  }, [flushSave])

  const mutate = useCallback((fn: (c: Omit<StoreState, 'orders'>) => Omit<StoreState, 'orders'>) => {
    // Phase-1: block edits until the catalogue is confirmed loaded from the server.
    if (!loadedOk.current) {
      toast.error('Not connected to the server. Reload the page before editing.')
      return
    }
    dirty.current = true
    setCat(fn)
  }, [toast])

  // ---- admin: poll for new orders
  /** Full reload of the order ledger. */
  const refreshAllOrders = useCallback(async () => {
    if (!authed) return
    const list = await api<Order[]>('/admin/orders')
    setOrders(list)
    if (known.current) {
      const fresh = list.filter((o) => !known.current!.has(o.id))
      if (fresh.length) setNewOrders((n) => ({ seq: n.seq + 1, orders: fresh }))
    }
    known.current = new Set(list.map((o) => o.id))
    const newest = list.reduce<string | null>((max, o) => (!max || o.createdAt > max ? o.createdAt : max), null)
    latestOrderTs.current = newest ?? new Date(0).toISOString()
  }, [authed])

  /** Phase-3: delta poll — only fetches orders at or newer than the most-recently-seen timestamp. */
  const refreshOrders = useCallback(async () => {
    if (!authed) return
    try {
      const since = latestOrderTs.current ?? new Date(0).toISOString()
      const fresh = await api<Order[]>(`/admin/orders/since?ts=${encodeURIComponent(since)}`)
      if (fresh.length > 0) {
        setOrders((prev) => {
          // Deduplicate by id because >= can return the boundary order again.
          const byId = new Map(prev.map((o) => [o.id, o]))
          for (const o of fresh) byId.set(o.id, o)
          return [...byId.values()].sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0))
        })
        const reallyNew = known.current ? fresh.filter((o) => !known.current!.has(o.id)) : fresh
        if (reallyNew.length) setNewOrders((n) => ({ seq: n.seq + 1, orders: reallyNew }))
        for (const o of fresh) known.current?.add(o.id)
        const newestTs = fresh.reduce((max, o) => (o.createdAt > max ? o.createdAt : max), since)
        latestOrderTs.current = newestTs
      }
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

  // ---- catalogue actions
  const saveProduct = useCallback(
    (p: Product) =>
      mutate((c) => ({
        ...c,
        brands: c.brands.some((b) => b.name.toLowerCase() === p.company.toLowerCase()) ? c.brands : [...c.brands, { id: slugify(p.company), name: p.company, logo: '' }],
        products: c.products.some((x) => x.id === p.id) ? c.products.map((x) => (x.id === p.id ? p : x)) : [...c.products, p],
      })),
    [mutate],
  )
  const deleteProduct = useCallback((id: string) => mutate((c) => ({ ...c, products: c.products.filter((p) => p.id !== id) })), [mutate])
  const saveCategory = useCallback(
    (x: Category) => mutate((c) => ({ ...c, categories: c.categories.some((k) => k.id === x.id) ? c.categories.map((k) => (k.id === x.id ? x : k)) : [...c.categories, x] })),
    [mutate],
  )
  const deleteCategory = useCallback(
    (id: string) => {
      if (cat.products.some((p) => p.categoryId === id)) return false
      mutate((c) => ({ ...c, categories: c.categories.filter((k) => k.id !== id) }))
      return true
    },
    [cat.products, mutate],
  )
  const setSlides = useCallback((slides: Slide[]) => mutate((c) => ({ ...c, slides })), [mutate])
  const saveBrand = useCallback(
    (b: Brand) =>
      mutate((c) => {
        const prev = c.brands.find((x) => x.id === b.id)
        return {
          ...c,
          brands: prev ? c.brands.map((x) => (x.id === b.id ? b : x)) : [...c.brands, b],
          products: prev && prev.name !== b.name ? c.products.map((p) => (p.company === prev.name ? { ...p, company: b.name } : p)) : c.products,
        }
      }),
    [mutate],
  )
  const deleteBrand = useCallback(
    (id: string) => {
      const b = cat.brands.find((x) => x.id === id)
      if (!b || cat.products.some((p) => p.company === b.name)) return false
      mutate((c) => ({ ...c, brands: c.brands.filter((x) => x.id !== id) }))
      return true
    },
    [cat.brands, cat.products, mutate],
  )
  const updateSettings = useCallback((settings: Settings) => mutate((c) => ({ ...c, settings })), [mutate])
  const resetAll = useCallback(() => {
    confirmShrinkRef.current = true
    mutate(() => emptyCatalogue())
  }, [mutate])

  // ---- orders
  const placeOrder = useCallback(async (o: NewOrder): Promise<PlacedOrder> => {
    // Sends product ids, quantities, and optional customer contact details. Prices are computed server-side.
    const r = await api<PlacedOrder>('/orders', {
      body: { items: o.items.map((i) => ({ id: i.id, qty: i.qty })), ...(o.customer ? { customer: o.customer } : {}) },
      headers: o.key ? { 'Idempotency-Key': o.key } : undefined,
    })
    return { id: r.id, total: r.total, createdAt: r.createdAt, items: r.items }
  }, [])

  // ---- visitor: retry unsynced pending WhatsApp orders once per site visit
  useEffect(() => {
    if (!ready || offline || authed !== false || pendingRetryRan.current) return
    pendingRetryRan.current = true
    void flushPendingOrdersOnce({
      place: (entry) => placeOrder({ key: entry.key, items: entry.items, customer: entry.customer }),
      onUpgraded: (entry, res) => {
        upgradeRecentOrder(entry.fallbackRef, {
          id: res.id,
          createdAt: res.createdAt,
          items: res.items,
          total: res.total,
          ...(entry.customer ? { customer: entry.customer } : {}),
          status: 'confirmed',
        })
      },
    })
  }, [ready, offline, authed, placeOrder])

  const refreshShops = useCallback(async () => {
    if (!authed) return
    const list = await api<Shop[]>('/admin/shops')
    setShops(list)
  }, [authed])

  const createShop = useCallback(
    async (name: string): Promise<Shop> => {
      const created = await api<Shop>('/admin/shops', { body: { name } })
      setShops((prev) =>
        [...prev.filter((x) => x.id !== created.id), created].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })),
      )
      toast.success(`Shop "${created.name}" added`)
      return created
    },
    [toast],
  )

  const renameShop = useCallback(
    async (id: string, name: string): Promise<Shop> => {
      const updated = await api<Shop>(`/admin/shops/${encodeURIComponent(id)}`, { method: 'PUT', body: { name } })
      setShops((prev) =>
        prev.map((x) => (x.id === id ? updated : x)).sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })),
      )
      toast.success(`Shop renamed to "${updated.name}"`)
      return updated
    },
    [toast],
  )

  const deleteShop = useCallback(
    async (id: string): Promise<void> => {
      await api(`/admin/shops/${encodeURIComponent(id)}`, { method: 'DELETE', body: {} })
      setShops((prev) => prev.filter((x) => x.id !== id))
      toast.success('Shop deleted')
    },
    [toast],
  )

  const moveOrderToShop = useCallback(
    async (orderId: string, shopId: string | null): Promise<void> => {
      const res = await api<{ id: string; shopId: string | null; shopName: string | null }>(`/admin/orders/${encodeURIComponent(orderId)}/shop`, {
        method: 'PATCH',
        body: { shopId },
      })
      setOrders((prev) =>
        prev.map((o) => {
          if (o.id !== orderId) return o
          const next = { ...o }
          if (res.shopId) next.shopId = res.shopId
          else delete next.shopId
          return next
        }),
      )
      void refreshShops().catch(() => {})
      toast.success(res.shopName ? `Order ${orderId} moved to ${res.shopName}` : `Order ${orderId} marked unassigned`)
    },
    [refreshShops, toast],
  )

  const moveOrdersToShop = useCallback(
    async (orderIds: string[], shopId: string | null): Promise<number> => {
      if (!orderIds.length) return 0
      const res = await api<{ moved: number; shopId: string | null; shopName: string | null }>('/admin/orders/move', {
        method: 'PATCH',
        body: { ids: orderIds, shopId },
      })
      const idSet = new Set(orderIds)
      setOrders((prev) =>
        prev.map((o) => {
          if (!idSet.has(o.id)) return o
          const next = { ...o }
          if (res.shopId) next.shopId = res.shopId
          else delete next.shopId
          return next
        }),
      )
      void refreshShops().catch(() => {})
      toast.success(
        res.shopName
          ? `${res.moved} order${res.moved === 1 ? '' : 's'} moved to ${res.shopName}`
          : `${res.moved} order${res.moved === 1 ? '' : 's'} marked unassigned`,
      )
      return res.moved
    },
    [refreshShops, toast],
  )

  const updateOrderItemPrice = useCallback(
    async (orderId: string, productId: string, price: number): Promise<Order> => {
      const updated = await api<Order>(
        `/admin/orders/${encodeURIComponent(orderId)}/items/${encodeURIComponent(productId)}/price`,
        {
          method: 'PATCH',
          body: { price },
        },
      )
      setOrders((prev) => prev.map((o) => (o.id === orderId ? updated : o)))
      void refreshShops().catch(() => {})
      toast.success(`Rate updated on ${orderId}`)
      return updated
    },
    [refreshShops, toast],
  )

  const updateOrderItemQty = useCallback(
    async (orderId: string, productId: string, qty: number): Promise<Order> => {
      const updated = await api<Order>(
        `/admin/orders/${encodeURIComponent(orderId)}/items/${encodeURIComponent(productId)}/qty`,
        {
          method: 'PATCH',
          body: { qty },
        },
      )
      setOrders((prev) => prev.map((o) => (o.id === orderId ? updated : o)))
      void refreshShops().catch(() => {})
      toast.success(`Quantity updated on ${orderId}`)
      return updated
    },
    [refreshShops, toast],
  )

  const createManualOrder = useCallback(
    async (o: NewOrder): Promise<Order> => {
      const created = await api<Order>('/admin/orders', {
        body: {
          items: o.items.map((i) => ({ id: i.id, qty: i.qty })),
          ...(o.customer ? { customer: o.customer } : {}),
          ...(o.shopId ? { shopId: o.shopId } : {}),
        },
      })
      setOrders((prev) => [created, ...prev.filter((x) => x.id !== created.id)])
      known.current?.add(created.id)
      if (!latestOrderTs.current || created.createdAt > latestOrderTs.current) latestOrderTs.current = created.createdAt
      if (created.shopId) void refreshShops().catch(() => {})
      toast.success(`Order ${created.id} added`)
      return created
    },
    [refreshShops, toast],
  )

  const createAdminOrder = useCallback(
    async (o: AdminNewOrder): Promise<Order> => {
      const created = await api<Order>('/admin/orders', {
        body: {
          items: o.items.map((i) => (i.price !== undefined ? { id: i.id, qty: i.qty, price: i.price } : { id: i.id, qty: i.qty })),
          ...(o.customer ? { customer: o.customer } : {}),
          ...(o.shopId ? { shopId: o.shopId } : {}),
        },
      })
      setOrders((prev) => [created, ...prev.filter((x) => x.id !== created.id)])
      known.current?.add(created.id)
      if (!latestOrderTs.current || created.createdAt > latestOrderTs.current) latestOrderTs.current = created.createdAt
      if (created.shopId) void refreshShops().catch(() => {})
      toast.success(`Order ${created.id} placed`)
      return created
    },
    [refreshShops, toast],
  )

  const deleteOrder = useCallback(
    (id: string) => {
      setOrders((list) => list.filter((o) => o.id !== id))
      api(`/admin/orders/${id}`, { method: 'DELETE', body: {} })
        .then(() => toast.success(`Order ${id} deleted`))
        .catch((e) => {
          toast.error(`Could not delete order: ${(e as Error).message}`)
          void refreshAllOrders().catch(() => {})
        })
    },
    [refreshAllOrders, toast],
  )
  const deleteOrdersOlderThan = useCallback(
    async (months: number): Promise<number> => {
      const res = await api<{ deleted: number }>(`/admin/orders/older-than?months=${encodeURIComponent(String(months))}`, {
        method: 'DELETE',
        body: {},
      })
      await refreshAllOrders().catch(() => {})
      toast.success(`Deleted ${res.deleted} old order${res.deleted === 1 ? '' : 's'}`)
      return res.deleted
    },
    [refreshAllOrders, toast],
  )
  const loadSampleOrders = useCallback(async () => {
    try {
      const sample = makeSampleOrders(cat.products.filter((p) => p.active))
      const list = await api<Order[]>('/admin/orders/sample', { body: { orders: sample } })
      known.current = new Set(list.map((o) => o.id))
      setOrders(list)
      const newest = list.reduce<string | null>((max, o) => (!max || o.createdAt > max ? o.createdAt : max), null)
      if (newest) latestOrderTs.current = newest
      toast.success('Sample orders loaded')
    } catch (e) {
      toast.error(`Could not load sample orders: ${(e as Error).message}`)
    }
  }, [cat.products, toast])
  const clearSampleOrders = useCallback(async () => {
    try {
      const list = await api<Order[]>('/admin/orders/sample', { method: 'DELETE', body: {} })
      known.current = new Set(list.map((o) => o.id))
      setOrders(list)
      toast.success('Sample orders cleared')
    } catch (e) {
      toast.error(`Could not clear sample orders: ${(e as Error).message}`)
    }
  }, [toast])

  // ---- backup / restore
  const exportJson = useCallback(async () => JSON.stringify(await api('/admin/backup'), null, 2), [])
  const exportImagesZip = useCallback(
    async (onProgress?: (done: number, total: number) => void): Promise<{ blob: Blob; count: number; totalBytes: number }> => {
      interface ImagePage {
        total: number
        offset: number
        hasMore: boolean
        images: { id: string; mime: string; size: number; base64: string }[]
      }
      const extOf = (mime: string) =>
        mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : mime === 'image/gif' ? 'gif' : 'jpg'
      const fromB64 = (b64: string): Uint8Array => {
        const bin = atob(b64)
        const bytes = new Uint8Array(bin.length)
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
        return bytes
      }

      const entries: ZipEntry[] = []
      const manifestItems: { id: string; file: string; mime: string; size: number; refs: string[] }[] = []
      const refsByImage = new Map<string, string[]>()
      const addRef = (url: string, label: string) => {
        if (!url.startsWith('/uploads/')) return
        const id = url.slice('/uploads/'.length).split('.')[0]
        const list = refsByImage.get(id) ?? []
        list.push(label)
        refsByImage.set(id, list)
      }
      for (const p of cat.products) addRef(p.image, `product:${p.id}:${p.name}`)
      for (const b of cat.brands) addRef(b.logo, `brand:${b.id}:${b.name}`)
      for (const s of cat.slides) addRef(s.image, `slide:${s.id}:${s.title}`)

      const LIMIT = 25
      let offset = 0
      let total = 0
      let totalBytes = 0
      while (true) {
        const page = await api<ImagePage>(`/admin/backup/images?offset=${offset}&limit=${LIMIT}`)
        total = page.total
        for (const img of page.images) {
          const bytes = fromB64(img.base64)
          const file = `images/${img.id}.${extOf(img.mime)}`
          entries.push({ name: file, data: bytes })
          manifestItems.push({
            id: img.id,
            file,
            mime: img.mime,
            size: img.size,
            refs: refsByImage.get(img.id) ?? [],
          })
          totalBytes += bytes.byteLength
        }
        offset += page.images.length
        onProgress?.(offset, total)
        if (!page.hasMore || page.images.length === 0) break
      }

      const manifest = JSON.stringify(
        {
          app: 'raut-traders-images',
          exportedAt: new Date().toISOString(),
          count: manifestItems.length,
          totalBytes,
          images: manifestItems,
        },
        null,
        2,
      )
      entries.unshift({ name: 'manifest.json', data: new TextEncoder().encode(manifest) })
      return { blob: buildZipBlob(entries), count: manifestItems.length, totalBytes }
    },
    [cat.products, cat.brands, cat.slides],
  )
  const importJson = useCallback(
    async (text: string) => {
      try {
        await api('/admin/restore', { body: JSON.parse(text) })
        const [data, list, shopList] = await Promise.all([api<Catalogue>('/admin/state'), api<Order[]>('/admin/orders'), api<Shop[]>('/admin/shops').catch(() => [] as Shop[])])
        version.current = data.version
        loadedOk.current = typeof data.version === 'number'
        known.current = new Set(list.map((o) => o.id))
        setOrders(list)
        setShops(shopList)
        const newest = list.reduce<string | null>((max, o) => (!max || o.createdAt > max ? o.createdAt : max), null)
        latestOrderTs.current = newest ?? new Date(0).toISOString()
        setCat(fromServer(data))
        return null
      } catch (e) {
        return e instanceof SyntaxError ? 'That file could not be read. Is it a valid backup (.json)?' : (e as Error).message
      }
    },
    [],
  )

  const value = useMemo<StoreApi>(
    () => ({
      ...cat,
      orders,
      shops,
      ready,
      offline,
      saving,
      saveError,
      newOrders,
      retryLoad,
      retrySave,
      saveProduct,
      deleteProduct,
      saveCategory,
      deleteCategory,
      setSlides,
      saveBrand,
      deleteBrand,
      updateSettings,
      placeOrder,
      createManualOrder,
      createAdminOrder,
      refreshShops,
      createShop,
      renameShop,
      deleteShop,
      moveOrderToShop,
      moveOrdersToShop,
      updateOrderItemPrice,
      updateOrderItemQty,
      deleteOrder,
      refreshOrders,
      refreshAllOrders,
      deleteOrdersOlderThan,
      loadSampleOrders,
      clearSampleOrders,
      resetAll,
      exportJson,
      exportImagesZip,
      importJson,
    }),
    [cat, orders, shops, ready, offline, saving, saveError, newOrders, retryLoad, retrySave, saveProduct, deleteProduct, saveCategory, deleteCategory, setSlides, saveBrand, deleteBrand, updateSettings, placeOrder, createManualOrder, createAdminOrder, refreshShops, createShop, renameShop, deleteShop, moveOrderToShop, moveOrdersToShop, updateOrderItemPrice, updateOrderItemQty, deleteOrder, refreshOrders, refreshAllOrders, deleteOrdersOlderThan, loadSampleOrders, clearSampleOrders, resetAll, exportJson, exportImagesZip, importJson],
  )
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useStore(): StoreApi {
  const v = useContext(Ctx)
  if (!v) throw new Error('useStore must be used inside <StoreProvider>')
  return v
}
