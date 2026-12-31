import {
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  Copy,
  Eye,
  Globe,
  LayoutGrid,
  MessageCircle,
  Minus,
  Pencil,
  Plus,
  ReceiptText,
  RotateCcw,
  Search,
  SearchX,
  ShoppingBag,
  ShoppingCart,
  Tag,
  Trash2,
  UserRound,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import ReceiptDialog from '../../components/Order/ReceiptDialog'
import ProductZoomModal from '../../components/Shop/ProductZoomModal'
import { useConfirm } from '../../components/ui/ConfirmDialog'
import HighlightText from '../../components/ui/HighlightText'
import QtyInput from '../../components/ui/QtyInput'
import { useToast } from '../../components/ui/Toast'
import { useAdminI18n } from '../../i18n/adminTranslations'
import {
  calcBillTotals,
  formatINR,
  formatINRExact,
  formatRoundOff,
  toPaise,
} from '../../lib/format'
import { downloadPdfFile, generateReceiptPdfFile, receiptDisplayPhone } from '../../lib/receiptPdf'
import { whatsappUrl, whatsappWebUrl } from '../../lib/links'
import { buildBasketMessage } from '../../lib/order'
import { MAX_PRICE } from '../../lib/validation'
import { useStore } from '../../store/StoreContext'
import type { Order, OrderCustomerInfo, Product } from '../../store/types'
import { btnDanger, btnPrimary, btnSoft, Card } from '../ui/Card'
import ShopSelect from '../ui/ShopSelect'
import Select from '../ui/Select'

const DRAFT_KEY = 'rt-admin-order-cart'

interface DraftCartState {
  qtys: Record<string, number>
  /** Raw string drafts for unit price overrides (keyed by product id). */
  priceDrafts: Record<string, string>
}

const emptyDraft = (): DraftCartState => ({ qtys: {}, priceDrafts: {} })

function loadDraft(): DraftCartState {
  try {
    const raw = sessionStorage.getItem(DRAFT_KEY)
    if (!raw) return emptyDraft()
    const parsed = JSON.parse(raw) as Partial<DraftCartState>
    const qtys: Record<string, number> = {}
    if (parsed.qtys && typeof parsed.qtys === 'object' && !Array.isArray(parsed.qtys)) {
      for (const [k, v] of Object.entries(parsed.qtys)) {
        if (typeof v === 'number' && Number.isFinite(v) && v >= 1) {
          qtys[k] = Math.min(999, Math.floor(v))
        }
      }
    }
    const priceDrafts: Record<string, string> = {}
    if (parsed.priceDrafts && typeof parsed.priceDrafts === 'object' && !Array.isArray(parsed.priceDrafts)) {
      for (const [k, v] of Object.entries(parsed.priceDrafts)) {
        if (typeof v === 'string' && k in qtys) {
          priceDrafts[k] = v
        }
      }
    }
    return { qtys, priceDrafts }
  } catch {
    return emptyDraft()
  }
}

function parseUnitPriceDraft(draft: string | undefined, fallback: number): { value: number; valid: boolean; overridden: boolean } {
  if (draft === undefined) return { value: fallback, valid: true, overridden: false }
  const trimmed = draft.trim()
  if (trimmed === '') return { value: NaN, valid: false, overridden: true }
  // Reject >2 decimal places (paise) so frontend, backend, and receipt always match exactly.
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) return { value: NaN, valid: false, overridden: true }
  const num = Number(trimmed)
  if (!Number.isFinite(num) || num < 0 || num > MAX_PRICE) {
    return { value: NaN, valid: false, overridden: true }
  }
  const rounded = toPaise(num) / 100
  const overridden = toPaise(rounded) !== toPaise(fallback)
  return { value: rounded, valid: true, overridden }
}

const stepBtn =
  'flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-white text-brand shadow-[0_1px_3px_rgba(0,0,0,0.15)] transition-all hover:bg-brand hover:text-white active:scale-90 dark:bg-[#2b2c30] dark:hover:bg-brand max-md:h-7 max-md:w-7'

const inputCls =
  'h-10 w-full rounded-xl border border-line bg-white px-3 text-[13px] text-ink outline-none transition-all focus:border-brand focus:shadow-[0_0_0_3px_rgba(239,83,80,0.15)] dark:bg-[#2b2c30]'

