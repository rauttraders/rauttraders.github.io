import { ArrowLeft, CalendarClock, Check, Download, Eye, FolderInput, FolderOpen, IndianRupee, MessageCircle, Pencil, Plus, ReceiptText, Search, ShoppingBag, Store, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import CombinedReceiptsPreviewDialog from '../../components/Order/CombinedReceiptsPreviewDialog'
import ReceiptDialog from '../../components/Order/ReceiptDialog'
import { useConfirm, useNotice } from '../../components/ui/ConfirmDialog'
import { useToast } from '../../components/ui/Toast'
import { useAdminI18n } from '../../i18n/adminTranslations'
import {
  downloadPdfFile,
  generateCombinedReceiptsPdfFile,
  generateCombinedReceiptsPreview,
  receiptDisplayPhone,
  type CombinedReceiptsPreview,
} from '../../lib/receiptPdf'
import { useStore } from '../../store/StoreContext'
import type { Order, Shop } from '../../store/types'
import { inr } from '../analytics'
import AddShopModal from '../ui/AddShopModal'
import { btnPrimary, btnSoft, iconBtn } from '../ui/Card'
import MoveOrderDialog from '../ui/MoveOrderDialog'
import { OrderRow } from './OrdersPage'

const dateOnly = (iso: string) =>
  new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })

const shopMatchKey = (o: Order, names: Map<string, string>) => {
  const raw =
    o.customer?.shopName?.trim() ||
    (o.shopId ? names.get(o.shopId)?.trim() : '') ||
    o.customer?.name?.trim() ||
    ''
  return raw.toLowerCase().replace(/\s+/g, ' ')
}

const UNASSIGNED = '__unassigned__'

