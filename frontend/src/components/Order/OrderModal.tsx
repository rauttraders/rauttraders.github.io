import { CheckCircle2, ChevronDown, Copy, Globe, MessageCircle, ReceiptText, RefreshCw, TriangleAlert, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError } from '../../lib/api'
import { formatIndiaPhone, formatINR } from '../../lib/format'
import { whatsappUrl, whatsappWebUrl } from '../../lib/links'
import { basketTotal, buildBasketMessage } from '../../lib/order'
import { useStore } from '../../store/StoreContext'
import type { OrderCustomerInfo, OrderItem } from '../../store/types'
import { useLanguage } from '../../hooks/useLanguage'
import { enqueuePendingOrder, removePendingOrder } from '../../hooks/usePendingOrders'
import { saveRecentOrder, upgradeRecentOrder } from '../../hooks/useRecentOrders'
import type { BasketItem } from '../Navbar/BasketMenu'
import Field from './Field'
import ReceiptDialog from './ReceiptDialog'

/** A random 128-bit key (works on plain http too, where crypto.randomUUID is not available). */
function newOrderKey(): string {
  const b = crypto.getRandomValues(new Uint8Array(16))
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
}

interface OrderModalProps {
  items: BasketItem[]
  onClose: () => void
  /** Called as soon as the order is placed so the basket is cleared immediately in state & localStorage. */
  onOrderPlaced?: () => void
  /** Called once the order has been placed and the customer closes the confirmation. */
  onSent: () => void
}

interface Placed {
  id?: string
  /** Stable reference: server RT-xxxx id when saved, otherwise fallback WA-XXXXXXXX. */
  ref: string
  total: number
  items: OrderItem[]
  basketItems: BasketItem[]
  customer?: OrderCustomerInfo
  /** The order message text (for "Copy message"). */
  text: string
  waUrl: string
  webUrl: string
  /** ISO timestamp captured once at order-time — not re-computed on render. */
  createdAt: string
  status: 'confirmed' | 'pending'
  /** False when the shop's server couldn't be reached: the WhatsApp message still works, and auto-retry runs. */
  saved: boolean
}

/**
 * Confirm step: shows the items and total, then on one tap
 *  - saves the order for the admin panel, and
 *  - opens a WhatsApp chat with the shop's number with the full order message ready to send.
 */
