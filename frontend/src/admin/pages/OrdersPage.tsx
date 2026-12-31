import { Check, ChevronDown, Copy, Download, Eye, FolderInput, IndianRupee, MessageCircle, Package, Pencil, Plus, ReceiptText, RefreshCw, RotateCcw, Search, ShoppingBag, Store, Trash2, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import CombinedReceiptsPreviewDialog from '../../components/Order/CombinedReceiptsPreviewDialog'
import { useConfirm } from '../../components/ui/ConfirmDialog'
import { useToast } from '../../components/ui/Toast'
import ReceiptDialog from '../../components/Order/ReceiptDialog'
import { useAdminI18n } from '../../i18n/adminTranslations'
import { formatINR, formatINRExact } from '../../lib/format'
import { MAX_PRICE } from '../../lib/validation'
import {
  downloadPdfFile,
  generateCombinedReceiptsPdfFile,
  generateCombinedReceiptsPreview,
  receiptDisplayPhone,
  type CombinedReceiptsPreview,
} from '../../lib/receiptPdf'
import { useStore } from '../../store/StoreContext'
import type { Order } from '../../store/types'
import { inr } from '../analytics'
import { btnDanger, btnPrimary, btnSoft } from '../ui/Card'
import MoveOrderDialog from '../ui/MoveOrderDialog'
import ShopSelect from '../ui/ShopSelect'

/**
 * Orders are the shop ledger: ordered items, calculated total, and optional customer delivery contact details.
 */

type Range = 'today' | '7' | '30' | 'all'

const time = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })
const dateOnly = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
const full = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })
const dayLabel = (iso: string, todayStr: string, yesterdayStr: string, locale: string) => {
  const d = new Date(iso)
  const t = new Date()
  const y = new Date()
  y.setDate(t.getDate() - 1)
  const same = (a: Date, b: Date) => a.toDateString() === b.toDateString()
  return same(d, t) ? todayStr : same(d, y) ? yesterdayStr : d.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' })
}
const units = (o: Order) => o.items.reduce((s, i) => s + i.qty, 0)
const shopMatchKey = (o: Order, names: Map<string, string>) => {
  const raw =
    o.customer?.shopName?.trim() ||
    (o.shopId ? names.get(o.shopId)?.trim() : '') ||
    o.customer?.name?.trim() ||
    ''
  return raw.toLowerCase().replace(/\s+/g, ' ')
}

function inRange(o: Order, r: Range): boolean {
  if (r === 'all') return true
  const start = new Date()
  start.setHours(0, 0, 0, 0)
  if (r !== 'today') start.setDate(start.getDate() - (Number(r) - 1))
  return new Date(o.createdAt) >= start
}

function toCsv(orders: Order[], shopNames: Map<string, string>) {
  // A cell that starts with = + - @ would be run as a formula by Excel/Sheets; a leading apostrophe keeps it plain text.
  const esc = (v: string | number) => `"${(/^[=+\-@\t\r]/.test(String(v)) ? "'" : '') + String(v).replace(/"/g, '""')}"`
  const rows = [['Order', 'Date', 'Shop Classification', 'Customer name', 'Customer shop', 'Customer phone', 'Customer email', 'Product', 'Brand', 'Size', 'Quantity', 'Unit price', 'Line total', 'Order total']]
  for (const o of orders) {
    const cls = o.shopId ? shopNames.get(o.shopId) ?? '' : ''
    for (const i of o.items) rows.push([o.id, new Date(o.createdAt).toISOString(), cls, o.customer?.name ?? '', o.customer?.shopName ?? '', o.customer?.phone ?? '', o.customer?.email ?? '', i.name, i.company, i.size, String(i.qty), String(i.price), String(i.qty * i.price), String(o.total)])
  }
  return rows.map((r) => r.map(esc).join(',')).join('\n')
}