export default function ShopsPage() {
  const navigate = useNavigate()
  const { shops, orders, settings, deleteShop } = useStore()
  const { ta, language } = useAdminI18n()
  const confirm = useConfirm()
  const notice = useNotice()
  const toast = useToast()

  const [searchParams, setSearchParams] = useSearchParams()
  const activeShopId = searchParams.get('shop')
  const [query, setQuery] = useState('')
  const [orderQuery, setOrderQuery] = useState('')
  const [shopModal, setShopModal] = useState<{ open: boolean; shop: Shop | null }>({ open: false, shop: null })
  const [openOrderId, setOpenOrderId] = useState<string | null>(null)
  const [movingOrder, setMovingOrder] = useState<Order | null>(null)
  const [bulkMoving, setBulkMoving] = useState(false)
  const [receiptOrder, setReceiptOrder] = useState<Order | null>(null)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set())
  const [pdfBusy, setPdfBusy] = useState<'preview' | 'download' | 'wa' | null>(null)
  const [pdfPreview, setPdfPreview] = useState<CombinedReceiptsPreview | null>(null)

  const shopNames = useMemo(() => new Map(shops.map((s) => [s.id, s.name])), [shops])

  // Compute live shop-wise aggregates directly from loaded orders so counts/dates update immediately after Move/Add/Delete.
  const shopStats = useMemo(() => {
    const map = new Map<string, { count: number; lastAt: string | null; revenue: number }>()
    let unassignedCount = 0
    let unassignedLast: string | null = null
    let unassignedRevenue = 0
    let classifiedCount = 0

    for (const o of orders) {
      if (o.shopId && shopNames.has(o.shopId)) {
        classifiedCount++
        const cur = map.get(o.shopId) ?? { count: 0, lastAt: null, revenue: 0 }
        cur.count++
        cur.revenue += o.total
        if (!cur.lastAt || o.createdAt > cur.lastAt) cur.lastAt = o.createdAt
        map.set(o.shopId, cur)
      } else {
        unassignedCount++
        unassignedRevenue += o.total
        if (!unassignedLast || o.createdAt > unassignedLast) unassignedLast = o.createdAt
      }
    }
    return { map, classifiedCount, unassignedCount, unassignedLast, unassignedRevenue }
  }, [orders, shopNames])

  const filteredShops = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return shops
    return shops.filter((s) => s.name.toLowerCase().includes(q))
  }, [shops, query])

  const activeShop = activeShopId && activeShopId !== UNASSIGNED ? shops.find((s) => s.id === activeShopId) ?? null : null

  const detailOrders = useMemo(() => {
    if (!activeShopId) return []
    const q = orderQuery.trim().toLowerCase()
    return orders
      .filter((o) => {
        const belongs =
          activeShopId === UNASSIGNED ? !o.shopId || !shopNames.has(o.shopId) : o.shopId === activeShopId
        if (!belongs) return false
        if (!q) return true
        const hay = `${o.id} ${o.customer?.name ?? ''} ${o.customer?.shopName ?? ''} ${o.customer?.phone ?? ''} ${o.customer?.email ?? ''} ${o.items.map((i) => `${i.name} ${i.company}`).join(' ')}`.toLowerCase()
        return hay.includes(q)
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  }, [orders, activeShopId, orderQuery, shopNames])

  const selectedOrders = useMemo(() => detailOrders.filter((o) => selectedIds.has(o.id)), [detailOrders, selectedIds])
  const sameShopMatchIds = useMemo(() => {
    const keys = new Set(selectedOrders.map((o) => shopMatchKey(o, shopNames)).filter(Boolean))
    if (!keys.size) return []
    return detailOrders.filter((o) => keys.has(shopMatchKey(o, shopNames))).map((o) => o.id)
  }, [detailOrders, selectedOrders, shopNames])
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
      await navigator.share({ files: [file], title: `Receipts (${selectedOrders.length})`, text: summary })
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
      setPdfPreview(await generateCombinedReceiptsPreview(selectedOrders, pdfBiz, language))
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

  const handleDeleteShop = async (s: Shop) => {
    const count = shopStats.map.get(s.id)?.count ?? 0
    if (count > 0) {
      return void notice({
        tone: 'warning',
        title: ta('cantDeleteShopTitle', { name: s.name }),
        message: ta('cantDeleteShopMsg'),
        details: [
          { label: ta('colShopName'), value: s.name },
          { label: ta('colTotalOrders'), value: count },
        ],
      })
    }
    const ok = await confirm({
      tone: 'danger',
      title: ta('deleteShopTitle'),
      message: ta('deleteShopMsg'),
      details: [{ label: ta('colShopName'), value: s.name }],
      confirmLabel: ta('deleteBtn'),
    })
    if (!ok) return
    try {
      await deleteShop(s.id)
      if (activeShopId === s.id) closeShop()
    } catch (err) {
      toast.error((err as Error).message || 'Could not delete shop')
    }
  }

  const openShop = (id: string) => {
    setSearchParams({ shop: id })
    setOrderQuery('')
    setOpenOrderId(null)
    setSelectedIds(new Set())
  }

  const closeShop = () => {
    setSearchParams({})
    setOrderQuery('')
    setOpenOrderId(null)
    setSelectedIds(new Set())
  }

  useEffect(() => {
    window.scrollTo(0, 0)
  }, [activeShopId])

  // ── Shop-Wise Order Details View ───────────────────────────────────────────
  if (activeShopId) {
    const isUnassigned = activeShopId === UNASSIGNED
    const heading = isUnassigned ? ta('unassignedBillsTitle') : activeShop?.name ?? ta('navShops')
    const totalValue = detailOrders.reduce((s, o) => s + o.total, 0)
    const lastOrderAt = detailOrders[0]?.createdAt ?? null

    return (
      <div className={`mx-auto flex max-w-[980px] flex-col gap-5 max-md:gap-3.5 ${selectedOrders.length ? 'pb-24' : ''}`}>
        {receiptOrder && <ReceiptDialog order={receiptOrder} onClose={() => setReceiptOrder(null)} />}
        {movingOrder && <MoveOrderDialog order={movingOrder} onClose={() => setMovingOrder(null)} />}
        {bulkMoving && selectedOrders.length > 0 && (
          <MoveOrderDialog
            orders={selectedOrders}
            onClose={() => setBulkMoving(false)}
            onMoved={() => setSelectedIds(new Set())}
          />
        )}
        {shopModal.open && (
          <AddShopModal
            shop={shopModal.shop}
            onClose={() => setShopModal({ open: false, shop: null })}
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

        <div className="sticky top-[62px] z-20 flex items-center justify-between gap-2.5 rounded-2xl border border-[#ececf0] bg-[#f4f4f7]/95 px-2.5 py-2 shadow-sm backdrop-blur-md dark:border-[#45464c] dark:bg-[#26272b]/95 lg:top-[72px]">
          <button type="button" onClick={closeShop} className={`${btnSoft} shrink-0 whitespace-nowrap`}>
            {ta('backToShops')} <span aria-hidden className="h-4 w-px shrink-0 bg-current opacity-30" /> <ArrowLeft size={15} aria-hidden />
          </button>
          {activeShop && (
            <button
              type="button"
              onClick={() => setShopModal({ open: true, shop: activeShop })}
              className={`${btnSoft} shrink-0 whitespace-nowrap`}
            >
              {ta('editBtn')} <span aria-hidden className="h-4 w-px shrink-0 bg-current opacity-30" /> <Pencil size={14} aria-hidden />
            </button>
          )}
        </div>

        <div className="rounded-2xl border border-[#ececf0] bg-white p-5 shadow-[0_1px_3px_rgba(0,0,0,0.04)] dark:border-[#45464c] dark:bg-[#34353a] max-md:p-4">
          <div className="flex flex-wrap items-center gap-3">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-brand/10 text-brand dark:bg-brand/20">
              {isUnassigned ? <FolderOpen size={22} aria-hidden /> : <Store size={22} aria-hidden />}
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="m-0 truncate text-[20px] font-extrabold text-ink max-md:text-[17px]">{heading}</h2>
              <p className="m-0 mt-0.5 text-[12.5px] text-muted">
                {detailOrders.length} {detailOrders.length === 1 ? ta('orderWord') : ta('ordersWord')}
                {lastOrderAt ? ` · ${ta('colLastOrderDate')}: ${dateOnly(lastOrderAt)}` : ''}
                {detailOrders.length > 0 ? ` · ${inr(totalValue)}` : ''}
              </p>
            </div>
          </div>
        </div>

        <label className="relative block">
          <Search size={15} aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
          <input
            value={orderQuery}
            onChange={(e) => setOrderQuery(e.target.value)}
            placeholder={ta('searchOrdersPlaceholder')}
            aria-label={ta('searchOrdersPlaceholder')}
            className="h-10 w-full rounded-full border border-transparent bg-white pl-10 pr-4 text-[13px] text-ink outline-none focus:border-brand dark:bg-[#34353a]"
          />
        </label>

        {detailOrders.length === 0 ? (
          <p className="m-0 flex flex-col items-center gap-2 rounded-2xl bg-white py-16 text-center text-[14px] text-muted dark:bg-[#34353a]">
            <ShoppingBag size={26} aria-hidden /> {ta('noBillsInShop')}
          </p>
        ) : (
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {detailOrders.map((o) => (
              <OrderRow
                key={o.id}
                order={o}
                open={openOrderId === o.id}
                selected={selectedIds.has(o.id)}
                shopName={o.shopId ? shopNames.get(o.shopId) : undefined}
                onToggle={() => setOpenOrderId(openOrderId === o.id ? null : o.id)}
                onSelectToggle={() => toggleSelect(o.id)}
                onReceipt={() => void openSingleReceipt(o)}
                onMove={() => setMovingOrder(o)}
              />
            ))}
          </ul>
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
              {selectedOrders.length < detailOrders.length && (
                <button
                  type="button"
                  onClick={() => setSelectedIds(new Set(detailOrders.map((o) => o.id)))}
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

  // ── Shop-Wise Overview View ────────────────────────────────────────────────
  return (
    <div className="mx-auto flex max-w-[1140px] flex-col gap-5 max-md:gap-3.5">
      {shopModal.open && (
        <AddShopModal
          shop={shopModal.shop}
          onClose={() => setShopModal({ open: false, shop: null })}
        />
      )}

      {/* Summary stats */}
      <div className="grid grid-cols-3 gap-3 max-md:grid-cols-2 max-md:gap-2">
        {[
          { label: ta('statTotalShops'), value: String(shops.length), Icon: Store, tone: 'bg-brand/10 text-brand dark:bg-brand/20' },
          { label: ta('statClassifiedOrders'), value: String(shopStats.classifiedCount), Icon: ReceiptText, tone: 'bg-[#dff5e8] text-[#1c6b3c] dark:bg-[#1d3a2a] dark:text-[#7fd6a1]' },
          { label: ta('statUnassignedOrders'), value: String(shopStats.unassignedCount), Icon: FolderOpen, tone: 'bg-[#fdf0d5] text-[#8a5a00] dark:bg-[#3f3218] dark:text-[#f0c56b]' },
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

      {/* Search & single reusable Add Shop button */}
      <div className="flex flex-wrap items-center gap-2.5">
        <label className="relative block min-w-[220px] flex-1">
          <Search size={15} aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={ta('searchShopsPlaceholder')}
            aria-label={ta('searchShopsPlaceholder')}
            className="h-10 w-full rounded-full border border-transparent bg-white pl-10 pr-4 text-[13px] text-ink outline-none focus:border-brand dark:bg-[#34353a]"
          />
        </label>
        <button
          type="button"
          onClick={() => setShopModal({ open: true, shop: null })}
          className={btnPrimary}
        >
          {ta('addShopBtn')} <span aria-hidden className="h-4 w-px shrink-0 bg-white/40" /> <Plus size={15} aria-hidden />
        </button>
      </div>

      {/* Shop-Wise Overview Table */}
      <div className="overflow-hidden rounded-2xl border border-[#ececf0] bg-white shadow-[0_1px_3px_rgba(0,0,0,0.04)] dark:border-[#45464c] dark:bg-[#34353a]">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[600px] border-collapse text-left text-[13.5px]">
            <thead>
              <tr className="border-b border-[#ececf0] text-[11.5px] uppercase tracking-wide text-muted dark:border-[#45464c]">
                <th className="px-5 py-3.5 font-bold">{ta('colShopName')}</th>
                <th className="px-4 py-3.5 text-center font-bold">{ta('colTotalOrders')}</th>
                <th className="px-4 py-3.5 font-bold">{ta('colLastOrderDate')}</th>
                <th className="px-4 py-3.5 text-right font-bold">{ta('colTotal')}</th>
                <th className="px-5 py-3.5 text-right font-bold" />
              </tr>
            </thead>
            <tbody>
              {filteredShops.map((shop) => {
                const st = shopStats.map.get(shop.id)
                const count = st?.count ?? 0
                const lastAt = st?.lastAt ?? null
                const revenue = st?.revenue ?? 0
                return (
                  <tr
                    key={shop.id}
                    className="group cursor-pointer border-b border-[#f1f1f4] transition-colors last:border-b-0 hover:bg-[#faf7f7] dark:border-[#45464c] dark:hover:bg-[#2f3035]"
                    onClick={() => openShop(shop.id)}
                  >
                    <td className="px-5 py-3.5">
                      <span className="flex items-center gap-3">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand/10 text-brand dark:bg-brand/20">
                          <Store size={18} aria-hidden />
                        </span>
                        <span className="font-bold text-ink group-hover:text-brand">{shop.name}</span>
                      </span>
                    </td>
                    <td className="px-4 py-3.5 text-center">
                      <span className="inline-flex min-w-[36px] items-center justify-center rounded-full bg-black/5 px-2.5 py-0.5 text-[12.5px] font-bold text-ink dark:bg-white/10">
                        {count}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 text-muted">
                      {lastAt ? (
                        <span className="inline-flex items-center gap-1.5 font-medium text-ink">
                          <CalendarClock size={14} aria-hidden className="text-brand" /> {dateOnly(lastAt)}
                        </span>
                      ) : (
                        <span>{ta('noOrdersForShop')}</span>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-right font-extrabold text-ink">
                      <span className="inline-flex items-center gap-0.5">
                        <IndianRupee size={13} aria-hidden className="text-muted" />
                        {inr(revenue).replace(/^₹/, '')}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-right" onClick={(e) => e.stopPropagation()}>
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          aria-label={`${ta('editBtn')} ${shop.name}`}
                          title={ta('editBtn')}
                          className={iconBtn}
                          onClick={() => setShopModal({ open: true, shop })}
                        >
                          <Pencil size={15} aria-hidden />
                        </button>
                        <button
                          type="button"
                          aria-label={`${ta('deleteBtn')} ${shop.name}`}
                          title={count ? ta('cantDeleteShopTitle', { name: shop.name }) : ta('deleteBtn')}
                          className={`${iconBtn} ${count ? 'opacity-40' : ''}`}
                          onClick={() => void handleDeleteShop(shop)}
                        >
                          <Trash2 size={15} aria-hidden />
                        </button>
                      </div>
                    </td>
                  </tr>
                )
              })}

              {filteredShops.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-5 py-12 text-center text-[14px] text-muted">
                    {shops.length === 0 ? ta('noShopsYetHint') : ta('noShopsMatch')}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Historical / unassigned orders quick card */}
      {shopStats.unassignedCount > 0 && (
        <button
          type="button"
          onClick={() => openShop(UNASSIGNED)}
          className="flex w-full cursor-pointer items-center justify-between gap-4 rounded-2xl border border-[#f0c56b]/45 bg-[#fff9ec] px-5 py-4 text-left transition-all hover:border-[#d97706]/60 dark:border-[#f0c56b]/30 dark:bg-[#3a3019]"
        >
          <span className="flex min-w-0 items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#fdf0d5] text-[#8a5a00] dark:bg-[#52401b] dark:text-[#f0c56b]">
              <FolderOpen size={18} aria-hidden />
            </span>
            <span className="min-w-0">
              <span className="block text-[14.5px] font-bold text-ink">{ta('unassignedBillsTitle')}</span>
              <span className="block text-[12px] text-muted">{ta('unassignedBillsSub')}</span>
            </span>
          </span>
          <span className="shrink-0 text-right">
            <span className="block text-[16px] font-extrabold text-[#8a5a00] dark:text-[#f0c56b]">
              {shopStats.unassignedCount} {shopStats.unassignedCount === 1 ? ta('orderWord') : ta('ordersWord')}
            </span>
            {shopStats.unassignedLast && (
              <span className="block text-[11px] text-muted">{dateOnly(shopStats.unassignedLast)}</span>
            )}
          </span>
        </button>
      )}
    </div>
  )
}