export default function OrderModal({ items, onClose, onOrderPlaced, onSent }: OrderModalProps) {
  const { settings, placeOrder } = useStore()
  const { t } = useLanguage()
  const [busy, setBusy] = useState(false)
  // One key for this order. If the connection drops and the shop taps again, the same key is sent, so only one order is made.
  const orderKey = useRef(newOrderKey())
  const [error, setError] = useState('')
  const [placed, setPlaced] = useState<Placed | null>(null)
  const [copied, setCopied] = useState(false)
  const [receiptOpen, setReceiptOpen] = useState(false)
  const [retrying, setRetrying] = useState(false)
  const [retryNote, setRetryNote] = useState('')
  const retryStopped = useRef(false)
  const [showDetails, setShowDetails] = useState(false)
  const [fullName, setFullName] = useState('')
  const [shopName, setShopName] = useState('')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [fieldErrors, setFieldErrors] = useState<{ phone?: string; email?: string }>({})
  const total = basketTotal(items)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && (placed ? onSent() : onClose())
    document.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = prev
    }
  }, [onClose, onSent, placed])

  const retrySaveOrder = useCallback(
    async (manual = false) => {
      if (!placed || placed.status !== 'pending' || retrying || retryStopped.current) return
      setRetrying(true)
      if (manual) setRetryNote('')
      try {
        const res = await placeOrder({
          key: orderKey.current,
          items: placed.items.map((i) => ({ id: i.id, qty: i.qty })),
          customer: placed.customer,
        })
        removePendingOrder(orderKey.current)
        const mrpMap = new Map(placed.basketItems.map((b) => [b.id, b]))
        const upgradedBasket: BasketItem[] = res.items.map((i) => ({
          id: i.id,
          name: i.name,
          company: i.company,
          size: i.size,
          price: i.price,
          qty: i.qty,
          mrp: mrpMap.get(i.id)?.mrp,
        }))
        const whenDate = new Date(res.createdAt)
        const text = buildBasketMessage(upgradedBasket, settings.business, settings.whatsapp, res.id, whenDate, placed.customer)
        upgradeRecentOrder(placed.ref, {
          id: res.id,
          createdAt: res.createdAt,
          items: res.items,
          total: res.total,
          ...(placed.customer ? { customer: placed.customer } : {}),
          status: 'confirmed',
        })
        setPlaced((cur) =>
          cur
            ? {
                ...cur,
                id: res.id,
                ref: res.id,
                total: res.total,
                items: res.items,
                basketItems: upgradedBasket,
                createdAt: res.createdAt,
                text,
                waUrl: whatsappUrl(settings, text),
                webUrl: whatsappWebUrl(settings, text),
                status: 'confirmed',
                saved: true,
              }
            : cur,
        )
        setRetryNote(t('retrySavedSuccess'))
      } catch (err) {
        if (err instanceof ApiError && err.status >= 400 && err.status < 500) {
          retryStopped.current = true
          if (manual) setRetryNote(err.message)
        } else if (manual) {
          setRetryNote(t('retryFailed'))
        }
      } finally {
        setRetrying(false)
      }
    },
    [placeOrder, placed, retrying, settings, t],
  )

  // Auto-retry while the confirmation dialog stays open on a pending order (~5 s, 20 s, 60 s).
  useEffect(() => {
    if (!placed || placed.status !== 'pending' || retryStopped.current) return
    const delays = [5_000, 20_000, 60_000]
    const timers = delays.map((ms) => window.setTimeout(() => void retrySaveOrder(false), ms))
    return () => timers.forEach((tId) => window.clearTimeout(tId))
  }, [placed, retrySaveOrder])

  const submit = async () => {
    const trimmedName = fullName.trim()
    const trimmedShopName = shopName.trim()
    const trimmedPhone = phone.trim()
    const trimmedEmail = email.trim()
    const errs: { phone?: string; email?: string } = {}
    if (trimmedPhone && trimmedPhone.replace(/\D/g, '').length < 7) errs.phone = t('invalidPhone')
    if (trimmedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) errs.email = t('invalidEmail')
    if (errs.phone || errs.email) {
      setFieldErrors(errs)
      setShowDetails(true)
      return
    }
    setFieldErrors({})
    const customer: OrderCustomerInfo | undefined =
      trimmedName || trimmedShopName || trimmedPhone || trimmedEmail
        ? {
            ...(trimmedName ? { name: trimmedName } : {}),
            ...(trimmedShopName ? { shopName: trimmedShopName } : {}),
            ...(trimmedPhone ? { phone: trimmedPhone } : {}),
            ...(trimmedEmail ? { email: trimmedEmail } : {}),
          }
        : undefined

    setBusy(true)
    setError('')
    // Open the chat tab right now, inside the tap, so the browser doesn't block it; it gets its address once the order is saved.
    const tab = window.open('', '_blank')
    const fallbackRef = `WA-${orderKey.current.slice(0, 8).toUpperCase()}`
    const clientItemsSnapshot = items.map((i) => ({ ...i }))

    let saved = true
    let serverRes: Awaited<ReturnType<typeof placeOrder>> | undefined
    try {
      serverRes = await placeOrder({ key: orderKey.current, items: items.map((i) => ({ id: i.id, qty: i.qty })), customer })
    } catch (err) {
      if (err instanceof ApiError && err.status >= 400 && err.status < 500) {
        tab?.close()
        setError(err.message)
        setBusy(false)
        return
      }
      saved = false
    }

    const displayRef = serverRes?.id ?? fallbackRef
    const finalCreatedAt = serverRes?.createdAt ?? new Date().toISOString()
    const finalTotal = serverRes?.total ?? total
    const mrpById = new Map(clientItemsSnapshot.map((i) => [i.id, i.mrp]))
    const finalOrderItems: OrderItem[] = serverRes
      ? serverRes.items
      : clientItemsSnapshot.map((i) => ({
          id: i.id,
          name: i.name,
          company: i.company ?? '',
          categoryId: '',
          size: i.size ?? '',
          price: i.price,
          qty: i.qty,
        }))
    const msgItems: BasketItem[] = finalOrderItems.map((i) => ({
      id: i.id,
      name: i.name,
      company: i.company,
      size: i.size,
      price: i.price,
      qty: i.qty,
      mrp: mrpById.get(i.id),
    }))
    const status: 'confirmed' | 'pending' = saved ? 'confirmed' : 'pending'

    const text = buildBasketMessage(msgItems, settings.business, settings.whatsapp, displayRef, new Date(finalCreatedAt), customer)
    const waUrl = whatsappUrl(settings, text)

    let pendingPersisted = false
    if (!saved) {
      pendingPersisted = enqueuePendingOrder({
        key: orderKey.current,
        items: clientItemsSnapshot.map((i) => ({ id: i.id, qty: i.qty })),
        ...(customer ? { customer } : {}),
        fallbackRef,
        total: finalTotal,
        createdAt: finalCreatedAt,
      })
    } else {
      removePendingOrder(orderKey.current)
    }

    saveRecentOrder({
      id: displayRef,
      createdAt: finalCreatedAt,
      items: finalOrderItems,
      total: finalTotal,
      ...(customer ? { customer } : {}),
      status,
    })

    const waOpened = Boolean(tab && !tab.closed)
    if (tab && !tab.closed) tab.location.href = waUrl

    // Clear the basket only if persisted on server OR written to pending queue while confirmation/WhatsApp is ready.
    // Never overwrite window.location.href when popup is blocked, otherwise the receipt & auto-retry modal is destroyed.
    if (saved || (pendingPersisted && (waOpened || Boolean(waUrl)))) {
      onOrderPlaced?.()
    }

    setPlaced({
      id: serverRes?.id,
      ref: displayRef,
      total: finalTotal,
      items: finalOrderItems,
      basketItems: msgItems,
      customer,
      text,
      waUrl,
      webUrl: whatsappWebUrl(settings, text),
      createdAt: finalCreatedAt,
      status,
      saved,
    })
    setBusy(false)
  }

  const copy = async () => {
    if (!placed) return
    try {
      await navigator.clipboard.writeText(placed.text)
    } catch {
      const t = document.createElement('textarea')
      t.value = placed.text
      document.body.appendChild(t)
      t.select()
      document.execCommand('copy')
      t.remove()
    }
    setCopied(true)
    setTimeout(() => setCopied(false), 2500)
  }

  if (placed) {
    return (
      <>
        {receiptOpen && (
          <ReceiptDialog
            order={{
              id: placed.ref,
              createdAt: placed.createdAt,
              items: placed.items,
              total: placed.total,
              ...(placed.customer ? { customer: placed.customer } : {}),
              status: placed.status,
            }}
            onClose={() => setReceiptOpen(false)}
          />
        )}
      <div className="fixed inset-0 z-[1200] flex items-center justify-center bg-black/50 p-4">
        <div role="dialog" aria-modal="true" aria-labelledby="order-done" className="w-full max-w-[420px] rounded-2xl bg-white p-7 text-center shadow-[0_12px_40px_rgba(0,0,0,0.25)] dark:bg-[#34353a] max-md:p-5">
          <span className={`mx-auto flex h-16 w-16 items-center justify-center rounded-full max-md:h-12 max-md:w-12 ${placed.saved ? 'bg-[#dff5e8] text-[#1c6b3c] dark:bg-[#1d3a2a] dark:text-[#7fd6a1]' : 'bg-[#fdf0d5] text-[#8a5a00] dark:bg-[#4a3a16] dark:text-[#f0c56b]'}`}>
            {placed.saved ? <CheckCircle2 size={34} className="max-md:h-6 max-md:w-6" aria-hidden /> : <TriangleAlert size={32} className="max-md:h-6 max-md:w-6" aria-hidden />}
          </span>
          <h2 id="order-done" className="mb-0 mt-4 text-xl font-semibold text-ink max-md:mt-3 max-md:text-lg">{placed.saved ? t('orderPlaced') : t('orderReadyWa')}</h2>
          <p className="mb-0 mt-1.5 text-[14px] text-muted max-md:text-[13px]">{t('yourOrderNumber')}</p>
          <p className="mb-0 mt-1 text-[26px] font-extrabold tracking-wide text-brand max-md:text-[22px]">{placed.ref}</p>
          <p className="mb-0 mt-2 text-[13px] text-muted">
            {placed.saved
              ? `${t('total')} ${formatINR(placed.total)}. ${t('waOpenedNote')}`
              : `${t('total')} ${formatINR(placed.total)}. ${t('waFallbackNote')}`}
          </p>
          {retryNote && (
            <p className={`mb-0 mt-2 text-[12px] font-semibold ${placed.saved ? 'text-[#1c6b3c] dark:text-[#7fd6a1]' : 'text-[#8a5a00] dark:text-[#f0c56b]'}`}>
              {retryNote}
            </p>
          )}
          <div className="mt-6 flex flex-col gap-2.5">
            <a href={placed.waUrl} target="_blank" rel="noopener noreferrer" className="flex h-[46px] items-center justify-center gap-2 rounded-full bg-brand text-sm font-semibold text-white no-underline shadow-[0_4px_12px_rgba(239,83,80,0.35)] transition-colors hover:bg-brand-hover">
              {t('openWaAgain')} <span aria-hidden className="h-5 w-px bg-white/50" /> <MessageCircle size={16} aria-hidden />
            </a>
            <div className="grid grid-cols-2 gap-2.5">
              <a href={placed.webUrl} target="_blank" rel="noopener noreferrer" title="For people using WhatsApp in a laptop or desktop browser" className="flex h-10 items-center justify-center gap-2 rounded-full bg-brand/10 text-[13px] font-semibold text-brand no-underline transition-colors hover:bg-brand hover:text-white dark:bg-brand/20">
                {t('whatsappWeb')} <span aria-hidden className="h-4 w-px bg-current opacity-30" /> <Globe size={14} aria-hidden />
              </a>
              <button type="button" onClick={() => void copy()} className="flex h-10 cursor-pointer items-center justify-center gap-2 rounded-full border-0 bg-brand/10 text-[13px] font-semibold text-brand transition-colors hover:bg-brand hover:text-white dark:bg-brand/20">
                {copied ? t('copied') : t('copyMessage')} <span aria-hidden className="h-4 w-px bg-current opacity-30" /> <Copy size={14} aria-hidden />
              </button>
            </div>
            <button
              type="button"
              onClick={() => setReceiptOpen(true)}
              className="flex h-10 cursor-pointer items-center justify-center gap-2 rounded-full border-0 bg-brand/10 text-[13px] font-semibold text-brand transition-colors hover:bg-brand hover:text-white dark:bg-brand/20"
            >
              {t('viewReceipt')} <span aria-hidden className="h-4 w-px bg-current opacity-30" /> <ReceiptText size={14} aria-hidden />
            </button>
            {placed.status === 'pending' && (
              <button
                type="button"
                disabled={retrying}
                onClick={() => void retrySaveOrder(true)}
                className="flex h-10 cursor-pointer items-center justify-center gap-2 rounded-full border border-[#8a5a00]/30 bg-[#fdf0d5] text-[13px] font-semibold text-[#8a5a00] transition-colors hover:bg-[#fae4b8] disabled:opacity-60 dark:border-[#f0c56b]/30 dark:bg-[#4a3a16] dark:text-[#f0c56b]"
              >
                {retrying ? t('retrying') : t('retrySaving')} <span aria-hidden className="h-4 w-px shrink-0 bg-current opacity-30" /> <RefreshCw size={14} className={retrying ? 'animate-spin' : ''} aria-hidden />
              </button>
            )}
            <p className="m-0 text-[11.5px] leading-snug text-muted">{t('laptopTip')} {formatIndiaPhone(settings.business.phone)}</p>
            <button type="button" onClick={onSent} className="h-10 cursor-pointer border-0 bg-transparent text-[13px] font-semibold text-muted hover:text-ink">{t('done')}</button>
          </div>
        </div>
      </div>
      </>
    )
  }

  return (
    <div className="fixed inset-0 z-[1200] flex items-center justify-center bg-black/50 p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby="order-title" className="max-h-full w-full max-w-[520px] overflow-y-auto rounded-2xl bg-white p-6 shadow-[0_12px_40px_rgba(0,0,0,0.25)] dark:bg-[#34353a] max-md:p-4">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="order-title" className="m-0 text-xl font-semibold text-ink max-md:text-lg">{t('sendYourOrder')}</h2>
            <p className="mb-0 mt-1 text-[13px] text-muted max-md:text-[12px]">{t('sendOrderSub')}</p>
          </div>
          <button type="button" aria-label="Close" onClick={onClose} className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-muted hover:bg-black/5 dark:hover:bg-white/10">
            <X size={18} aria-hidden />
          </button>
        </div>

        <ul className="m-0 mt-4 max-h-[170px] list-none divide-y divide-[#ececf0] overflow-y-auto rounded-lg border border-[#ececf0] p-0 text-[13px] dark:divide-[#55565d] dark:border-[#55565d]">
          {items.map((i) => (
            <li key={i.id} className="flex justify-between gap-3 px-3 py-2">
              <span className="min-w-0 truncate text-ink">{i.name} <span className="text-muted">× {i.qty}</span></span>
              <span className="shrink-0 font-semibold text-ink">{formatINR(i.price * i.qty)}</span>
            </li>
          ))}
        </ul>
        <p className="mb-0 mt-2 flex justify-between px-1 text-[15px] font-bold text-ink">
          <span>{t('total')}</span>
          <span className="text-brand">{formatINR(total)}</span>
        </p>

        <div className="mt-4">
          <button
            type="button"
            aria-expanded={showDetails}
            onClick={() => setShowDetails((v) => !v)}
            className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl border border-line bg-[#fafafa] px-3.5 py-2.5 text-left text-[13px] font-semibold text-ink transition-colors hover:border-brand/50 hover:bg-brand/[0.04] dark:bg-[#2a2b30]"
          >
            <span className="flex min-w-0 items-center gap-2">
              <span className="truncate">{t('fasterDeliveryToggle')}</span>
              <span className="shrink-0 rounded-full bg-brand/10 px-2 py-0.5 text-[10.5px] font-semibold text-brand">{t('optionalBadge')}</span>
            </span>
            <ChevronDown size={16} aria-hidden className={`shrink-0 text-muted transition-transform duration-200 ${showDetails ? 'rotate-180' : ''}`} />
          </button>

          {showDetails && (
            <div className="mt-2.5 grid gap-3 rounded-xl border border-line bg-[#fafafa] p-3.5 dark:bg-[#2a2b30]">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field
                  label={t('fullName')}
                  value={fullName}
                  onChange={setFullName}
                  autoComplete="name"
                  placeholder="e.g. Rajesh Sharma"
                />
                <Field
                  label={t('shopNameLabel')}
                  value={shopName}
                  onChange={setShopName}
                  autoComplete="organization"
                  placeholder="e.g. Balaji Kirana Store"
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field
                  label={t('phoneNumber')}
                  type="tel"
                  value={phone}
                  onChange={(v) => {
                    setPhone(v)
                    if (fieldErrors.phone) setFieldErrors((e) => ({ ...e, phone: undefined }))
                  }}
                  error={fieldErrors.phone}
                  autoComplete="tel"
                  placeholder="e.g. 98765 43210"
                />
                <Field
                  label={t('emailAddress')}
                  type="email"
                  value={email}
                  onChange={(v) => {
                    setEmail(v)
                    if (fieldErrors.email) setFieldErrors((e) => ({ ...e, email: undefined }))
                  }}
                  error={fieldErrors.email}
                  autoComplete="email"
                  placeholder="e.g. rajesh@shop.com"
                />
              </div>
            </div>
          )}
        </div>

        {error && <p role="alert" className="mb-0 mt-4 rounded-xl bg-[#fdeaea] px-3 py-2 text-[13px] font-semibold text-[#c62f2c]">{error}</p>}
        <button type="button" disabled={busy} onClick={() => void submit()} className="mt-5 flex h-[48px] w-full cursor-pointer items-center justify-center gap-2 rounded-full border-0 bg-brand text-sm font-semibold text-white shadow-[0_4px_12px_rgba(239,83,80,0.35)] transition-all hover:bg-brand-hover active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60 max-md:mt-4 max-md:h-[42px] max-md:text-[13px]">
          {busy ? t('sending') : t('sendOnWhatsApp')}
          <span aria-hidden className="h-5 w-px bg-white/50" />
          <MessageCircle size={16} aria-hidden />
        </button>
      </div>
    </div>
  )
}
