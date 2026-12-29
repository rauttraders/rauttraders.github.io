import { Check, Plus, X } from 'lucide-react'
import { useState } from 'react'
import { useAdminI18n } from '../../i18n/adminTranslations'
import { validateText } from '../../lib/validation'
import { useStore } from '../../store/StoreContext'
import type { Shop } from '../../store/types'
import { btnPrimary, btnSoft } from './Card'
import Modal from './Modal'

interface AddShopModalProps {
  /** Provide `shop` to rename an existing shop; omit to add a new shop. */
  shop?: Shop | null
  onClose: () => void
  onSaved?: (shop: Shop) => void
}

/** Single reusable dialog for adding or renaming a shop across Shop Details, dropdowns, and order forms. */
export default function AddShopModal({ shop, onClose, onSaved }: AddShopModalProps) {
  const { shops, createShop, renameShop } = useStore()
  const { ta } = useAdminI18n()
  const [name, setName] = useState(shop?.name ?? '')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const trimmed = name.trim()
    if (!trimmed) return setErr(ta('shopNameRequired'))
    const problem = validateText(trimmed, 120, ta('shopNameLabel'))
    if (problem) return setErr(problem)
    const dup = shops.some(
      (s) => s.id !== shop?.id && s.name.trim().toLowerCase() === trimmed.toLowerCase(),
    )
    if (dup) return setErr(ta('shopNameDuplicate'))

    setBusy(true)
    setErr('')
    try {
      const saved = shop ? await renameShop(shop.id, trimmed) : await createShop(trimmed)
      onSaved?.(saved)
      onClose()
    } catch (error) {
      setErr((error as Error).message || ta('couldNotSaveShop'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title={shop ? ta('renameShopTitle') : ta('addShopBtn')} onClose={onClose}>
      <form onSubmit={(e) => void submit(e)} noValidate className="flex flex-col gap-4">
        <label className="block">
          <span className="mb-1.5 block text-xs font-semibold text-muted">{ta('shopNameLabel')}</span>
          <input
            autoFocus
            value={name}
            onChange={(e) => {
              setName(e.target.value)
              if (err) setErr('')
            }}
            placeholder={ta('shopNamePlaceholder')}
            aria-invalid={!!err}
            className="h-[44px] w-full rounded-xl border border-line bg-white px-4 text-sm text-ink outline-none transition-all focus:border-brand focus:shadow-[0_0_0_3px_rgba(239,83,80,0.15)] dark:bg-[#2b2c30]"
          />
          {err && (
            <p role="alert" className="mb-0 mt-1.5 text-xs font-semibold text-[#c62f2c]">
              {err}
            </p>
          )}
        </label>

        <div className="flex items-center justify-end gap-2 border-t border-[#ececf0] pt-4 dark:border-[#45464c]">
          <button type="button" onClick={onClose} className={btnSoft}>
            {ta('cancel')} <span aria-hidden className="h-4 w-px shrink-0 bg-current opacity-30" /> <X size={15} aria-hidden />
          </button>
          <button type="submit" disabled={busy} className={btnPrimary}>
            {busy ? ta('saving') : shop ? ta('saveShort') : ta('addShopBtn')}{' '}
            <span aria-hidden className="h-4 w-px shrink-0 bg-white/40" />{' '}
            {shop ? <Check size={15} aria-hidden /> : <Plus size={15} aria-hidden />}
          </button>
        </div>
      </form>
    </Modal>
  )
}
