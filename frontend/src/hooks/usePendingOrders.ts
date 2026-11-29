import type { OrderCustomerInfo, OrderItem } from '../store/types'

const KEY = 'pending-orders'
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000 // 7 days

export interface PendingOrderEntry {
  key: string
  items: { id: string; qty: number }[]
  customer?: OrderCustomerInfo
  fallbackRef: string
  total: number
  createdAt: string
  needsFollowUp?: boolean
}

function readAll(): PendingOrderEntry[] {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) {
      localStorage.removeItem(KEY)
      return []
    }
    const cutoff = Date.now() - MAX_AGE_MS
    const valid = parsed.filter(
      (x): x is PendingOrderEntry =>
        Boolean(x) &&
        typeof x.key === 'string' &&
        typeof x.fallbackRef === 'string' &&
        typeof x.createdAt === 'string' &&
        Array.isArray(x.items) &&
        Date.parse(x.createdAt) >= cutoff,
    )
    if (valid.length === 0) localStorage.removeItem(KEY)
    else if (valid.length !== parsed.length) localStorage.setItem(KEY, JSON.stringify(valid))
    return valid
  } catch {
    try {
      localStorage.removeItem(KEY)
    } catch {
      /* ignore */
    }
    return []
  }
}

export function readPendingOrders(): PendingOrderEntry[] {
  return readAll()
}

/** Saves an unsynced WhatsApp order to the 7-day pending retry queue. Returns false if localStorage failed. */
export function enqueuePendingOrder(entry: PendingOrderEntry): boolean {
  try {
    const existing = readAll().filter((x) => x.key !== entry.key)
    localStorage.setItem(KEY, JSON.stringify([entry, ...existing].slice(0, 20)))
    return true
  } catch {
    return false
  }
}

export function removePendingOrder(key: string): void {
  try {
    const next = readAll().filter((x) => x.key !== key)
    if (next.length === 0) localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    /* ignore */
  }
}

export function markPendingFollowUp(key: string): void {
  try {
    const next = readAll().map((x) => (x.key === key ? { ...x, needsFollowUp: true } : x))
    localStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    /* ignore */
  }
}

export interface PendingRetryHandler {
  place: (entry: PendingOrderEntry) => Promise<{ id: string; total: number; createdAt: string; items: OrderItem[] }>
  onUpgraded: (entry: PendingOrderEntry, res: { id: string; total: number; createdAt: string; items: OrderItem[] }) => void
}

/** Retries unsynced pending orders once per visit. Stops retrying entries that get 4xx/409/422. */
export async function flushPendingOrdersOnce(handler: PendingRetryHandler): Promise<void> {
  const entries = readAll().filter((e) => !e.needsFollowUp)
  for (const entry of entries) {
    try {
      const res = await handler.place(entry)
      removePendingOrder(entry.key)
      handler.onUpgraded(entry, res)
    } catch (e) {
      const status = (e as { status?: number } | null)?.status
      if (status === 409 || status === 422 || (typeof status === 'number' && status >= 400 && status < 500)) {
        markPendingFollowUp(entry.key)
      }
      // Network / 5xx: leave in queue for next visit.
    }
  }
}