function orderText(o: Order): string {
  const customerLines = [
    o.customer?.name ? `Customer: ${o.customer.name}` : '',
    o.customer?.shopName ? `Shop: ${o.customer.shopName}` : '',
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

export function OrderRow({
  order,
  open,
  selected,
  shopName,
  onToggle,
  onSelectToggle,
  onReceipt,
  onMove,
}: {
  order: Order
  open: boolean
  selected: boolean
  shopName?: string
  onToggle: () => void
  onSelectToggle: () => void
  onReceipt: () => void
  onMove: () => void
}) {
  const { deleteOrder, updateOrderItemPrice, updateOrderItemQty } = useStore()
  const { ta } = useAdminI18n()
  const confirm = useConfirm()
  const toast = useToast()
  const [copied, setCopied] = useState(false)
  const [editItemId, setEditItemId] = useState<string | null>(null)
  const [priceDraft, setPriceDraft] = useState('')
  const [priceErr, setPriceErr] = useState('')
  const [savingPrice, setSavingPrice] = useState(false)
  const [editQtyItemId, setEditQtyItemId] = useState<string | null>(null)
  const [qtyDraft, setQtyDraft] = useState('')
  const [qtyErr, setQtyErr] = useState('')
  const [savingQty, setSavingQty] = useState(false)

  const cancelQtyEdit = () => {
    setEditQtyItemId(null)
    setQtyDraft('')
    setQtyErr('')
  }

  const startPriceEdit = (productId: string, currentPrice: number) => {
    cancelQtyEdit()
    setEditItemId(productId)
    setPriceDraft(String(currentPrice))
    setPriceErr('')
  }

  const cancelPriceEdit = () => {
    setEditItemId(null)
    setPriceDraft('')
    setPriceErr('')
  }

  const startQtyEdit = (productId: string, currentQty: number) => {
    cancelPriceEdit()
    setEditQtyItemId(productId)
    setQtyDraft(String(currentQty))
    setQtyErr('')
  }

  const savePriceEdit = async (productId: string) => {
    const trimmed = priceDraft.trim()
    if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) {
      setPriceErr(ta('coFixPricesError'))
      return
    }
    const parsed = Number(trimmed)
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > MAX_PRICE) {
      setPriceErr(ta('coFixPricesError'))
      return
    }
    setSavingPrice(true)
    setPriceErr('')
    try {
      await updateOrderItemPrice(order.id, productId, parsed)
      cancelPriceEdit()
    } catch (err) {
      setPriceErr((err as Error).message || ta('coFixPricesError'))
    } finally {
      setSavingPrice(false)
    }
  }

  const saveQtyEdit = async (productId: string) => {
    const trimmed = qtyDraft.trim()
    if (!/^\d+$/.test(trimmed)) {
      setQtyErr('Enter a whole number (1–999)')
      return
    }
    const parsed = Number(trimmed)
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 999) {
      setQtyErr('Enter a whole number (1–999)')
      return
    }
    setSavingQty(true)
    setQtyErr('')
    try {
      await updateOrderItemQty(order.id, productId, parsed)
      cancelQtyEdit()
    } catch (err) {
      setQtyErr((err as Error).message || 'Could not update quantity')
    } finally {
      setSavingQty(false)
    }
  }
  const u = units(order)
  const customerLabel = order.customer?.name?.trim() || order.customer?.shopName?.trim()
  const extraShop = order.customer?.shopName?.trim() && order.customer.shopName.trim() !== customerLabel ? order.customer.shopName.trim() : ''
  const extraPhone = order.customer?.phone?.trim() ?? ''
  const extraEmail = order.customer?.email?.trim() ?? ''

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
    <li className={`overflow-hidden rounded-2xl border bg-white shadow-[0_1px_3px_rgba(0,0,0,0.04)] transition-colors dark:bg-[#34353a] ${selected ? 'border-[#16a34a]/55 dark:border-[#4ade80]/50' : 'border-[#ececf0] dark:border-[#45464c]'}`}>
      <div className="flex w-full items-center gap-4 p-4 max-md:gap-2 max-md:p-3">
        <button
          type="button"
          aria-pressed={selected}
          aria-label={ta('selectOrderForPdf', { id: order.id })}
          onClick={onSelectToggle}
          className={`flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full border-0 transition-colors max-md:h-9 max-md:w-9 ${
            selected
              ? 'bg-[#dcfce7] text-[#16a34a] ring-2 ring-[#16a34a]/35 dark:bg-[#14532d]/60 dark:text-[#4ade80] dark:ring-[#4ade80]/40'
              : 'bg-brand/10 text-brand hover:bg-brand/20 dark:bg-brand/20'
          }`}
        >
          {selected ? (
            <Check size={19} strokeWidth={2.75} className="max-md:h-4 max-md:w-4" aria-hidden />
          ) : (
            <ShoppingBag size={18} className="max-md:h-4 max-md:w-4" aria-hidden />
          )}
        </button>
        <button
          type="button"
          aria-expanded={open}
          onClick={onToggle}
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-4 border-0 bg-transparent p-0 text-left max-md:gap-2"
        >
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] font-bold text-ink md:truncate max-md:break-words max-md:text-[11.5px] max-md:leading-snug">
              {customerLabel ? (
                <>
                  {customerLabel} · <span className="whitespace-nowrap">{order.id}</span>
                </>
              ) : (
                order.id
              )}
            </span>
            <span className="block text-xs text-muted max-md:mt-0.5 max-md:text-[10.5px] max-md:leading-snug">
              {dateOnly(order.createdAt)} · {time(order.createdAt)} · {order.items.length} {order.items.length === 1 ? ta('productWord') : ta('productsWord')} · {u} {u === 1 ? ta('unitWord') : ta('unitsWord')}
              {shopName && (
                <>
                  {' · '}
                  <span className="inline-flex items-center gap-1 align-middle font-semibold text-ink/80">
                    <Store size={11} aria-hidden className="shrink-0 text-brand max-md:h-2.5 max-md:w-2.5" />
                    {shopName}
                  </span>
                </>
              )}
            </span>
          </span>
          <span className="whitespace-nowrap text-[16px] font-extrabold text-ink max-md:text-[13px]">{inr(order.total)}</span>
          <ChevronDown size={18} aria-hidden className={`shrink-0 text-muted transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
      </div>

      {open && (
        <div className="border-t border-[#ececf0] px-4 pb-4 pt-3 dark:border-[#45464c]">
          {(extraShop || extraPhone || extraEmail) && (
            <div className="mb-3 flex flex-wrap gap-x-5 gap-y-1 rounded-lg bg-[#fafafa] px-3 py-2 text-xs dark:bg-[#2a2b30]">
              {extraShop && <span><span className="text-muted">{ta('lblShop')}: </span><strong className="text-ink">{extraShop}</strong></span>}
              {extraPhone && <span><span className="text-muted">{ta('lblPhone')}: </span><strong className="text-ink">{extraPhone}</strong></span>}
              {extraEmail && <span><span className="text-muted">{ta('lblEmail')}: </span><strong className="text-ink">{extraEmail}</strong></span>}
            </div>
          )}
          <div className="overflow-x-auto">
            <table className="w-full min-w-[480px] border-collapse text-[13px]">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-wide text-muted">
                  <th className="pb-2 font-semibold">{ta('colProduct')}</th>
                  <th className="pb-2 text-right font-semibold">{ta('colQty')}</th>
                  <th className="pb-2 text-right font-semibold">{ta('colPrice')}</th>
                  <th className="pb-2 text-right font-semibold">{ta('colAmount')}</th>
                </tr>
              </thead>
              <tbody>
                {order.items.map((i) => {
                  const isEditing = editItemId === i.id
                  const trimmed = priceDraft.trim()
                  const draftValid = isEditing && /^\d+(\.\d{1,2})?$/.test(trimmed) && Number(trimmed) >= 0 && Number(trimmed) <= MAX_PRICE
                  const shownUnit = draftValid ? Number(trimmed) : i.price

                  const isEditingQty = editQtyItemId === i.id
                  const trimmedQty = qtyDraft.trim()
                  const qtyDraftValid = isEditingQty && /^\d+$/.test(trimmedQty) && Number(trimmedQty) >= 1 && Number(trimmedQty) <= 999
                  const shownQty = qtyDraftValid ? Number(trimmedQty) : i.qty
                  return (
                    <tr key={i.id} className="border-t border-[#f1f1f4] dark:border-[#45464c]">
                      <td className="py-2 pr-3 text-ink">
                        <span className="font-semibold">{i.name}</span>
                        <span className="block text-xs text-muted">{i.company}{i.size && i.size !== '0' ? ` · ${i.size}` : ''}</span>
                      </td>
                      <td className="py-2 text-right text-ink">
                        {isEditingQty ? (
                          <div className="inline-flex flex-col items-end gap-1">
                            <div className="inline-flex items-center gap-1">
                              <input
                                type="text"
                                inputMode="numeric"
                                autoFocus
                                value={qtyDraft}
                                disabled={savingQty}
                                aria-label={`Edit quantity for ${i.name}`}
                                aria-invalid={!!qtyErr}
                                onChange={(e) => {
                                  setQtyDraft(e.target.value)
                                  if (qtyErr) setQtyErr('')
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault()
                                    void saveQtyEdit(i.id)
                                  } else if (e.key === 'Escape') {
                                    cancelQtyEdit()
                                  }
                                }}
                                className={`h-7 w-14 rounded-lg border bg-white px-2 text-right text-[12.5px] font-semibold text-ink outline-none dark:bg-[#2b2c30] ${
                                  qtyErr ? 'border-[#c62f2c]' : 'border-brand focus:shadow-[0_0_0_2px_rgba(239,83,80,0.18)]'
                                }`}
                              />
                              <button
                                type="button"
                                disabled={savingQty}
                                aria-label={`Save quantity for ${i.name}`}
                                onClick={() => void saveQtyEdit(i.id)}
                                className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border-0 bg-brand text-white transition-colors hover:bg-brand-hover disabled:opacity-50"
                              >
                                <Check size={13} strokeWidth={2.75} aria-hidden />
                              </button>
                              <button
                                type="button"
                                disabled={savingQty}
                                aria-label="Cancel quantity edit"
                                onClick={cancelQtyEdit}
                                className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border-0 bg-black/5 text-muted transition-colors hover:bg-black/10 hover:text-ink dark:bg-white/10"
                              >
                                <X size={13} aria-hidden />
                              </button>
                            </div>
                            {qtyErr && (
                              <span role="alert" className="text-[11px] font-semibold text-[#c62f2c]">
                                {qtyErr}
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="inline-flex items-center justify-end gap-1.5">
                            <span>{i.qty}</span>
                            <button
                              type="button"
                              onClick={() => startQtyEdit(i.id, i.qty)}
                              aria-label={`Edit quantity for ${i.name}`}
                              title={`Edit quantity for ${i.name}`}
                              className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-muted transition-colors hover:bg-brand/10 hover:text-brand"
                            >
                              <Pencil size={12} aria-hidden />
                            </button>
                          </span>
                        )}
                      </td>
                      <td className="py-2 text-right text-ink">
                        {isEditing ? (
                          <div className="inline-flex flex-col items-end gap-1">
                            <div className="inline-flex items-center gap-1">
                              <span className="text-xs font-semibold text-muted">₹</span>
                              <input
                                type="text"
                                inputMode="decimal"
                                autoFocus
                                value={priceDraft}
                                disabled={savingPrice}
                                aria-label={`Edit rate for ${i.name}`}
                                aria-invalid={!!priceErr}
                                onChange={(e) => {
                                  setPriceDraft(e.target.value)
                                  if (priceErr) setPriceErr('')
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault()
                                    void savePriceEdit(i.id)
                                  } else if (e.key === 'Escape') {
                                    cancelPriceEdit()
                                  }
                                }}
                                className={`h-7 w-20 rounded-lg border bg-white px-2 text-right text-[12.5px] font-semibold text-ink outline-none dark:bg-[#2b2c30] ${
                                  priceErr ? 'border-[#c62f2c]' : 'border-brand focus:shadow-[0_0_0_2px_rgba(239,83,80,0.18)]'
                                }`}
                              />
                              <button
                                type="button"
                                disabled={savingPrice}
                                aria-label={`Save rate for ${i.name}`}
                                onClick={() => void savePriceEdit(i.id)}
                                className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border-0 bg-brand text-white transition-colors hover:bg-brand-hover disabled:opacity-50"
                              >
                                <Check size={13} strokeWidth={2.75} aria-hidden />
                              </button>
                              <button
                                type="button"
                                disabled={savingPrice}
                                aria-label="Cancel rate edit"
                                onClick={cancelPriceEdit}
                                className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border-0 bg-black/5 text-muted transition-colors hover:bg-black/10 hover:text-ink dark:bg-white/10"
                              >
                                <X size={13} aria-hidden />
                              </button>
                            </div>
                            {priceErr && (
                              <span role="alert" className="text-[11px] font-semibold text-[#c62f2c]">
                                {priceErr}
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="inline-flex items-center justify-end gap-1.5">
                            <span>{formatINRExact(i.price)}</span>
                            <button
                              type="button"
                              onClick={() => startPriceEdit(i.id, i.price)}
                              aria-label={`Edit rate for ${i.name}`}
                              title={`Edit rate for ${i.name}`}
                              className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-muted transition-colors hover:bg-brand/10 hover:text-brand"
                            >
                              <Pencil size={12} aria-hidden />
                            </button>
                          </span>
                        )}
                      </td>
                      <td className="py-2 text-right font-semibold text-ink">{formatINRExact(shownQty * shownUnit)}</td>
                    </tr>
                  )
                })}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-[#ececf0] dark:border-[#45464c]">
                  <td className="pt-3 font-bold text-ink">{ta('colTotal')}</td>
                  <td className="pt-3 text-right font-semibold text-ink">{u}</td>
                  <td />
                  <td className="pt-3 text-right text-[15px] font-extrabold text-brand">{formatINR(order.total)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
          <div className="mt-4 flex flex-wrap justify-end gap-2">
            <button type="button" onClick={onMove} className={btnSoft}>{ta('moveBtn')} <span aria-hidden className="h-4 w-px shrink-0 bg-current opacity-30" /> <FolderInput size={14} aria-hidden /></button>
            <button type="button" onClick={() => void copy()} className={btnSoft}>{copied ? ta('copiedTick') : ta('copyOrderBtn')} <span aria-hidden className="h-4 w-px shrink-0 bg-current opacity-30" /> <Copy size={14} aria-hidden /></button>
            <button type="button" onClick={onReceipt} className={btnSoft}>{ta('receiptBtn')} <span aria-hidden className="h-4 w-px bg-current opacity-30" /> <ReceiptText size={14} aria-hidden /></button>
            <button
              type="button"
              className={`${btnDanger} !px-4`}
              onClick={async () => {
                if (await confirm({ tone: 'danger', title: ta('deleteOrderTitle', { id: order.id }), message: ta('deleteOrderMsg'), confirmLabel: ta('deleteOrderConfirm') })) deleteOrder(order.id)
              }}
            >
              {ta('deleteBtn')} <span aria-hidden className="h-4 w-px shrink-0 bg-current opacity-30" /> <Trash2 size={14} aria-hidden />
            </button>
          </div>
        </div>
      )}
    </li>
  )
}

export default function OrdersPage() {
  const navigate = useNavigate()
  const { orders, shops, products, settings, refreshOrders, refreshAllOrders, createManualOrder, exportJson, deleteOrdersOlderThan } = useStore()
  const { ta, language } = useAdminI18n()
  const confirm = useConfirm()
  const toast = useToast()
  const locale = language === 'hi' ? 'hi-IN' : language === 'mr' ? 'mr-IN' : 'en-IN'
  const ranges: { key: Range; label: string }[] = [
    { key: 'today', label: ta('rangeToday') },
    { key: '7', label: ta('range7') },
    { key: '30', label: ta('range30') },
    { key: 'all', label: ta('rangeAll') },
  ]
  const [range, setRange] = useState<Range>('all')
  const [q, setQ] = useState('')
  const [openId, setOpenId] = useState<string | null>(null)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set())
  const [pdfBusy, setPdfBusy] = useState<'preview' | 'download' | 'wa' | null>(null)
  const [pdfPreview, setPdfPreview] = useState<CombinedReceiptsPreview | null>(null)
  const [receiptOrder, setReceiptOrder] = useState<Order | null>(null)
  const [movingOrder, setMovingOrder] = useState<Order | null>(null)
  const [bulkMoving, setBulkMoving] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [showManual, setShowManual] = useState(false)
  const [manualItems, setManualItems] = useState<{ id: string; qty: number }[]>([{ id: '', qty: 1 }])
  const [manualName, setManualName] = useState('')
  const [manualShopId, setManualShopId] = useState('')
  const [manualShopName, setManualShopName] = useState('')
  const [manualShopErr, setManualShopErr] = useState('')
  const [manualPhone, setManualPhone] = useState('')
  const [manualEmail, setManualEmail] = useState('')
  const [manualBusy, setManualBusy] = useState(false)
  const [purgeMonths, setPurgeMonths] = useState(6)

  const shopNames = useMemo(() => new Map(shops.map((s) => [s.id, s.name])), [shops])
  const activeProducts = useMemo(() => products.filter((p) => p.active), [products])

  const rows = useMemo(() => {
    const t = q.trim().toLowerCase()
    return orders
      .filter((o) => {
        if (!inRange(o, range)) return false
        if (!t) return true
        const cls = o.shopId ? shopNames.get(o.shopId) ?? '' : ''
        const hay = `${o.id} ${cls} ${o.customer?.name ?? ''} ${o.customer?.shopName ?? ''} ${o.customer?.phone ?? ''} ${o.customer?.email ?? ''} ${o.items.map((i) => `${i.name} ${i.company}`).join(' ')}`.toLowerCase()
        return hay.includes(t)
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  }, [orders, range, q, shopNames])

  const doDeltaRefresh = async () => {
    setRefreshing(true)
    try { await refreshOrders() } finally { setRefreshing(false) }
  }
  const doFullReload = async () => {
    setRefreshing(true)
    try {
      await refreshAllOrders()
      toast.success(ta('allOrdersReloaded'))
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
    if (!manualShopId) {
      setManualShopErr(ta('shopRequiredForOrder'))
      toast.error(ta('shopRequiredForOrder'))
      return
    }
    setManualShopErr('')
    setManualBusy(true)
    try {
      const customer =
        manualName.trim() || manualShopName.trim() || manualPhone.trim() || manualEmail.trim()
          ? {
              ...(manualName.trim() ? { name: manualName.trim() } : {}),
              ...(manualShopName.trim() ? { shopName: manualShopName.trim() } : {}),
              ...(manualPhone.trim() ? { phone: manualPhone.trim() } : {}),
              ...(manualEmail.trim() ? { email: manualEmail.trim() } : {}),
            }
          : undefined
      await createManualOrder({ items: cleanLines, customer, ...(manualShopId ? { shopId: manualShopId } : {}) })
      setManualItems([{ id: '', qty: 1 }])
      setManualName('')
      setManualShopId('')
      setManualShopName('')
      setManualShopErr('')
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
      title: ta('purgeTitle', { n: purgeMonths }),
      message: ta('purgeMsg', { n: purgeMonths }),
      confirmLabel: ta('purgeConfirm'),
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
    const todayStr = ta('rangeToday')
    const yesterdayStr = ta('yesterday')
    const g: { label: string; items: Order[] }[] = []
    for (const o of rows) {
      const label = dayLabel(o.createdAt, todayStr, yesterdayStr, locale)
      const last = g[g.length - 1]
      if (last && last.label === label) last.items.push(o)
      else g.push({ label, items: [o] })
    }
    return g
  }, [rows, ta, locale])

  const totalValue = rows.reduce((s, o) => s + o.total, 0)
  const totalUnits = rows.reduce((s, o) => s + units(o), 0)
  const selectedOrders = useMemo(() => rows.filter((o) => selectedIds.has(o.id)), [rows, selectedIds])
  const sameShopMatchIds = useMemo(() => {
    const keys = new Set(selectedOrders.map((o) => shopMatchKey(o, shopNames)).filter(Boolean))
    if (!keys.size) return []
    return rows.filter((o) => keys.has(shopMatchKey(o, shopNames))).map((o) => o.id)
  }, [rows, selectedOrders, shopNames])
  const hasMoreSameShop = sameShopMatchIds.some((id) => !selectedIds.has(id))

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const pdfBiz = {
    businessName: settings.business.name,
    businessPhone: receiptDisplayPhone(settings.business),
    businessAddress: settings.business.address,
  }

  const ensureReceiptPhone = async (): Promise<boolean> => {
    if (receiptDisplayPhone(settings.business)) return true
    const go = await confirm({
      tone: 'warning',
      title: ta('receiptPhoneMissingTitle'),
      message: ta('receiptPhoneMissingMsg'),
      details: [
        { label: ta('stepLabel', { n: 1 }), value: ta('receiptPhoneStep1') },
        { label: ta('stepLabel', { n: 2 }), value: ta('receiptPhoneStep2') },
        { label: ta('stepLabel', { n: 3 }), value: ta('receiptPhoneStep3') },
      ],
      confirmLabel: ta('goToSettingsBtn'),
      cancelLabel: ta('cancel'),
    })
    if (go) navigate('/admin/settings')
    return false
  }

  const openSingleReceipt = async (o: Order) => {
    if (!(await ensureReceiptPhone())) return
    setReceiptOrder(o)
  }

  const shareCombinedFileOnWhatsApp = async (file: File) => {
    const summary = `Receipts: ${selectedOrders.map((o) => o.id).join(', ')}`
    if (typeof navigator.share === 'function' && navigator.canShare?.({ files: [file] })) {
      await navigator.share({
        files: [file],
        title: `Receipts (${selectedOrders.length})`,
        text: summary,
      })
      return
    }
    downloadPdfFile(file)
    toast.info(`Downloaded ${file.name} — attach it in WhatsApp`)
    window.open(`https://wa.me/?text=${encodeURIComponent(summary)}`, '_blank', 'noopener,noreferrer')
  }

  const handlePreviewCombinedPdf = async () => {
    if (!selectedOrders.length || pdfBusy) return
    if (!(await ensureReceiptPhone())) return
    setPdfBusy('preview')
    try {
      const preview = await generateCombinedReceiptsPreview(selectedOrders, pdfBiz, language)
      setPdfPreview(preview)
    } catch {
      toast.error('Could not generate PDF preview. Please try again.')
    } finally {
      setPdfBusy(null)
    }
  }

  const handleDownloadCombinedPdf = async () => {
    if (!selectedOrders.length || pdfBusy) return
    if (!(await ensureReceiptPhone())) return
    setPdfBusy('download')
    try {
      const file = await generateCombinedReceiptsPdfFile(selectedOrders, pdfBiz, language)
      downloadPdfFile(file)
      toast.success(`Downloaded ${file.name}`)
    } catch {
      toast.error('Could not generate combined PDF. Please try again.')
    } finally {
      setPdfBusy(null)
    }
  }

  const handleShareCombinedWhatsApp = async () => {
    if (!selectedOrders.length || pdfBusy) return
    if (!(await ensureReceiptPhone())) return
    setPdfBusy('wa')
    try {
      const file = await generateCombinedReceiptsPdfFile(selectedOrders, pdfBiz, language)
      await shareCombinedFileOnWhatsApp(file)
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return
      toast.error('Could not prepare combined PDF for WhatsApp.')
    } finally {
      setPdfBusy(null)
    }
  }

  const exportCsv = () => {
    const url = URL.createObjectURL(new Blob([toCsv(rows, shopNames)], { type: 'text/csv;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `orders-${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const tab = (on: boolean) => `h-9 cursor-pointer whitespace-nowrap rounded-full border-0 px-4 text-[13px] font-semibold transition-colors max-md:h-8 max-md:px-3 max-md:text-[12px] ${on ? 'bg-brand text-white shadow-[0_3px_8px_rgba(239,83,80,0.4)]' : 'bg-white text-muted hover:text-ink dark:bg-[#34353a]'}`

  return (
    <div className={`mx-auto flex max-w-[980px] flex-col gap-5 max-md:gap-3.5 ${selectedOrders.length ? 'pb-24' : ''}`}>
      {receiptOrder && (
        <ReceiptDialog order={receiptOrder} onClose={() => setReceiptOrder(null)} />
      )}
      {movingOrder && (
        <MoveOrderDialog order={movingOrder} onClose={() => setMovingOrder(null)} />
      )}
      {bulkMoving && selectedOrders.length > 0 && (
        <MoveOrderDialog
          orders={selectedOrders}
          onClose={() => setBulkMoving(false)}
          onMoved={() => setSelectedIds(new Set())}
        />
      )}
      {pdfPreview && (
        <CombinedReceiptsPreviewDialog
          preview={pdfPreview}
          onClose={() => setPdfPreview(null)}
          onDownload={(file) => {
            downloadPdfFile(file)
            toast.success(`Downloaded ${file.name}`)
          }}
          onShareWhatsApp={async (file) => {
            try {
              await shareCombinedFileOnWhatsApp(file)
            } catch (err) {
              if (err instanceof DOMException && err.name === 'AbortError') return
              toast.error('Could not prepare combined PDF for WhatsApp.')
            }
          }}
        />
      )}
      <div className="grid grid-cols-3 gap-3 max-md:grid-cols-2 max-md:gap-2">
        {[
          { label: ta('statOrders'), value: String(rows.length), Icon: ShoppingBag, tone: 'bg-brand/10 text-brand dark:bg-brand/20' },
          { label: ta('statUnitsOrdered'), value: String(totalUnits), Icon: Package, tone: 'bg-[#dff5e8] text-[#1c6b3c] dark:bg-[#1d3a2a] dark:text-[#7fd6a1]' },
          { label: ta('statOrderValue'), value: inr(totalValue), Icon: IndianRupee, tone: 'bg-[#e3effd] text-[#17519c] dark:bg-[#1c3350] dark:text-[#8fbcf5]' },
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
        <label className="relative block min-w-[220px] flex-1 max-md:w-full max-md:min-w-0 max-md:basis-full">
          <Search size={15} aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={ta('searchOrdersPlaceholder')} aria-label={ta('searchOrdersPlaceholder')} className="h-10 w-full rounded-full border border-transparent bg-white pl-10 pr-4 text-[13px] text-ink outline-none focus:border-brand dark:bg-[#34353a]" />
        </label>
        <button type="button" onClick={() => setShowManual((v) => !v)} className={btnPrimary} title={ta('addOrderBtn')}>{ta('addOrderBtn')} <span aria-hidden className="h-4 w-px shrink-0 bg-white/40" /> <Plus size={15} aria-hidden /></button>
        <button type="button" disabled={refreshing} onClick={() => void doDeltaRefresh()} className={btnSoft} title={ta('refreshBtn')}>{ta('refreshBtn')} <span aria-hidden className="h-4 w-px shrink-0 bg-current opacity-30" /> <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} aria-hidden /></button>
        <button type="button" disabled={refreshing} onClick={() => void doFullReload()} className={btnSoft} title={ta('reloadAllBtn')}>{ta('reloadAllBtn')} <span aria-hidden className="h-4 w-px shrink-0 bg-current opacity-30" /> <RotateCcw size={14} aria-hidden /></button>
        <button type="button" onClick={exportCsv} disabled={!rows.length} className={btnSoft} title={ta('exportBtn')}>{ta('exportBtn')} <span aria-hidden className="h-4 w-px shrink-0 bg-current opacity-30" /> <Download size={15} aria-hidden /></button>
      </div>

      {showManual && (
        <form onSubmit={(e) => void submitManualOrder(e)} className="rounded-2xl border border-[#ececf0] bg-white p-5 shadow-[0_1px_3px_rgba(0,0,0,0.04)] dark:border-[#45464c] dark:bg-[#34353a]">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="m-0 text-[15px] font-bold text-ink">{ta('manualOrderHeading')}</h2>
            <button type="button" onClick={() => setShowManual(false)} className="cursor-pointer border-0 bg-transparent text-xs font-semibold text-muted hover:text-ink">{ta('cancel')}</button>
          </div>
          <div className="flex flex-col gap-2.5">
            {manualItems.map((line, idx) => (
              <div key={idx} className="flex flex-wrap items-center gap-2">
                <select
                  value={line.id}
                  onChange={(e) => setManualItems((list) => list.map((x, j) => (j === idx ? { ...x, id: e.target.value } : x)))}
                  aria-label={ta('colProduct')}
                  className="h-10 min-w-[200px] flex-1 rounded-xl border border-line bg-[#fafafa] px-3 text-[13px] text-ink dark:bg-[#2a2b30]"
                >
                  <option value="">{ta('selectActiveProduct')}</option>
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
                  aria-label={ta('colQty')}
                  className="h-10 w-24 rounded-xl border border-line bg-[#fafafa] px-3 text-[13px] text-ink dark:bg-[#2a2b30]"
                />
                {manualItems.length > 1 && (
                  <button type="button" onClick={() => setManualItems((list) => list.filter((_, j) => j !== idx))} className="cursor-pointer rounded-xl border border-line bg-transparent px-3 py-2 text-xs text-muted hover:text-[#c62f2c]">{ta('removeBtn')}</button>
                )}
              </div>
            ))}
            <button type="button" onClick={() => setManualItems((list) => [...list, { id: '', qty: 1 }])} className="w-fit cursor-pointer border-0 bg-transparent p-0 text-xs font-semibold text-brand hover:underline">{ta('addAnotherItem')}</button>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-2.5 max-sm:grid-cols-1">
            <div className="col-span-2 max-sm:col-span-1">
              <span className="mb-1 block text-[12px] font-bold text-ink">
                {ta('shopNameLabel')} <span className="text-[#c62f2c]" aria-hidden>*</span>
              </span>
              <ShopSelect
                value={manualShopId}
                allowEmpty={false}
                invalid={!!manualShopErr}
                onChange={(shop) => {
                  setManualShopId(shop?.id ?? '')
                  setManualShopName(shop?.name ?? '')
                  if (manualShopErr) setManualShopErr('')
                }}
                ariaLabel={ta('shopNameLabel')}
              />
              {manualShopErr && (
                <p role="alert" className="m-0 mt-1 text-[11.5px] font-semibold text-[#c62f2c]">
                  {manualShopErr}
                </p>
              )}
            </div>
            <input value={manualName} onChange={(e) => setManualName(e.target.value)} placeholder={ta('custNameOpt')} className="h-10 rounded-xl border border-line bg-[#fafafa] px-3 text-[13px] text-ink dark:bg-[#2a2b30]" />
            <input value={manualPhone} onChange={(e) => setManualPhone(e.target.value)} placeholder={ta('custPhoneOpt')} className="h-10 rounded-xl border border-line bg-[#fafafa] px-3 text-[13px] text-ink dark:bg-[#2a2b30]" />
            <input value={manualEmail} onChange={(e) => setManualEmail(e.target.value)} placeholder={ta('custEmailOpt')} className="col-span-2 h-10 rounded-xl border border-line bg-[#fafafa] px-3 text-[13px] text-ink dark:bg-[#2a2b30] max-sm:col-span-1" />
          </div>
          <div className="mt-4 flex justify-end">
            <button type="submit" disabled={manualBusy} className={btnPrimary}>{manualBusy ? ta('savingOrder') : ta('saveOrderBtn')}</button>
          </div>
        </form>
      )}

      <div className="-mt-1 flex flex-wrap items-center justify-between gap-2">
        <div role="group" aria-label={ta('rangeAll')} className="flex gap-2 overflow-x-auto pb-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {ranges.map((r) => (
            <button key={r.key} type="button" aria-pressed={range === r.key} onClick={() => setRange(r.key)} className={tab(range === r.key)}>
              {r.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2 text-xs text-muted">
          <label className="flex items-center gap-1.5">
            <span>{ta('deleteOlderThan')}</span>
            <select value={purgeMonths} onChange={(e) => setPurgeMonths(Number(e.target.value))} aria-label={ta('deleteOlderThan')} className="h-8 rounded-lg border border-line bg-white px-2 text-xs text-ink dark:bg-[#34353a]">
              <option value={3}>{ta('months3')}</option>
              <option value={6}>{ta('months6')}</option>
              <option value={12}>{ta('months12')}</option>
            </select>
          </label>
          <button type="button" onClick={() => void runRetentionPurge()} className="h-8 cursor-pointer rounded-lg border border-[#c62f2c]/30 bg-[#fdeaea] px-2.5 text-xs font-semibold text-[#c62f2c] hover:bg-[#fbd5d5]">{ta('cleanUpBtn')}</button>
        </div>
      </div>

      {groups.length === 0 ? (
        <p className="m-0 flex flex-col items-center gap-2 rounded-2xl bg-white py-16 text-[14px] text-muted dark:bg-[#34353a]"><ShoppingBag size={26} aria-hidden /> {ta('noOrdersMatch')}</p>
      ) : (
        groups.map((g) => (
          <section key={g.label} aria-label={g.label}>
            <h2 className="mb-2 mt-0 px-1 text-[12px] font-bold uppercase tracking-[0.1em] text-muted">{g.label}</h2>
            <ul className="m-0 flex list-none flex-col gap-2 p-0">
              {g.items.map((o) => (
                <OrderRow
                  key={o.id}
                  order={o}
                  open={openId === o.id}
                  selected={selectedIds.has(o.id)}
                  shopName={o.shopId ? shopNames.get(o.shopId) : undefined}
                  onToggle={() => setOpenId(openId === o.id ? null : o.id)}
                  onSelectToggle={() => toggleSelect(o.id)}
                  onReceipt={() => void openSingleReceipt(o)}
                  onMove={() => setMovingOrder(o)}
                />
              ))}
            </ul>
          </section>
        ))
      )}

      {selectedOrders.length > 0 && (
        <div
          role="region"
          aria-label={ta('ordersSelected', { n: selectedOrders.length })}
          className="fixed bottom-4 left-1/2 z-40 flex w-[calc(100%-24px)] max-w-[940px] -translate-x-1/2 flex-wrap items-center justify-center gap-x-4 gap-y-2.5 rounded-2xl border border-[#ececf0] bg-white/95 px-4 py-3 shadow-[0_12px_36px_rgba(0,0,0,0.18)] backdrop-blur-md dark:border-[#45464c] dark:bg-[#2c2d32]/95 max-sm:px-3 max-sm:py-2.5 lg:left-[calc(50%+132px)] lg:max-w-[min(940px,calc(100%-296px))]"
        >
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#dcfce7] px-3 py-1 text-[12.5px] font-bold text-[#15803d] dark:bg-[#14532d]/60 dark:text-[#4ade80]">
              <Check size={14} strokeWidth={2.75} aria-hidden />
              {ta('ordersSelected', { n: selectedOrders.length })}
            </span>
            {hasMoreSameShop && (
              <button
                type="button"
                onClick={() => setSelectedIds((prev) => new Set([...prev, ...sameShopMatchIds]))}
                className="cursor-pointer rounded-full border border-brand/40 bg-brand/10 px-2.5 py-1 text-[12px] font-semibold text-brand transition-colors hover:bg-brand hover:text-white dark:bg-brand/20"
              >
                {ta('selectSameShop', { n: sameShopMatchIds.length })}
              </button>
            )}
            {selectedOrders.length < rows.length && (
              <button
                type="button"
                onClick={() => setSelectedIds(new Set(rows.map((o) => o.id)))}
                className="cursor-pointer border-0 bg-transparent px-1.5 py-1 text-[12.5px] font-semibold text-ink hover:text-brand"
              >
                {ta('selectAllVisible')}
              </button>
            )}
            <button
              type="button"
              onClick={() => setSelectedIds(new Set())}
              className="cursor-pointer border-0 bg-transparent px-1.5 py-1 text-[12.5px] font-semibold text-muted hover:text-ink"
            >
              {ta('clearSelection')}
            </button>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 max-sm:gap-1.5">
            <button
              type="button"
              disabled={pdfBusy !== null}
              onClick={() => setBulkMoving(true)}
              className={`${btnSoft} !h-9 !rounded-full !px-3.5 !text-[12.5px] max-sm:!px-3 max-sm:!text-[12px]`}
            >
              {ta('moveBtn')} <span aria-hidden className="h-4 w-px bg-current opacity-30" /> <FolderInput size={14} aria-hidden />
            </button>
            <button
              type="button"
              disabled={pdfBusy !== null}
              onClick={() => void handlePreviewCombinedPdf()}
              className={`${btnSoft} !h-9 !rounded-full !px-3.5 !text-[12.5px] max-sm:!px-3 max-sm:!text-[12px]`}
            >
              {pdfBusy === 'preview' ? ta('preparingPdf') : ta('previewPdf')} <span aria-hidden className="h-4 w-px bg-current opacity-30" /> <Eye size={14} aria-hidden />
            </button>
            <button
              type="button"
              disabled={pdfBusy !== null}
              onClick={() => void handleShareCombinedWhatsApp()}
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border-0 bg-[#25D366]/15 px-3.5 text-[12.5px] font-semibold text-[#15803d] transition-colors hover:bg-[#25D366] hover:text-white disabled:cursor-wait disabled:opacity-60 dark:bg-[#25D366]/20 dark:text-[#4ade80] dark:hover:text-white max-sm:px-3 max-sm:text-[12px]"
            >
              {pdfBusy === 'wa' ? ta('preparingPdf') : ta('shareWhatsApp')} <span aria-hidden className="h-4 w-px bg-current opacity-30" /> <MessageCircle size={14} aria-hidden />
            </button>
            <button
              type="button"
              disabled={pdfBusy !== null}
              onClick={() => void handleDownloadCombinedPdf()}
              className={`${btnPrimary} !h-9 !px-4 !text-[12.5px] max-sm:!px-3 max-sm:!text-[12px]`}
            >
              {pdfBusy === 'download' ? ta('preparingPdf') : ta('downloadCombinedPdf')} <span aria-hidden className="h-4 w-px shrink-0 bg-white/40" /> <Download size={14} aria-hidden />
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
