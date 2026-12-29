import { Check, ChevronDown, Plus, Search, Store } from 'lucide-react'
import { useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { useAdminI18n } from '../../i18n/adminTranslations'
import { useStore } from '../../store/StoreContext'
import type { Shop } from '../../store/types'
import AddShopModal from './AddShopModal'
import { usePopover } from './usePopover'

interface ShopSelectProps {
  /** Currently selected shop id, or '' for none / unassigned. */
  value: string
  /** Called with the chosen shop (or null when cleared / unassigned). */
  onChange: (shop: Shop | null) => void
  /** Optional placeholder when no shop is selected. */
  placeholder?: string
  /** Optional label for accessibility. */
  ariaLabel?: string
  /** Extra classes for the trigger button. */
  className?: string
  /** Label for the blank option (defaults to "None / Unassigned"). */
  emptyLabel?: string
  /** Set false when selecting a shop is mandatory (hides the Unassigned option). */
  allowEmpty?: boolean
  /** Highlight trigger border in error state. */
  invalid?: boolean
}

/**
 * Reusable Shop Name dropdown populated from saved shops.
 * If the needed shop isn't listed, the single reusable "Add Shop" button at the bottom opens AddShopModal
 * and automatically selects the newly created shop once saved.
 */
export default function ShopSelect({
  value,
  onChange,
  placeholder,
  ariaLabel,
  className = '',
  emptyLabel,
  allowEmpty = true,
  invalid = false,
}: ShopSelectProps) {
  const { shops } = useStore()
  const { ta } = useAdminI18n()
  const { open, setOpen, anchor, pop, pos } = usePopover<HTMLButtonElement>()
  const [query, setQuery] = useState('')
  const [addingShop, setAddingShop] = useState(false)

  const selected = useMemo(() => shops.find((s) => s.id === value) ?? null, [shops, value])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return shops
    return shops.filter((s) => s.name.toLowerCase().includes(q))
  }, [shops, query])

  const toggle = () => {
    if (!open) setQuery('')
    setOpen((o) => !o)
  }

  const pick = (shop: Shop | null) => {
    onChange(shop)
    setOpen(false)
    setQuery('')
  }

  return (
    <>
      <button
        ref={anchor}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel ?? ta('selectShopPlaceholder')}
        onClick={toggle}
        className={`flex h-10 w-full cursor-pointer items-center justify-between gap-2 rounded-xl border bg-[#fafafa] px-3 text-left text-[13px] outline-none transition-all dark:bg-[#2a2b30] ${
          open
            ? 'border-brand shadow-[0_0_0_3px_rgba(239,83,80,0.15)]'
            : invalid
              ? 'border-[#c62f2c] shadow-[0_0_0_2px_rgba(198,47,44,0.12)]'
              : 'border-line hover:border-brand/60'
        } ${selected ? 'font-semibold text-ink' : 'text-muted'} ${className}`}
      >
        <span className="flex min-w-0 items-center gap-2">
          <Store size={14} aria-hidden className={selected ? 'shrink-0 text-brand' : 'shrink-0 text-muted'} />
          <span className="truncate">{selected ? selected.name : placeholder ?? ta('selectShopPlaceholder')}</span>
        </span>
        <ChevronDown
          size={15}
          aria-hidden
          className={`shrink-0 text-muted transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {open &&
        createPortal(
          <div
            ref={pop}
            role="listbox"
            aria-label={ariaLabel ?? ta('selectShopPlaceholder')}
            style={{
              position: 'fixed',
              top: pos.top,
              bottom: pos.bottom,
              left: Math.max(12, pos.left),
              width: Math.max(240, pos.width),
              maxHeight: Math.min(340, pos.maxHeight),
            }}
            className="z-[300] flex flex-col overflow-hidden rounded-2xl border border-[#e3e3e8] bg-white shadow-[0_16px_40px_rgba(0,0,0,0.2)] dark:border-[#55565d] dark:bg-[#34353a]"
          >
            {shops.length > 5 && (
              <div className="shrink-0 border-b border-[#ececf0] p-2 dark:border-[#45464c]">
                <label className="relative block">
                  <Search size={14} aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted" />
                  <input
                    autoFocus
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={ta('searchShopsPlaceholder')}
                    className="h-8 w-full rounded-lg border border-line bg-[#fafafa] pl-8 pr-2.5 text-[12.5px] text-ink outline-none focus:border-brand dark:bg-[#2b2c30]"
                  />
                </label>
              </div>
            )}

            <div className="flex-1 overflow-y-auto p-1.5">
              {allowEmpty && (
                <button
                  type="button"
                  role="option"
                  aria-selected={!selected}
                  onClick={() => pick(null)}
                  className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg border-0 px-2.5 py-2 text-left text-[12.5px] transition-colors ${
                    !selected
                      ? 'bg-brand/10 font-bold text-brand dark:bg-brand/20'
                      : 'bg-transparent font-medium text-muted hover:bg-black/5 dark:hover:bg-white/10'
                  }`}
                >
                  <span className="truncate">{emptyLabel ?? ta('unassignedOption')}</span>
                  {!selected && <Check size={14} aria-hidden className="shrink-0 text-brand" />}
                </button>
              )}

              {filtered.map((shop) => {
                const active = shop.id === value
                return (
                  <button
                    key={shop.id}
                    type="button"
                    role="option"
                    aria-selected={active}
                    onClick={() => pick(shop)}
                    className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg border-0 px-2.5 py-2 text-left text-[13px] transition-colors ${
                      active
                        ? 'bg-brand/10 font-bold text-brand dark:bg-brand/20'
                        : 'bg-transparent font-medium text-ink hover:bg-black/5 dark:hover:bg-white/10'
                    }`}
                  >
                    <span className="truncate">{shop.name}</span>
                    {active && <Check size={14} aria-hidden className="shrink-0 text-brand" />}
                  </button>
                )
              })}

              {filtered.length === 0 && (
                <p className="m-0 px-2.5 py-3 text-center text-[12px] text-muted">
                  {shops.length === 0 ? ta('noShopsYetHint') : ta('noShopsMatch')}
                </p>
              )}
            </div>

            {/* Reuse the single Add Shop button action at the bottom of the dropdown */}
            <div className="shrink-0 border-t border-[#ececf0] p-1.5 dark:border-[#45464c]">
              <button
                type="button"
                onClick={() => {
                  setOpen(false)
                  setAddingShop(true)
                }}
                className="flex h-9 w-full cursor-pointer items-center justify-center gap-2 rounded-xl border-0 bg-brand/10 text-[12.5px] font-semibold text-brand transition-colors hover:bg-brand hover:text-white dark:bg-brand/20"
              >
                {ta('addShopBtn')} <span aria-hidden className="h-3.5 w-px shrink-0 bg-current opacity-30" /> <Plus size={14} aria-hidden />
              </button>
            </div>
          </div>,
          document.body,
        )}

      {addingShop && (
        <AddShopModal
          onClose={() => setAddingShop(false)}
          onSaved={(created) => {
            onChange(created)
          }}
        />
      )}
    </>
  )
}
