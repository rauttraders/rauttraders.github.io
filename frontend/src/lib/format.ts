export const formatINR = (n: number) => `₹${n.toLocaleString('en-IN')}`

/** Format INR showing 2 decimal paise only when non-zero (e.g. ₹4.50, ₹42.50, ₹100). */
export const formatINRExact = (n: number) => {
  const paise = toPaise(n)
  return paise % 100 === 0
    ? `₹${(paise / 100).toLocaleString('en-IN')}`
    : `₹${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

/** Converts a rupee amount into exact integer paise (immune to float summation drift). */
export function toPaise(rupees: number): number {
  if (!Number.isFinite(rupees)) return 0
  return Math.round((rupees + (rupees >= 0 ? Number.EPSILON : -Number.EPSILON)) * 100)
}

/**
 * Rounds an exact paise subtotal to whole rupees using standard commercial HALF_UP:
 * paise >= 50 rounds UP, paise < 50 rounds DOWN. Avoids float Math.floor(total + 0.5) drift.
 */
export function roundRupeesHalfUp(subtotalPaise: number): { total: number; roundOffPaise: number } {
  const safePaise = Math.max(0, Math.round(subtotalPaise))
  const baseRupees = Math.floor(safePaise / 100)
  const total = baseRupees + (safePaise % 100 >= 50 ? 1 : 0)
  return { total, roundOffPaise: total * 100 - safePaise }
}

export interface BillTotals {
  subtotalPaise: number
  subtotal: number
  roundOffPaise: number
  roundOff: number
  total: number
}

/** Computes exact unrounded item subtotal, round-off adjustment, and whole-rupee grand total. */
export function calcBillTotals(items: readonly { price: number; qty: number }[]): BillTotals {
  const subtotalPaise = items.reduce((sum, i) => sum + toPaise(i.price) * i.qty, 0)
  const { total, roundOffPaise } = roundRupeesHalfUp(subtotalPaise)
  return {
    subtotalPaise,
    subtotal: subtotalPaise / 100,
    roundOffPaise,
    roundOff: roundOffPaise / 100,
    total,
  }
}

/** Formats round-off adjustment cleanly as +₹0.50, -₹0.10, or ₹0.00. */
export function formatRoundOff(roundOffPaise: number): string {
  if (roundOffPaise === 0) return '₹0.00'
  const sign = roundOffPaise > 0 ? '+' : '-'
  return `${sign}₹${(Math.abs(roundOffPaise) / 100).toFixed(2)}`
}

/** Formats a stored Indian phone string (e.g. "919876543210") as "+91 9876543210" for display. */
export function formatIndiaPhone(raw: string): string {
  const s = raw.trim()
  if (!s) return ''
  const digits = s.replace(/\D/g, '')
  if (digits.length === 12 && digits.startsWith('91')) return `+91 ${digits.slice(2)}`
  if (digits.length === 10) return `+91 ${digits}`
  return s
}

/** Formats a stored phone string into a valid tel: href. */
export function telHref(raw: string): string {
  return `tel:${formatIndiaPhone(raw).replace(/\s/g, '')}`
}