export default function CreateOrderPage() {
  const navigate = useNavigate()
  const { products, brands, categories, settings, offline, createAdminOrder } = useStore()
  const { ta, language } = useAdminI18n()
  const confirm = useConfirm()
  const toast = useToast()

  const [view, setView] = useState<'browse' | 'basket'>('browse')
  const [cart, setCart] = useState<DraftCartState>(loadDraft)
  const [q, setQ] = useState('')
  const [brand, setBrand] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [zoomProduct, setZoomProduct] = useState<Product | null>(null)

  const [showCustomer, setShowCustomer] = useState(true)
  const [custName, setCustName] = useState('')
  const [custShopId, setCustShopId] = useState('')
  const [custShopName, setCustShopName] = useState('')
  const [custPhone, setCustPhone] = useState('')
  const [custEmail, setCustEmail] = useState('')
  const [custErrors, setCustErrors] = useState<{ shop?: string; phone?: string; email?: string }>({})
  const [submitting, setSubmitting] = useState(false)
  const [placedOrder, setPlacedOrder] = useState<Order | null>(null)
  const [receiptOpen, setReceiptOpen] = useState(false)
  const [copiedMsg, setCopiedMsg] = useState(false)
  const [sharingWa, setSharingWa] = useState(false)

  useEffect(() => {
    try {
      if (Object.keys(cart.qtys).length === 0) {
        sessionStorage.removeItem(DRAFT_KEY)
      } else {
        sessionStorage.setItem(DRAFT_KEY, JSON.stringify(cart))
      }
    } catch {
      /* ignore storage errors */
    }
  }, [cart])

  const activeProducts = useMemo(() => products.filter((p) => p.active), [products])
  const productById = useMemo(() => new Map(activeProducts.map((p) => [p.id, p])), [activeProducts])
  const logoOf = useMemo(() => new Map(brands.map((b) => [b.name, b.logo])), [brands])

  const brandNames = useMemo(() => [...new Set(activeProducts.map((p) => p.company))].sort(), [activeProducts])
  const brandOptions = useMemo(
    () => [
      { value: '', label: `${ta('coAllBrands')} (${brandNames.length})` },
      ...brandNames.map((b) => ({ value: b, label: `${b} (${activeProducts.filter((p) => p.company === b).length})` })),
    ],
    [activeProducts, brandNames, ta],
  )
  const categoryOptions = useMemo(
    () => [
      { value: '', label: `${ta('coAllCategories')} (${categories.length})` },
      ...categories.map((c) => ({ value: c.id, label: c.name })),
    ],
    [categories, ta],
  )

  const filteredProducts = useMemo(() => {
    const term = q.trim().toLowerCase()
    return activeProducts.filter(
      (p) =>
        (!brand || p.company === brand) &&
        (!categoryId || p.categoryId === categoryId) &&
        (!term || `${p.name} ${p.company} ${p.description}`.toLowerCase().includes(term)),
    )
  }, [activeProducts, q, brand, categoryId])

  const setQty = useCallback((id: string, qty: number) => {
    setCart((prev) => {
      const nextQtys = { ...prev.qtys }
      const nextPrices = { ...prev.priceDrafts }
      if (qty <= 0) {
        delete nextQtys[id]
        delete nextPrices[id]
      } else {
        nextQtys[id] = Math.min(999, Math.floor(qty))
      }
      return { qtys: nextQtys, priceDrafts: nextPrices }
    })
  }, [])

  const setPriceDraft = useCallback((id: string, raw: string) => {
    setCart((prev) => ({
      ...prev,
      priceDrafts: { ...prev.priceDrafts, [id]: raw },
    }))
  }, [])

  const resetPrice = useCallback((id: string) => {
    setCart((prev) => {
      if (!(id in prev.priceDrafts)) return prev
      const nextPrices = { ...prev.priceDrafts }
      delete nextPrices[id]
      return { ...prev, priceDrafts: nextPrices }
    })
  }, [])

  const clearBasket = useCallback(async () => {
    const ok = await confirm({
      tone: 'warning',
      title: ta('coClearBasketTitle'),
      message: ta('coClearBasketMsg'),
      confirmLabel: ta('coClearBasketConfirm'),
    })
    if (!ok) return
    setCart(emptyDraft())
    setView('browse')
  }, [confirm, ta])

  const basketRows = useMemo(() => {
    return Object.entries(cart.qtys)
      .map(([id, qty]) => {
        const product = productById.get(id)
        if (!product || qty < 1) return null
        const parsed = parseUnitPriceDraft(cart.priceDrafts[id], product.price)
        return {
          product,
          qty,
          draft: cart.priceDrafts[id],
          effectivePrice: parsed.valid ? parsed.value : 0,
          priceValid: parsed.valid,
          overridden: parsed.overridden,
        }
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
  }, [cart, productById])

  const totalUnits = basketRows.reduce((s, r) => s + r.qty, 0)
  const adjustedCount = basketRows.filter((r) => r.overridden && r.priceValid).length
  const hasInvalidPrice = basketRows.some((r) => !r.priceValid)

  const originalSubtotalPaise = basketRows.reduce((s, r) => s + toPaise(r.product.price) * r.qty, 0)
  const originalSubtotal = originalSubtotalPaise / 100
  const bill = useMemo(
    () => calcBillTotals(basketRows.map((r) => ({ price: r.priceValid ? r.effectivePrice : r.product.price, qty: r.qty }))),
    [basketRows],
  )
  const adjustmentPaise = bill.subtotalPaise - originalSubtotalPaise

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

  const handleOpenReceipt = async () => {
    if (!(await ensureReceiptPhone())) return
    setReceiptOpen(true)
  }

  const handlePlaceOrder = async () => {
    if (!basketRows.length || submitting) return
    if (hasInvalidPrice) {
      toast.error(ta('coFixPricesError'))
      return
    }
    const phone = custPhone.trim()
    const email = custEmail.trim()
    const errs: { shop?: string; phone?: string; email?: string } = {}
    if (!custShopId) errs.shop = ta('shopRequiredForOrder')
    if (phone && phone.replace(/\D/g, '').length < 7) errs.phone = ta('coInvalidPhone')
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errs.email = ta('coInvalidEmail')
    setCustErrors(errs)
    if (errs.shop || errs.phone || errs.email) {
      if (errs.phone || errs.email) setShowCustomer(true)
      toast.error(errs.shop || errs.phone || errs.email || '')
      return
    }

    const name = custName.trim()
    const shopName = custShopName.trim()
    const customer: OrderCustomerInfo | undefined =
      name || shopName || phone || email
        ? {
            ...(name ? { name } : {}),
            ...(shopName ? { shopName } : {}),
            ...(phone ? { phone } : {}),
            ...(email ? { email } : {}),
          }
        : undefined

    setSubmitting(true)
    // Open WhatsApp tab inside the tap gesture so browsers don't block it; redirect once the order is saved.
    const tab = window.open('', '_blank')
    try {
      const created = await createAdminOrder({
        items: basketRows.map((r) =>
          r.overridden ? { id: r.product.id, qty: r.qty, price: r.effectivePrice } : { id: r.product.id, qty: r.qty },
        ),
        customer,
        ...(custShopId ? { shopId: custShopId } : {}),
      })
      const mrpById = new Map(products.map((p) => [p.id, p.mrp]))
      const autoText = buildBasketMessage(
        created.items.map((i) => ({
          id: i.id,
          name: i.name,
          company: i.company,
          size: i.size,
          price: i.price,
          qty: i.qty,
          mrp: mrpById.get(i.id),
        })),
        settings.business,
        settings.whatsapp,
        created.id,
        new Date(created.createdAt),
        created.customer,
      )
      const autoWaUrl = whatsappUrl(settings, autoText)
      if (tab && !tab.closed) tab.location.href = autoWaUrl

      setPlacedOrder(created)
      setCart(emptyDraft())
      setCustName('')
      setCustShopId('')
      setCustShopName('')
      setCustPhone('')
      setCustEmail('')
      setCustErrors({})
    } catch (err) {
      tab?.close()
      toast.error((err as Error).message || 'Could not place order')
    } finally {
      setSubmitting(false)
    }
  }

  const startNewOrder = () => {
    setPlacedOrder(null)
    setReceiptOpen(false)
    setCopiedMsg(false)
    setView('browse')
  }

  // ── Confirmation state after order is placed ───────────────────────────────
  if (placedOrder) {
    const placedUnits = placedOrder.items.reduce((s, i) => s + i.qty, 0)
    const mrpById = new Map(products.map((p) => [p.id, p.mrp]))
    const msgItems = placedOrder.items.map((i) => ({
      id: i.id,
      name: i.name,
      company: i.company,
      size: i.size,
      price: i.price,
      qty: i.qty,
      mrp: mrpById.get(i.id),
    }))
    const waText = buildBasketMessage(
      msgItems,
      settings.business,
      settings.whatsapp,
      placedOrder.id,
      new Date(placedOrder.createdAt),
      placedOrder.customer,
    )
    const waUrl = whatsappUrl(settings, waText)
    const waWebUrl = whatsappWebUrl(settings, waText)

    const sharePdfToWhatsApp = async () => {
      if (sharingWa) return
      setSharingWa(true)
      try {
        const file = await generateReceiptPdfFile(
          placedOrder,
          {
            businessName: settings.business.name,
            businessPhone: receiptDisplayPhone(settings.business),
            businessAddress: settings.business.address,
          },
          language,
        )
        if (typeof navigator.share === 'function' && navigator.canShare?.({ files: [file] })) {
          await navigator.share({
            files: [file],
            title: `Receipt ${placedOrder.id}`,
            text: waText,
          })
          return
        }
        downloadPdfFile(file)
        toast.info(`Downloaded ${file.name} — attach it in WhatsApp`)
        window.open(waUrl, '_blank', 'noopener,noreferrer')
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return
        toast.error('Could not prepare PDF receipt. Opening WhatsApp message instead.')
        window.open(waUrl, '_blank', 'noopener,noreferrer')
      } finally {
        setSharingWa(false)
      }
    }

    const copyWaMessage = async () => {
      try {
        await navigator.clipboard.writeText(waText)
      } catch {
        const el = document.createElement('textarea')
        el.value = waText
        document.body.appendChild(el)
        el.select()
        document.execCommand('copy')
        el.remove()
      }
      setCopiedMsg(true)
      toast.success(`Order ${placedOrder.id} copied`)
      setTimeout(() => setCopiedMsg(false), 2500)
    }

    return (
      <div className="mx-auto max-w-[560px] py-4">
        {receiptOpen && <ReceiptDialog order={placedOrder} onClose={() => setReceiptOpen(false)} />}
        <Card className="p-7 text-center max-md:p-5">
          <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-[#dff5e8] text-[#1c6b3c] dark:bg-[#1d3a2a] dark:text-[#7fd6a1]">
            <CheckCircle2 size={34} aria-hidden />
          </span>
          <h2 className="m-0 mt-4 text-[22px] font-extrabold text-ink max-md:text-[19px]">{ta('coOrderPlacedTitle')}</h2>
          <p className="m-0 mt-1.5 text-[13.5px] text-muted">{ta('coOrderPlacedSub', { id: placedOrder.id })}</p>

          <dl className="m-0 mt-5 divide-y divide-[#ececf0] overflow-hidden rounded-xl border border-[#ececf0] bg-[#faf7f7] text-left text-[13px] dark:divide-[#45464c] dark:border-[#45464c] dark:bg-[#2b2c30]">
            <div className="flex justify-between px-4 py-2.5">
              <dt className="text-muted">{ta('statOrders')}</dt>
              <dd className="m-0 font-bold text-ink">{placedOrder.id}</dd>
            </div>
            {(placedOrder.customer?.name || placedOrder.customer?.shopName) && (
              <div className="flex justify-between px-4 py-2.5">
                <dt className="text-muted">{ta('lblName')}</dt>
                <dd className="m-0 font-semibold text-ink">
                  {[placedOrder.customer?.name, placedOrder.customer?.shopName].filter(Boolean).join(' · ')}
                </dd>
              </div>
            )}
            <div className="flex justify-between px-4 py-2.5">
              <dt className="text-muted">{ta('statUnitsOrdered')}</dt>
              <dd className="m-0 font-semibold text-ink">
                {placedOrder.items.length} {placedOrder.items.length === 1 ? ta('productWord') : ta('productsWord')} · {placedUnits}{' '}
                {placedUnits === 1 ? ta('unitWord') : ta('unitsWord')}
              </dd>
            </div>
            <div className="flex justify-between px-4 py-3 text-[15px]">
              <dt className="font-bold text-ink">{ta('colTotal')}</dt>
              <dd className="m-0 font-extrabold text-brand">{formatINR(placedOrder.total)}</dd>
            </div>
          </dl>

          <div className="mt-5 flex flex-col gap-2.5">
            <button
              type="button"
              disabled={sharingWa}
              onClick={() => void sharePdfToWhatsApp()}
              className="flex h-[46px] w-full cursor-pointer items-center justify-center gap-2 rounded-full border-0 bg-[#25D366] text-sm font-semibold text-white shadow-[0_4px_12px_rgba(37,211,102,0.35)] transition-colors hover:bg-[#1ebe5d] disabled:cursor-wait disabled:opacity-60"
            >
              {sharingWa ? ta('preparingPdf') : ta('coSendWhatsApp')} <span aria-hidden className="h-4 w-px shrink-0 bg-white/50" /> <MessageCircle size={16} aria-hidden />
            </button>
            <div className="grid grid-cols-2 gap-2.5">
              <a
                href={waWebUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={`${btnSoft} !px-3 no-underline`}
              >
                {ta('coWhatsAppWeb')} <span aria-hidden className="h-4 w-px shrink-0 bg-current opacity-30" /> <Globe size={14} aria-hidden />
              </a>
              <button type="button" onClick={() => void copyWaMessage()} className={`${btnSoft} !px-3`}>
                {copiedMsg ? ta('copiedTick') : ta('copyOrderBtn')} <span aria-hidden className="h-4 w-px shrink-0 bg-current opacity-30" /> <Copy size={14} aria-hidden />
              </button>
            </div>
            <button type="button" onClick={() => void handleOpenReceipt()} className={`${btnPrimary} w-full`}>
              {ta('coViewReceipt')} <span aria-hidden className="h-4 w-px shrink-0 bg-white/40" /> <ReceiptText size={15} aria-hidden />
            </button>
            <div className="grid grid-cols-2 gap-2.5">
              <button type="button" onClick={startNewOrder} className={`${btnSoft} !px-3`}>
                {ta('coNewOrder')} <span aria-hidden className="h-4 w-px shrink-0 bg-current opacity-30" /> <ShoppingCart size={15} aria-hidden />
              </button>
              <button type="button" onClick={() => navigate('/admin/orders')} className={`${btnSoft} !px-3`}>
                {ta('coGoToOrders')}
              </button>
            </div>
          </div>
        </Card>
      </div>
    )
  }

  // ── Basket & Admin Price Adjustment View ───────────────────────────────────
  if (view === 'basket') {
    return (
      <div className="mx-auto flex max-w-[1140px] flex-col gap-5 pb-10 max-md:gap-3.5">
        <div className="flex flex-wrap items-center gap-3 max-md:justify-between max-md:gap-2.5">
          <button type="button" onClick={() => setView('browse')} className={`${btnSoft} max-md:order-1`}>
            {ta('coBackToProducts')} <span aria-hidden className="h-4 w-px shrink-0 bg-current opacity-30" /> <ArrowLeft size={15} aria-hidden />
          </button>
          {basketRows.length > 0 && (
            <button
              type="button"
              onClick={() => void clearBasket()}
              className={`${btnDanger} !h-9 !px-4 !text-[12.5px] max-md:order-2 md:order-3 md:ml-auto`}
            >
              {ta('coClearBasket')} <span aria-hidden className="h-4 w-px bg-current opacity-30" /> <Trash2 size={14} aria-hidden />
            </button>
          )}
          <h2 className="m-0 flex items-center gap-2 text-[20px] font-extrabold text-ink max-md:order-3 max-md:w-full max-md:justify-between max-md:text-[17px] md:order-2">
            <span>{ta('coBasketTitle')}</span>
            {totalUnits > 0 && (
              <span className="shrink-0 rounded-full bg-brand/10 px-2.5 py-0.5 text-[12px] font-bold text-brand dark:bg-brand/20">
                {totalUnits} {totalUnits === 1 ? ta('unitWord') : ta('unitsWord')}
              </span>
            )}
          </h2>
        </div>

        {basketRows.length === 0 ? (
          <Card className="flex flex-col items-center justify-center py-16 text-center">
            <span className="flex h-20 w-20 items-center justify-center rounded-full bg-brand/10 text-brand dark:bg-brand/20">
              <ShoppingBag size={36} aria-hidden />
            </span>
            <h3 className="m-0 mt-4 text-[19px] font-extrabold text-ink">{ta('coBasketEmpty')}</h3>
            <p className="m-0 mt-1.5 max-w-[340px] text-[14px] text-muted">{ta('coBasketEmptyHint')}</p>
            <button type="button" onClick={() => setView('browse')} className={`${btnPrimary} mt-5`}>
              {ta('coContinueBrowsing')}
            </button>
          </Card>
        ) : (
          <div className="grid grid-cols-[minmax(0,1fr)_390px] items-start gap-5 max-lg:grid-cols-1 max-md:gap-3.5">
            <ul className="m-0 flex list-none flex-col gap-3.5 p-0 max-md:gap-2.5">
              {basketRows.map(({ product, qty, draft, effectivePrice, priceValid, overridden }) => {
                const defaultLineTotal = (toPaise(product.price) * qty) / 100
                const effectiveLineTotal = (toPaise(effectivePrice) * qty) / 100
                const brandLogo = logoOf.get(product.company)
                return (
                  <li
                    key={product.id}
                    className={`rounded-2xl border bg-white p-4 shadow-[0_1px_3px_rgba(0,0,0,0.05)] transition-colors dark:bg-[#34353a] max-md:rounded-xl max-md:p-3 ${
                      !priceValid
                        ? 'border-[#c62f2c]'
                        : overridden
                          ? 'border-[#d97706]/50 dark:border-[#f59e0b]/50'
                          : 'border-[#ececf0] dark:border-[#45464c]'
                    }`}
                  >
                    <div className="flex gap-4 max-md:gap-3">
                      <div className="flex h-[96px] w-[96px] shrink-0 items-center justify-center overflow-hidden rounded-xl bg-gradient-to-b from-cream to-white dark:from-[#3d3e44] dark:to-[#34353a] max-md:h-[74px] max-md:w-[74px]">
                        {product.image ? (
                          <img
                            src={product.image}
                            alt={product.name}
                            draggable={false}
                            className={`h-full w-full object-contain ${product.isLogo ? 'logo-outline p-4 max-md:p-2.5' : 'p-1.5'}`}
                          />
                        ) : (
                          <ShoppingBag size={28} className="text-muted max-md:h-5 max-md:w-5" aria-hidden />
                        )}
                      </div>

                      <div className="flex min-w-0 flex-1 flex-col">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-brand/10 px-2.5 py-0.5 text-[11px] font-bold text-[#c62f2c] dark:bg-brand/20 dark:text-[#ff8a87]">
                            {brandLogo && (
                              <img src={brandLogo} alt="" draggable={false} className="logo-outline h-3.5 w-auto max-w-[36px] shrink-0 object-contain" />
                            )}
                            {product.company}
                          </span>
                          {overridden && priceValid && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[#fef3c7] px-2 py-0.5 text-[10.5px] font-bold text-[#92400e] dark:bg-[#4a3a16] dark:text-[#fcd34d]">
                              <Pencil size={10} aria-hidden /> {ta('coAdjustedBadge')}
                            </span>
                          )}
                        </div>

                        <h3 className="m-0 mt-1.5 text-[15px] font-bold leading-snug text-ink max-md:text-[13.5px]">{product.name}</h3>
                        <p className="m-0 mt-0.5 text-[12.5px] text-muted max-md:text-[11.5px]">
                          {product.size && product.size !== '0' ? `${product.size} · ` : ''}
                          {ta('coDefaultPrice', { price: formatINRExact(product.price) })}
                        </p>

                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2.5">
                          <div className="flex items-center gap-1 rounded-full bg-brand/10 p-1 dark:bg-brand/20">
                            <button
                              type="button"
                              aria-label={`Remove one ${product.name}`}
                              onClick={() => setQty(product.id, qty - 1)}
                              className={stepBtn}
                            >
                              <Minus size={14} strokeWidth={2.75} />
                            </button>
                            <QtyInput
                              value={qty}
                              onCommit={(n) => setQty(product.id, n)}
                              label={`Quantity of ${product.name}`}
                              className="h-8 w-12 text-[14px] max-md:h-7 max-md:w-10 max-md:text-[13px]"
                            />
                            <button
                              type="button"
                              aria-label={`Add one more ${product.name}`}
                              onClick={() => setQty(product.id, qty + 1)}
                              className={stepBtn}
                            >
                              <Plus size={14} strokeWidth={2.75} />
                            </button>
                          </div>

                          <div className="flex items-center gap-2.5">
                            <div className="text-right leading-tight">
                              {overridden && priceValid && (
                                <span className="block text-[11.5px] text-muted line-through">{formatINRExact(defaultLineTotal)}</span>
                              )}
                              <span className="text-[17px] font-extrabold text-brand max-md:text-[15px]">
                                {priceValid ? formatINRExact(effectiveLineTotal) : '—'}
                              </span>
                            </div>
                            <button
                              type="button"
                              aria-label={`${ta('coRemoveItem')} ${product.name}`}
                              title={ta('coRemoveItem')}
                              onClick={() => setQty(product.id, 0)}
                              className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border-0 bg-[#fdeaea] text-[#c62f2c] transition-colors hover:bg-[#c62f2c] hover:text-white dark:bg-[#4a2f2f] dark:text-[#ff8a87] dark:hover:bg-[#c62f2c] dark:hover:text-white max-md:h-8 max-md:w-8"
                            >
                              <Trash2 size={15} aria-hidden />
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Admin-exclusive Unit Price Adjustment Row */}
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2.5 border-t border-dashed border-[#e3e3e8] pt-3 dark:border-[#45464c]">
                      <label className="flex flex-wrap items-center gap-2 text-[12.5px] font-semibold text-ink">
                        <span className="text-muted">{ta('coUnitPriceLabel')}:</span>
                        <span className="flex h-9 w-[132px] items-center overflow-hidden rounded-xl border border-line bg-[#fafafa] transition-all focus-within:border-brand focus-within:shadow-[0_0_0_3px_rgba(239,83,80,0.15)] dark:bg-[#2a2b30]">
                          <span className="select-none border-r border-line bg-[#ececf0] px-2.5 py-2 text-[13px] font-bold text-muted dark:border-[#45464c] dark:bg-[#3a3b41]">
                            ₹
                          </span>
                          <input
                            type="number"
                            inputMode="decimal"
                            min="0"
                            max={MAX_PRICE}
                            step="any"
                            aria-label={`${ta('coUnitPriceLabel')} for ${product.name}`}
                            value={draft !== undefined ? draft : String(product.price)}
                            onFocus={(e) => e.currentTarget.select()}
                            onChange={(e) => setPriceDraft(product.id, e.target.value)}
                            className="h-full min-w-0 flex-1 border-0 bg-transparent px-2.5 text-[13.5px] font-bold text-ink outline-none"
                          />
                        </span>
                      </label>

                      <div className="flex items-center gap-2.5">
                        {priceValid ? (
                          <span className="text-[12px] text-muted">
                            {qty} × {formatINRExact(effectivePrice)} = <strong className="text-ink">{formatINRExact(effectiveLineTotal)}</strong>
                          </span>
                        ) : (
                          <span className="text-[12px] font-semibold text-[#c62f2c]">{ta('coInvalidPrice')}</span>
                        )}
                        {draft !== undefined && (
                          <button
                            type="button"
                            onClick={() => resetPrice(product.id)}
                            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border border-line bg-white px-2.5 text-[11.5px] font-semibold text-muted transition-colors hover:border-brand hover:text-brand dark:bg-[#2b2c30]"
                          >
                            {ta('coResetPrice')} <span aria-hidden className="h-3 w-px shrink-0 bg-current opacity-30" /> <RotateCcw size={12} aria-hidden />
                          </button>
                        )}
                      </div>
                    </div>
                  </li>
                )
              })}
            </ul>

            <aside className="h-fit rounded-2xl border border-[#ececf0] bg-white p-5 shadow-[0_10px_30px_rgba(239,83,80,0.08)] dark:border-[#45464c] dark:bg-[#34353a] dark:shadow-none lg:sticky lg:top-20 max-md:rounded-xl max-md:p-4">
              <h3 className="m-0 text-[17px] font-extrabold text-ink">{ta('coOrderSummary')}</h3>
              <dl className="m-0 mt-4 flex flex-col gap-2.5 text-[13.5px]">
                <div className="flex justify-between">
                  <dt className="text-muted">{ta('navProducts')}</dt>
                  <dd className="m-0 font-semibold text-ink">{basketRows.length}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-muted">{ta('statUnitsOrdered')}</dt>
                  <dd className="m-0 font-semibold text-ink">{totalUnits}</dd>
                </div>
                {adjustmentPaise !== 0 && (
                  <>
                    <div className="flex justify-between">
                      <dt className="text-muted">{ta('coOriginalTotal')}</dt>
                      <dd className="m-0 font-semibold text-muted line-through">{formatINRExact(originalSubtotal)}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-muted">{ta('coPriceAdjustment')}</dt>
                      <dd className={`m-0 font-bold ${adjustmentPaise < 0 ? 'text-[#2e9e55]' : 'text-[#d97706]'}`}>
                        {adjustmentPaise < 0 ? '− ' : '+ '}
                        {formatINRExact(Math.abs(adjustmentPaise) / 100)}
                      </dd>
                    </div>
                  </>
                )}
                <div className="flex justify-between">
                  <dt className="text-muted">{ta('coSubTotal')}</dt>
                  <dd className="m-0 font-semibold text-ink">{formatINRExact(bill.subtotal)}</dd>
                </div>
                {bill.roundOffPaise !== 0 && (
                  <div className="flex justify-between">
                    <dt className="text-muted">{ta('coRoundOff')}</dt>
                    <dd className="m-0 font-semibold text-ink">{formatRoundOff(bill.roundOffPaise)}</dd>
                  </div>
                )}
              </dl>

              <div className="mt-4 flex items-baseline justify-between border-t border-dashed border-[#d8d8df] pt-3.5 dark:border-[#55565d]">
                <span className="text-[15px] font-bold text-ink">{ta('coGrandTotal')}</span>
                <span className="text-[24px] font-extrabold text-brand">{formatINR(bill.total)}</span>
              </div>

              <p className="m-0 mt-3 rounded-xl bg-[#faf7f7] px-3 py-2 text-[11.5px] leading-snug text-muted dark:bg-[#2b2c30]">
                {ta('coOnlyThisOrderNote')}
              </p>

              {/* Required Shop Classification */}
              <div className="mt-4">
                <span className="mb-1.5 block text-[12px] font-bold text-ink">
                  {ta('shopNameLabel')} <span className="text-[#c62f2c]" aria-hidden>*</span>
                </span>
                <ShopSelect
                  value={custShopId}
                  allowEmpty={false}
                  invalid={!!custErrors.shop}
                  onChange={(shop) => {
                    setCustShopId(shop?.id ?? '')
                    setCustShopName(shop?.name ?? '')
                    if (custErrors.shop) setCustErrors((prev) => ({ ...prev, shop: undefined }))
                  }}
                  ariaLabel={ta('shopNameLabel')}
                />
                {custErrors.shop && (
                  <p role="alert" className="m-0 mt-1 text-[11.5px] font-semibold text-[#c62f2c]">
                    {custErrors.shop}
                  </p>
                )}
              </div>

              {/* Optional Customer Details */}
              <div className="mt-3">
                <button
                  type="button"
                  aria-expanded={showCustomer}
                  onClick={() => setShowCustomer((v) => !v)}
                  className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl border border-line bg-[#fafafa] px-3 py-2.5 text-left text-[12.5px] font-semibold text-ink transition-colors hover:border-brand/50 dark:bg-[#2a2b30]"
                >
                  <span className="flex items-center gap-1.5">
                    <UserRound size={14} className="text-brand" aria-hidden />
                    {ta('coCustomerDetailsOpt')}
                  </span>
                  <ChevronDown size={15} aria-hidden className={`text-muted transition-transform ${showCustomer ? 'rotate-180' : ''}`} />
                </button>
                {showCustomer && (
                  <div className="mt-2.5 flex flex-col gap-2">
                    <input value={custName} onChange={(e) => setCustName(e.target.value)} placeholder={ta('custNameOpt')} className={inputCls} />
                    <div>
                      <input
                        value={custPhone}
                        type="tel"
                        onChange={(e) => {
                          setCustPhone(e.target.value)
                          if (custErrors.phone) setCustErrors((prev) => ({ ...prev, phone: undefined }))
                        }}
                        placeholder={ta('custPhoneOpt')}
                        className={inputCls}
                      />
                      {custErrors.phone && <p className="m-0 mt-1 text-[11.5px] font-semibold text-[#c62f2c]">{custErrors.phone}</p>}
                    </div>
                    <div>
                      <input
                        value={custEmail}
                        type="email"
                        onChange={(e) => {
                          setCustEmail(e.target.value)
                          if (custErrors.email) setCustErrors((prev) => ({ ...prev, email: undefined }))
                        }}
                        placeholder={ta('custEmailOpt')}
                        className={inputCls}
                      />
                      {custErrors.email && <p className="m-0 mt-1 text-[11.5px] font-semibold text-[#c62f2c]">{custErrors.email}</p>}
                    </div>
                  </div>
                )}
              </div>

              <button
                type="button"
                disabled={submitting || hasInvalidPrice || offline}
                onClick={() => void handlePlaceOrder()}
                className={`${btnPrimary} mt-5 !h-[46px] w-full !text-[14px]`}
              >
                {submitting ? ta('coPlacingOrder') : ta('coPlaceOrderBtn')}
                <span aria-hidden className="h-4 w-px bg-white/40" />
                <ShoppingCart size={16} aria-hidden />
              </button>
              <button type="button" onClick={() => setView('browse')} className={`${btnSoft} mt-2.5 !h-[42px] w-full`}>
                {ta('coContinueBrowsing')}
              </button>
            </aside>
          </div>
        )}
      </div>
    )
  }

  // ── Browse Products View ───────────────────────────────────────────────────
  return (
    <div className={`mx-auto flex max-w-[1200px] flex-col gap-4 ${basketRows.length > 0 ? 'pb-24' : 'pb-6'}`}>
      {zoomProduct && <ProductZoomModal product={zoomProduct} onClose={() => setZoomProduct(null)} />}

      <div className="flex flex-wrap items-center gap-2.5">
        <label className="relative block min-w-[220px] flex-1 max-md:w-full max-md:min-w-0 max-md:basis-full">
          <Search size={15} aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={ta('coSearchPlaceholder')}
            aria-label={ta('coSearchPlaceholder')}
            className="h-10 w-full rounded-full border border-transparent bg-white pl-10 pr-4 text-[13px] text-ink outline-none focus:border-brand dark:bg-[#34353a]"
          />
        </label>
        <Select
          variant="pill"
          ariaLabel={ta('brandLabel')}
          value={brand}
          onChange={setBrand}
          options={brandOptions}
          className="max-md:min-w-0 max-md:flex-1 max-md:[&>button]:w-full"
        />
        <Select
          variant="pill"
          ariaLabel={ta('categoryLabel')}
          value={categoryId}
          onChange={setCategoryId}
          options={categoryOptions}
          className="max-md:min-w-0 max-md:flex-1 max-md:[&>button]:w-full"
        />
        <button type="button" onClick={() => setView('basket')} className={`${btnPrimary} shrink-0 max-md:w-full`}>
          {ta('coViewBasket')}
          {totalUnits > 0 && (
            <span className="rounded-full bg-white/25 px-2 py-0.5 text-[11.5px] font-extrabold text-white">{totalUnits}</span>
          )}
          <span aria-hidden className="h-4 w-px bg-white/40" />
          <ShoppingBag size={15} aria-hidden />
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 px-0.5 text-[13px] font-semibold text-muted">
        <span>
          {ta('coShowingCount', {
            n: filteredProducts.length,
            unit: filteredProducts.length === 1 ? ta('productWord') : ta('productsWord'),
          })}
        </span>
        {adjustedCount > 0 && (
          <span className="inline-flex items-center gap-1 rounded-full bg-[#fef3c7] px-2.5 py-0.5 text-[11.5px] font-bold text-[#92400e] dark:bg-[#4a3a16] dark:text-[#fcd34d]">
            <Tag size={12} aria-hidden /> {ta('coAdjustedCount', { n: adjustedCount })}
          </span>
        )}
      </div>

      {activeProducts.length === 0 ? (
        <Card className="flex flex-col items-center gap-2 py-16 text-center text-muted">
          <LayoutGrid size={30} className="opacity-40" aria-hidden />
          <p className="m-0 text-[15px] font-semibold text-ink">{ta('coNoActiveProducts')}</p>
        </Card>
      ) : filteredProducts.length === 0 ? (
        <Card className="flex flex-col items-center gap-2 py-16 text-center text-muted">
          <SearchX size={28} aria-hidden />
          <p className="m-0 text-[14.5px]">{ta('coNoMatchingProducts')}</p>
        </Card>
      ) : (
        <ul className="m-0 grid list-none grid-cols-4 gap-4 p-0 max-xl:grid-cols-3 max-lg:grid-cols-2 max-sm:gap-2.5">
          {filteredProducts.map((p) => {
            const qty = cart.qtys[p.id] ?? 0
            const brandLogo = logoOf.get(p.company)
            const parsed = parseUnitPriceDraft(cart.priceDrafts[p.id], p.price)
            const isAdjusted = qty > 0 && parsed.valid && parsed.overridden
            return (
              <li key={p.id} className="min-w-0">
                <article
                  className={`group flex h-full flex-col overflow-hidden rounded-2xl border bg-white shadow-[0_1px_3px_rgba(0,0,0,0.05)] transition-all hover:border-brand/40 dark:bg-[#34353a] dark:shadow-none max-sm:rounded-xl ${
                    isAdjusted ? 'border-[#d97706]/55 dark:border-[#f59e0b]/55' : 'border-[#ececf0] dark:border-[#45464c]'
                  }`}
                >
                  <div className="relative flex h-[195px] items-center justify-center bg-gradient-to-b from-cream to-white dark:from-[#3d3e44] dark:to-[#34353a] max-sm:h-[135px]">
                    <span className="absolute left-2.5 top-2.5 z-10 inline-flex items-center gap-1 rounded-full bg-white/90 px-2 py-0.5 text-[10.5px] font-bold text-[#c62f2c] shadow-sm backdrop-blur dark:bg-[#2b2c30]/90 dark:text-[#ff8a87] max-sm:left-2 max-sm:top-2 max-sm:text-[9.5px]">
                      {brandLogo && (
                        <img src={brandLogo} alt="" draggable={false} className="logo-outline h-3.5 w-auto max-w-[36px] shrink-0 object-contain max-sm:h-3" />
                      )}
                      <HighlightText text={p.company} query={q} />
                    </span>
                    {isAdjusted && (
                      <span className="absolute right-2.5 top-2.5 z-10 inline-flex items-center gap-1 rounded-full bg-[#fef3c7] px-2 py-0.5 text-[10px] font-bold text-[#92400e] shadow-sm dark:bg-[#4a3a16] dark:text-[#fcd34d]">
                        <Pencil size={9} aria-hidden /> {formatINRExact(parsed.value)}
                      </span>
                    )}
                    {p.image ? (
                      <img
                        src={p.image}
                        alt={p.name}
                        loading="lazy"
                        draggable={false}
                        onClick={() => setZoomProduct(p)}
                        className={
                          p.isLogo
                            ? 'logo-outline mt-3 max-h-[112px] w-[78%] cursor-zoom-in object-contain transition-transform duration-300 group-hover:scale-105 max-sm:max-h-[78px]'
                            : 'h-full w-full cursor-zoom-in object-contain p-2 transition-transform duration-300 group-hover:scale-105'
                        }
                      />
                    ) : (
                      <ShoppingBag size={30} className="text-muted/40" aria-hidden />
                    )}
                  </div>

                  <div className="flex flex-1 flex-col p-3.5 max-sm:p-2.5">
                    <h3 className="m-0 text-[14px] font-bold leading-snug text-ink max-sm:text-[12.5px]">
                      <HighlightText text={p.name} query={q} />
                    </h3>
                    {p.description.trim() && (
                      <p className="mb-2 mt-1 line-clamp-2 text-[12px] leading-[1.2rem] text-muted max-sm:text-[11px]">
                        <HighlightText text={p.description} query={q} />
                      </p>
                    )}

                    <div className="mb-3 mt-auto flex flex-wrap items-baseline gap-1.5 pt-2 max-sm:mb-2 max-sm:pt-1.5">
                      {p.mrp && p.mrp > p.price && (
                        <span className="text-[12px] text-muted line-through max-sm:text-[10.5px]">{formatINR(p.mrp)}</span>
                      )}
                      <span className="text-[17px] font-extrabold text-brand max-sm:text-[15px]">{formatINR(p.price)}</span>
                      {p.size && p.size !== '0' && (
                        <span className="rounded-full bg-black/5 px-2 py-0.5 text-[10.5px] font-semibold text-muted dark:bg-white/10 max-sm:text-[9.5px]">
                          {p.size}
                        </span>
                      )}
                    </div>

                    {qty === 0 ? (
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => setQty(p.id, 1)}
                          className="flex h-10 min-w-0 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-full border-0 bg-brand/10 px-2.5 text-[12.5px] font-semibold text-brand transition-colors hover:bg-brand hover:text-white dark:bg-brand/20 max-sm:h-9 max-sm:text-[11px]"
                        >
                          <span className="truncate">{ta('coAddToBasket')}</span>
                          <span aria-hidden className="h-4 w-px shrink-0 bg-current opacity-30" />
                          <ShoppingCart size={15} className="shrink-0 max-sm:h-3.5 max-sm:w-3.5" aria-hidden />
                        </button>
                        {p.image && (
                          <button
                            type="button"
                            aria-label={`${ta('coViewZoom')}: ${p.name}`}
                            title={ta('coViewZoom')}
                            onClick={() => setZoomProduct(p)}
                            className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-brand/10 text-brand transition-colors hover:bg-brand hover:text-white dark:bg-brand/20 max-sm:h-9 max-sm:w-9"
                          >
                            <Eye size={16} className="max-sm:h-3.5 max-sm:w-3.5" aria-hidden />
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="flex gap-1.5">
                        <div className="flex h-10 min-w-0 flex-1 items-center justify-between rounded-full bg-brand/10 px-1 dark:bg-brand/20 max-sm:h-9">
                          <button
                            type="button"
                            aria-label={`Remove one ${p.name}`}
                            onClick={() => setQty(p.id, qty - 1)}
                            className={stepBtn}
                          >
                            <Minus size={14} strokeWidth={2.75} className="max-sm:h-3.5 max-sm:w-3.5" />
                          </button>
                          <QtyInput
                            value={qty}
                            onCommit={(n) => setQty(p.id, n)}
                            label={`Quantity of ${p.name}`}
                            className="h-8 w-12 text-[14px] max-sm:h-7 max-sm:w-8 max-sm:text-[12.5px]"
                          />
                          <button
                            type="button"
                            aria-label={`Add one more ${p.name}`}
                            onClick={() => setQty(p.id, qty + 1)}
                            className={stepBtn}
                          >
                            <Plus size={14} strokeWidth={2.75} className="max-sm:h-3.5 max-sm:w-3.5" />
                          </button>
                        </div>
                        <button
                          type="button"
                          aria-label={`${ta('coRemoveItem')} ${p.name}`}
                          title={ta('coRemoveItem')}
                          onClick={() => setQty(p.id, 0)}
                          className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-[#fdeaea] text-[#c62f2c] transition-colors hover:bg-[#c62f2c] hover:text-white dark:bg-[#4a2f2f] dark:text-[#ff8a87] dark:hover:bg-[#c62f2c] dark:hover:text-white max-sm:h-9 max-sm:w-9"
                        >
                          <Trash2 size={15} className="max-sm:h-3.5 max-sm:w-3.5" aria-hidden />
                        </button>
                      </div>
                    )}
                  </div>
                </article>
              </li>
            )
          })}
        </ul>
      )}

      {/* Floating Basket Bar */}
      {basketRows.length > 0 && (
        <div
          role="region"
          aria-label={ta('coBasketTitle')}
          className="fixed bottom-4 left-1/2 z-40 flex w-[calc(100%-24px)] max-w-[680px] -translate-x-1/2 flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#ececf0] bg-white/95 px-4 py-3 shadow-[0_12px_36px_rgba(0,0,0,0.18)] backdrop-blur-md dark:border-[#45464c] dark:bg-[#2c2d32]/95 max-sm:px-3 max-sm:py-2.5 lg:left-[calc(50%+132px)]"
        >
          <div className="min-w-0">
            <p className="m-0 flex flex-wrap items-center gap-2 text-[14px] font-extrabold text-ink max-sm:text-[13px]">
              <span>
                {basketRows.length} {basketRows.length === 1 ? ta('productWord') : ta('productsWord')} · {totalUnits}{' '}
                {totalUnits === 1 ? ta('unitWord') : ta('unitsWord')}
              </span>
              {adjustedCount > 0 && (
                <span className="rounded-full bg-[#fef3c7] px-2 py-0.5 text-[10.5px] font-bold text-[#92400e] dark:bg-[#4a3a16] dark:text-[#fcd34d]">
                  {ta('coAdjustedCount', { n: adjustedCount })}
                </span>
              )}
            </p>
            <p className="m-0 mt-0.5 text-[13px] font-bold text-brand">
              {ta('coGrandTotal')}: {formatINR(bill.total)}
              {adjustmentPaise !== 0 && (
                <span className="ml-2 text-[11.5px] font-normal text-muted line-through">{formatINRExact(originalSubtotal)}</span>
              )}
            </p>
          </div>
          <button type="button" onClick={() => setView('basket')} className={`${btnPrimary} !h-10 shrink-0`}>
            {ta('coViewBasket')} <span aria-hidden className="h-4 w-px bg-white/40" /> <ShoppingBag size={15} aria-hidden />
          </button>
        </div>
      )}
    </div>
  )
}
