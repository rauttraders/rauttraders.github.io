import { ChevronDown, Copy, Download, IndianRupee, Package, Plus, ReceiptText, RefreshCw, RotateCcw, Search, ShoppingBag, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useConfirm } from '../../components/ui/ConfirmDialog'
import { useToast } from '../../components/ui/Toast'
import ReceiptDialog from '../../components/Order/ReceiptDialog'
import { formatINR } from '../../lib/format'
import { useStore } from '../../store/StoreContext'
import type { Order } from '../../store/types'
import { inr } from '../analytics'
import { btnDanger, btnPrimary, btnSoft } from '../ui/Card'

/**
 * Orders are the shop ledger: ordered items, calculated total, and optional customer delivery contact details.
 */

type Range = 'today' | '7' | '30' | 'all'
const RANGES: { key: Range; label: string }[] = [
  { key: 'today', label: 'Today' },
  { key: '7', label: 'Last 7 days' },
  { key: '30', label: 'Last 30 days' },
  { key: 'all', label: 'All' },
]

const time = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })
const full = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })
const dayLabel = (iso: string) => {
  const d = new Date(iso)
  const t = new Date()
  const y = new Date()
  y.setDate(t.getDate() - 1)
  const same = (a: Date, b: Date) => a.toDateString() === b.toDateString()
  return same(d, t) ? 'Today' : same(d, y) ? 'Yesterday' : d.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })
}
const units = (o: Order) => o.items.reduce((s, i) => s + i.qty, 0)

function inRange(o: Order, r: Range): boolean {
  if (r === 'all') return true
  const start = new Date()
  start.setHours(0, 0, 0, 0)
  if (r !== 'today') start.setDate(start.getDate() - (Number(r) - 1))
  return new Date(o.createdAt) >= start
}

function toCsv(orders: Order[]) {
  // A cell that starts with = + - @ would be run as a formula by Excel/Sheets; a leading apostrophe keeps it plain text.
  const esc = (v: string | number) => `"${(/^[=+\-@\t\r]/.test(String(v)) ? "'" : '') + String(v).replace(/"/g, '""')}"`
  const rows = [['Order', 'Date', 'Customer name', 'Customer phone', 'Customer email', 'Product', 'Brand', 'Size', 'Quantity', 'Unit price', 'Line total', 'Order total']]
  for (const o of orders) {
    for (const i of o.items) rows.push([o.id, new Date(o.createdAt).toISOString(), o.customer?.name ?? '', o.customer?.phone ?? '', o.customer?.email ?? '', i.name, i.company, i.size, String(i.qty), String(i.price), String(i.qty * i.price), String(o.total)])
  }
  return rows.map((r) => r.map(esc).join(',')).join('\n')
}

function orderText(o: Order): string {
  const customerLines = [
    o.customer?.name ? `Customer: ${o.customer.name}` : '',
    o.customer?.phone ? `Phone: ${o.customer.phone}` : '',
    o.customer?.email ? `Email: ${o.customer.email}` : '',
  ].filter(Boolean)
  return [
    `Order ${o.id}: ${full(o.createdAt)}`,
    ...customerLines,
    ...o.items.map((i, n) => `${n + 1}. ${i.name}: ${i.qty} × ${formatINR(i.price)} = ${formatINR(i.qty * i.price)}`),
    `Total: ${formatINR(o.total)}`,
  ].join('\n')
}

