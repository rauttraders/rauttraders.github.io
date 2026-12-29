import { FolderInput, X } from 'lucide-react'
import { useState } from 'react'
import { useToast } from '../../components/ui/Toast'
import { useAdminI18n } from '../../i18n/adminTranslations'
import { useStore } from '../../store/StoreContext'
import type { Order } from '../../store/types'
import { btnPrimary, btnSoft } from './Card'
import Modal from './Modal'
import ShopSelect from './ShopSelect'

interface MoveOrderDialogProps {
  /** Single order to move (backwards-compatible). */
  order?: Order
  /** Multiple orders to move together in one action. */
  orders?: Order[]
  onClose: () => void
  onMoved?: (shopId: string | null) => void
}

/** Moves one or many existing orders/bills under a shop classification without modifying any original order details. */
export default function MoveOrderDialog({ order, orders, onClose, onMoved }: MoveOrderDialogProps) {
  const { moveOrderToShop, moveOrdersToShop } = useStore()
  const { ta } = useAdminI18n()
  const toast = useToast()

  const list = orders?.length ? orders : order ? [order] : []
  const isBulk = list.length > 1
  const initialShop = list.length > 0 && list.every((o) => (o.shopId ?? '') === (list[0].shopId ?? '')) ? (list[0].shopId ?? '') : ''

  const [targetShopId, setTargetShopId] = useState(initialShop)
  const [busy, setBusy] = useState(false)

  const changed = isBulk ? list.some((o) => (o.shopId ?? null) !== (targetShopId || null)) : (targetShopId || null) !== (list[0]?.shopId ?? null)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!list.length) return onClose()
    if (!changed) return onClose()
    setBusy(true)
    try {
      const next = targetShopId || null
      if (isBulk) {
        await moveOrdersToShop(list.map((o) => o.id), next)
      } else {
        await moveOrderToShop(list[0].id, next)
      }
      onMoved?.(next)
      onClose()
    } catch (err) {
      toast.error((err as Error).message || ta('couldNotMoveOrder'))
    } finally {
      setBusy(false)
    }
  }

  const title = isBulk ? ta('moveOrdersTitle', { n: list.length }) : ta('moveOrderTitle', { id: list[0]?.id ?? '' })

  return (
    <Modal title={title} onClose={onClose}>
      <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-4">
        <p className="m-0 rounded-xl bg-[#fafafa] px-3.5 py-2.5 text-[12.5px] leading-relaxed text-muted dark:bg-[#2a2b30]">
          {ta('moveOrderNote')}
        </p>

        <label className="block">
          <span className="mb-1.5 block text-xs font-semibold text-muted">{ta('shopNameLabel')}</span>
          <ShopSelect
            value={targetShopId}
            onChange={(shop) => setTargetShopId(shop?.id ?? '')}
            emptyLabel={ta('unassignedOption')}
            ariaLabel={ta('shopNameLabel')}
          />
        </label>

        <div className="flex items-center justify-end gap-2 border-t border-[#ececf0] pt-4 dark:border-[#45464c]">
          <button type="button" onClick={onClose} className={btnSoft}>
            {ta('cancel')} <span aria-hidden className="h-4 w-px shrink-0 bg-current opacity-30" /> <X size={15} aria-hidden />
          </button>
          <button type="submit" disabled={busy || !changed} className={btnPrimary}>
            {busy ? ta('movingOrder') : ta('moveBtn')} <span aria-hidden className="h-4 w-px shrink-0 bg-white/40" /> <FolderInput size={15} aria-hidden />
          </button>
        </div>
      </form>
    </Modal>
  )
}