function OrderRow({ order, open, onToggle, onReceipt }: { order: Order; open: boolean; onToggle: () => void; onReceipt: () => void }) {
  const { deleteOrder } = useStore()
  const confirm = useConfirm()
  const toast = useToast()
  const [copied, setCopied] = useState(false)
  const u = units(order)

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(orderText(order))
      setCopied(true)
      toast.success(`Order ${order.id} copied`)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      toast.error('Clipboard access blocked by browser')
    }
  }

  return (
    <li className="overflow-hidden rounded-2xl border border-[#ececf0] bg-white shadow-[0_1px_3px_rgba(0,0,0,0.04)] dark:border-[#45464c] dark:bg-[#34353a]">
      <button type="button" aria-expanded={open} onClick={onToggle} className="flex w-full cursor-pointer items-center gap-4 border-0 bg-transparent p-4 text-left max-md:gap-2.5 max-md:p-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand/10 text-brand dark:bg-brand/20 max-md:h-9 max-md:w-9">
          <ShoppingBag size={18} className="max-md:h-4 max-md:w-4" aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-bold text-ink max-md:text-[13.5px]">{order.id}</span>
          <span className="block text-xs text-muted max-md:text-[11px]">{time(order.createdAt)} · {order.items.length} {order.items.length === 1 ? 'product' : 'products'} · {u} {u === 1 ? 'unit' : 'units'}</span>
        </span>
        <span className="text-[16px] font-extrabold text-ink max-md:text-[14px]">{inr(order.total)}</span>
        <ChevronDown size={18} aria-hidden className={`shrink-0 text-muted transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="border-t border-[#ececf0] px-4 pb-4 pt-3 dark:border-[#45464c]">
          <p className="m-0 mb-2 text-xs text-muted">{full(order.createdAt)}</p>
          {(order.customer?.name || order.customer?.phone || order.customer?.email) && (
            <div className="mb-3 flex flex-wrap gap-x-5 gap-y-1 rounded-lg bg-[#fafafa] px-3 py-2 text-xs dark:bg-[#2a2b30]">
              {order.customer?.name && <span><span className="text-muted">Name: </span><strong className="text-ink">{order.customer.name}</strong></span>}
              {order.customer?.phone && <span><span className="text-muted">Phone: </span><strong className="text-ink">{order.customer.phone}</strong></span>}
              {order.customer?.email && <span><span className="text-muted">Email: </span><strong className="text-ink">{order.customer.email}</strong></span>}
            </div>
          )}
          <div className="overflow-x-auto">
            <table className="w-full min-w-[480px] border-collapse text-[13px]">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-wide text-muted">
                  <th className="pb-2 font-semibold">Product</th>
                  <th className="pb-2 text-right font-semibold">Qty</th>
                  <th className="pb-2 text-right font-semibold">Price</th>
                  <th className="pb-2 text-right font-semibold">Amount</th>
                </tr>
              </thead>
              <tbody>
                {order.items.map((i) => (
                  <tr key={i.id} className="border-t border-[#f1f1f4] dark:border-[#45464c]">
                    <td className="py-2 pr-3 text-ink">
                      <span className="font-semibold">{i.name}</span>
                      <span className="block text-xs text-muted">{i.company}{i.size && i.size !== '0' ? ` · ${i.size}` : ''}</span>
                    </td>
                    <td className="py-2 text-right text-ink">{i.qty}</td>
                    <td className="py-2 text-right text-ink">{formatINR(i.price)}</td>
                    <td className="py-2 text-right font-semibold text-ink">{formatINR(i.qty * i.price)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-[#ececf0] dark:border-[#45464c]">
                  <td className="pt-3 font-bold text-ink">Total</td>
                  <td className="pt-3 text-right font-semibold text-ink">{u}</td>
                  <td />
                  <td className="pt-3 text-right text-[15px] font-extrabold text-brand">{formatINR(order.total)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
          <div className="mt-4 flex flex-wrap justify-end gap-2">
            <button type="button" onClick={() => void copy()} className={btnSoft}>{copied ? 'Copied ✓' : 'Copy order'} <span aria-hidden className="h-4 w-px shrink-0 bg-current opacity-30" /> <Copy size={14} aria-hidden /></button>
            <button type="button" onClick={onReceipt} className={btnSoft}>Receipt <span aria-hidden className="h-4 w-px bg-current opacity-30" /> <ReceiptText size={14} aria-hidden /></button>
            <button
              type="button"
              className={`${btnDanger} !px-4`}
              onClick={async () => {
                if (await confirm({ tone: 'danger', title: `Delete order ${order.id}?`, message: 'This removes the order from your records. It cannot be undone.', confirmLabel: 'Delete order' })) deleteOrder(order.id)
              }}
            >
              Delete <span aria-hidden className="h-4 w-px shrink-0 bg-current opacity-30" /> <Trash2 size={14} aria-hidden />
            </button>
          </div>
        </div>
      )}
    </li>
  )
}

export default function OrdersPage() {
  const { orders, products, refreshOrders, refreshAllOrders, createManualOrder, exportJson, deleteOrdersOlderThan } = useStore()
  const confirm = useConfirm()
  const toast = useToast()
  const [range, setRange] = useState<Range>('all')
  const [q, setQ] = useState('')
  const [openId, setOpenId] = useState<string | null>(null)
  const [receiptOrder, setReceiptOrder] = useState<Order | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [showManual, setShowManual] = useState(false)
  const [manualItems, setManualItems] = useState<{ id: string; qty: number }[]>([{ id: '', qty: 1 }])
  const [manualName, setManualName] = useState('')
  const [manualPhone, setManualPhone] = useState('')
  const [manualEmail, setManualEmail] = useState('')
  const [manualBusy, setManualBusy] = useState(false)
  const [purgeMonths, setPurgeMonths] = useState(6)

  const activeProducts = useMemo(() => products.filter((p) => p.active), [products])

  const rows = useMemo(() => {
    const t = q.trim().toLowerCase()
    return orders
      .filter((o) => {
        if (!inRange(o, range)) return false
        if (!t) return true
        const hay = `${o.id} ${o.customer?.name ?? ''} ${o.customer?.phone ?? ''} ${o.customer?.email ?? ''} ${o.items.map((i) => `${i.name} ${i.company}`).join(' ')}`.toLowerCase()
        return hay.includes(t)
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  }, [orders, range, q])

  const doDeltaRefresh = async () => {
    setRefreshing(true)
    try { await refreshOrders() } finally { setRefreshing(false) }
  }
  const doFullReload = async () => {
    setRefreshing(true)
    try {
      await refreshAllOrders()
      toast.success('All orders reloaded')
    } catch (e) {
      toast.error((e as Error).message || 'Could not reload orders')
    } finally {
      setRefreshing(false)
    }
  }

  const submitManualOrder = async (e: React.FormEvent) => {
    e.preventDefault()
    const cleanLines = manualItems.filter((l) => l.id && l.qty >= 1)
    if (!cleanLines.length) {
      toast.error('Select at least one product and quantity.')
      return
    }
    setManualBusy(true)
    try {
      const customer =
        manualName.trim() || manualPhone.trim() || manualEmail.trim()
          ? {
              ...(manualName.trim() ? { name: manualName.trim() } : {}),
              ...(manualPhone.trim() ? { phone: manualPhone.trim() } : {}),
              ...(manualEmail.trim() ? { email: manualEmail.trim() } : {}),
            }
          : undefined
      await createManualOrder({ items: cleanLines, customer })
      setManualItems([{ id: '', qty: 1 }])
      setManualName('')
      setManualPhone('')
      setManualEmail('')
      setShowManual(false)
    } catch (err) {
      toast.error((err as Error).message || 'Could not save order')
    } finally {
      setManualBusy(false)
    }
  }

  const runRetentionPurge = async () => {
    const ok = await confirm({
      tone: 'danger',
      title: `Delete orders older than ${purgeMonths} months?`,
      message: `We will download a full JSON backup first, then permanently delete non-sample orders older than ${purgeMonths} months from the database.`,
      confirmLabel: 'Backup & delete old orders',
    })
    if (!ok) return
    try {
      const jsonText = await exportJson()
      const url = URL.createObjectURL(new Blob([jsonText], { type: 'application/json' }))
      const a = document.createElement('a')
      a.href = url
      a.download = `raut-traders-backup-before-purge-${new Date().toISOString().slice(0, 10)}.json`
      a.click()
      URL.revokeObjectURL(url)
      try { localStorage.setItem('rt-last-backup', new Date().toISOString()) } catch { /* ignore */ }
      await deleteOrdersOlderThan(purgeMonths)
    } catch (err) {
      toast.error((err as Error).message || 'Could not purge old orders')
    }
  }

  const groups = useMemo(() => {
    const g: { label: string; items: Order[] }[] = []
    for (const o of rows) {
      const label = dayLabel(o.createdAt)
      const last = g[g.length - 1]
      if (last && last.label === label) last.items.push(o)
      else g.push({ label, items: [o] })
    }
    return g
  }, [rows])

  const totalValue = rows.reduce((s, o) => s + o.total, 0)
  const totalUnits = rows.reduce((s, o) => s + units(o), 0)

  const exportCsv = () => {
    const url = URL.createObjectURL(new Blob([toCsv(rows)], { type: 'text/csv;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `orders-${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const tab = (on: boolean) => `h-9 cursor-pointer whitespace-nowrap rounded-full border-0 px-4 text-[13px] font-semibold transition-colors max-md:h-8 max-md:px-3 max-md:text-[12px] ${on ? 'bg-brand text-white shadow-[0_3px_8px_rgba(239,83,80,0.4)]' : 'bg-white text-muted hover:text-ink dark:bg-[#34353a]'}`

  return (
    <div className="mx-auto flex max-w-[980px] flex-col gap-5 max-md:gap-3.5">
      {receiptOrder && (
        <ReceiptDialog order={receiptOrder} onClose={() => setReceiptOrder(null)} />
      )}
      <div className="grid grid-cols-3 gap-3 max-md:grid-cols-2 max-md:gap-2">
        {[
          { label: 'Orders', value: String(rows.length), Icon: ShoppingBag, tone: 'bg-brand/10 text-brand dark:bg-brand/20' },
          { label: 'Units ordered', value: String(totalUnits), Icon: Package, tone: 'bg-[#dff5e8] text-[#1c6b3c] dark:bg-[#1d3a2a] dark:text-[#7fd6a1]' },
          { label: 'Order value', value: inr(totalValue), Icon: IndianRupee, tone: 'bg-[#e3effd] text-[#17519c] dark:bg-[#1c3350] dark:text-[#8fbcf5]' },
        ].map(({ label, value, Icon, tone }, i) => (
          <div key={label} className={`flex items-center gap-3 rounded-2xl border border-[#ececf0] bg-white p-4 shadow-[0_1px_3px_rgba(0,0,0,0.04)] dark:border-[#45464c] dark:bg-[#34353a] dark:shadow-none max-md:gap-2.5 max-md:rounded-xl max-md:p-3 ${i === 2 ? 'max-md:col-span-2' : ''}`}>
            <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl max-md:h-9 max-md:w-9 ${tone}`}>
              <Icon size={18} className="max-md:h-4 max-md:w-4" aria-hidden />
            </span>
            <div className="min-w-0 leading-tight">
              <p className="m-0 text-[22px] font-extrabold text-ink max-lg:text-[19px] max-md:text-[16px]">{value}</p>
              <p className="m-0 mt-0.5 text-[12px] font-semibold text-muted max-md:text-[11px]">{label}</p>
            </div>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        <label className="relative block min-w-[220px] flex-1">
          <Search size={15} aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search order ID, customer name/phone, or product" aria-label="Search orders" className="h-10 w-full rounded-full border border-transparent bg-white pl-10 pr-4 text-[13px] text-ink outline-none focus:border-brand dark:bg-[#34353a]" />
        </label>
        <button type="button" onClick={() => setShowManual((v) => !v)} className={btnPrimary} title="Manually enter a WhatsApp order">Add order <span aria-hidden className="h-4 w-px shrink-0 bg-white/40" /> <Plus size={15} aria-hidden /></button>
        <button type="button" disabled={refreshing} onClick={() => void doDeltaRefresh()} className={btnSoft} title="Check for newly placed orders">Refresh <span aria-hidden className="h-4 w-px shrink-0 bg-current opacity-30" /> <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} aria-hidden /></button>
        <button type="button" disabled={refreshing} onClick={() => void doFullReload()} className={btnSoft} title="Reload all orders from the server">Reload all <span aria-hidden className="h-4 w-px shrink-0 bg-current opacity-30" /> <RotateCcw size={14} aria-hidden /></button>
        <button type="button" onClick={exportCsv} disabled={!rows.length} className={btnSoft} title="Download the listed orders as CSV">Export <span aria-hidden className="h-4 w-px shrink-0 bg-current opacity-30" /> <Download size={15} aria-hidden /></button>
      </div>

      {showManual && (
        <form onSubmit={(e) => void submitManualOrder(e)} className="rounded-2xl border border-[#ececf0] bg-white p-5 shadow-[0_1px_3px_rgba(0,0,0,0.04)] dark:border-[#45464c] dark:bg-[#34353a]">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="m-0 text-[15px] font-bold text-ink">Add WhatsApp order manually</h2>
            <button type="button" onClick={() => setShowManual(false)} className="cursor-pointer border-0 bg-transparent text-xs font-semibold text-muted hover:text-ink">Cancel</button>
          </div>
          <div className="flex flex-col gap-2.5">
            {manualItems.map((line, idx) => (
              <div key={idx} className="flex flex-wrap items-center gap-2">
                <select
                  value={line.id}
                  onChange={(e) => setManualItems((list) => list.map((x, j) => (j === idx ? { ...x, id: e.target.value } : x)))}
                  aria-label="Product"
                  className="h-10 min-w-[200px] flex-1 rounded-xl border border-line bg-[#fafafa] px-3 text-[13px] text-ink dark:bg-[#2a2b30]"
                >
                  <option value="">Select active product…</option>
                  {activeProducts.map((p) => (
                    <option key={p.id} value={p.id}>{p.name} ({formatINR(p.price)}{p.size ? ` · ${p.size}` : ''})</option>
                  ))}
                </select>
                <input
                  type="number"
                  min={1}
                  max={999}
                  value={line.qty}
                  onChange={(e) => setManualItems((list) => list.map((x, j) => (j === idx ? { ...x, qty: Math.max(1, Math.min(999, Number(e.target.value) || 1)) } : x)))}
                  aria-label="Quantity"
                  className="h-10 w-24 rounded-xl border border-line bg-[#fafafa] px-3 text-[13px] text-ink dark:bg-[#2a2b30]"
                />
                {manualItems.length > 1 && (
                  <button type="button" onClick={() => setManualItems((list) => list.filter((_, j) => j !== idx))} className="cursor-pointer rounded-xl border border-line bg-transparent px-3 py-2 text-xs text-muted hover:text-[#c62f2c]">Remove</button>
                )}
              </div>
            ))}
            <button type="button" onClick={() => setManualItems((list) => [...list, { id: '', qty: 1 }])} className="w-fit cursor-pointer border-0 bg-transparent p-0 text-xs font-semibold text-brand hover:underline">+ Add another item</button>
          </div>
          <div className="mt-4 grid grid-cols-3 gap-2.5 max-sm:grid-cols-1">
            <input value={manualName} onChange={(e) => setManualName(e.target.value)} placeholder="Customer name (optional)" className="h-10 rounded-xl border border-line bg-[#fafafa] px-3 text-[13px] text-ink dark:bg-[#2a2b30]" />
            <input value={manualPhone} onChange={(e) => setManualPhone(e.target.value)} placeholder="Phone (optional)" className="h-10 rounded-xl border border-line bg-[#fafafa] px-3 text-[13px] text-ink dark:bg-[#2a2b30]" />
            <input value={manualEmail} onChange={(e) => setManualEmail(e.target.value)} placeholder="Email (optional)" className="h-10 rounded-xl border border-line bg-[#fafafa] px-3 text-[13px] text-ink dark:bg-[#2a2b30]" />
          </div>
          <div className="mt-4 flex justify-end">
            <button type="submit" disabled={manualBusy} className={btnPrimary}>{manualBusy ? 'Saving…' : 'Save order'}</button>
          </div>
        </form>
      )}

      <div className="-mt-1 flex flex-wrap items-center justify-between gap-2">
        <div role="group" aria-label="Filter by date" className="flex gap-2 overflow-x-auto pb-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {RANGES.map((r) => (
            <button key={r.key} type="button" aria-pressed={range === r.key} onClick={() => setRange(r.key)} className={tab(range === r.key)}>
              {r.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2 text-xs text-muted">
          <label className="flex items-center gap-1.5">
            <span>Delete older than</span>
            <select value={purgeMonths} onChange={(e) => setPurgeMonths(Number(e.target.value))} aria-label="Retention months" className="h-8 rounded-lg border border-line bg-white px-2 text-xs text-ink dark:bg-[#34353a]">
              <option value={3}>3 months</option>
              <option value={6}>6 months</option>
              <option value={12}>12 months</option>
            </select>
          </label>
          <button type="button" onClick={() => void runRetentionPurge()} className="h-8 cursor-pointer rounded-lg border border-[#c62f2c]/30 bg-[#fdeaea] px-2.5 text-xs font-semibold text-[#c62f2c] hover:bg-[#fbd5d5]">Clean up</button>
        </div>
      </div>

      {groups.length === 0 ? (
        <p className="m-0 flex flex-col items-center gap-2 rounded-2xl bg-white py-16 text-[14px] text-muted dark:bg-[#34353a]"><ShoppingBag size={26} aria-hidden /> No orders match.</p>
      ) : (
        groups.map((g) => (
          <section key={g.label} aria-label={g.label}>
            <h2 className="mb-2 mt-0 px-1 text-[12px] font-bold uppercase tracking-[0.1em] text-muted">{g.label}</h2>
            <ul className="m-0 flex list-none flex-col gap-2 p-0">
              {g.items.map((o) => (
                <OrderRow key={o.id} order={o} open={openId === o.id} onToggle={() => setOpenId(openId === o.id ? null : o.id)} onReceipt={() => setReceiptOrder(o)} />
              ))}
            </ul>
          </section>
        ))
      )}
    </div>
  )
}
