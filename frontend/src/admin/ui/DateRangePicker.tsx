import { CalendarDays, Check, ChevronDown, X } from 'lucide-react'
import { useState } from 'react'
import { createPortal } from 'react-dom'
import { useAdminI18n } from '../../i18n/adminTranslations'
import { dayKey, lastNDays, rangeDays, sod } from '../analytics'
import type { Range } from '../analytics'
import { btnPrimary, btnSoft } from './Card'
import { usePopover } from './usePopover'

const same = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()

const fmt = (d: Date, year = false) =>
  d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', ...(year ? { year: 'numeric' } : {}) })

const parseLocalDate = (s: string): Date | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s)
  if (!m) return null
  const y = Number(m[1])
  const mo = Number(m[2])
  const d = Number(m[3])
  const dt = new Date(y, mo - 1, d)
  if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null
  return sod(dt)
}

interface Props {
  value: Range
  onChange: (r: Range) => void
}

/** Explicit From / To date-range picker with quick presets (no click-and-drag calendar). */
export default function DateRangePicker({ value, onChange }: Props) {
  const { open, setOpen, anchor, pop, pos } = usePopover<HTMLButtonElement>()
  const { ta } = useAdminI18n()
  const [fromStr, setFromStr] = useState(() => dayKey(value.from))
  const [toStr, setToStr] = useState(() => dayKey(value.to))

  const today = sod(new Date())
  const todayKey = dayKey(today)
  const monthBegin = new Date(today.getFullYear(), today.getMonth(), 1)

  const label = same(value.from, value.to) ? fmt(value.from, true) : `${fmt(value.from)} – ${fmt(value.to, true)}`

  const toggle = () => {
    if (!open) {
      setFromStr(dayKey(value.from))
      setToStr(dayKey(value.to))
    }
    setOpen((o) => !o)
  }

  const fromDate = parseLocalDate(fromStr)
  const toDate = parseLocalDate(toStr)
  const isFuture = (fromDate !== null && fromDate > today) || (toDate !== null && toDate > today)
  const isInverted = fromDate !== null && toDate !== null && fromDate > toDate
  const isValid = fromDate !== null && toDate !== null && !isFuture && !isInverted
  const draftDays = isValid ? rangeDays({ from: fromDate, to: toDate }) : null

  const applyRange = (r: Range) => {
    onChange(r)
    setFromStr(dayKey(r.from))
    setToStr(dayKey(r.to))
    setOpen(false)
  }

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!isValid || !fromDate || !toDate) return
    applyRange({ from: fromDate, to: toDate })
  }

  const presets: { label: string; range: Range }[] = [
    { label: ta('rangeToday'), range: { from: today, to: today } },
    { label: ta('range7'), range: lastNDays(7) },
    { label: ta('range30'), range: lastNDays(30) },
    { label: ta('rangeThisMonth'), range: { from: monthBegin, to: today } },
  ]

  const isPresetActive = (r: Range) => same(value.from, r.from) && same(value.to, r.to)

  const narrow = typeof window !== 'undefined' && window.innerWidth < 640
  const popStyle: React.CSSProperties = narrow
    ? { position: 'fixed', top: pos.top, bottom: pos.bottom, left: 12, right: 12, maxHeight: pos.maxHeight }
    : { position: 'fixed', top: pos.top, bottom: pos.bottom, right: Math.max(12, pos.right), maxHeight: pos.maxHeight }

  const dateInputCls =
    'h-10 w-full rounded-xl border border-line bg-white px-3 text-[13.5px] font-semibold text-ink outline-none transition-all focus:border-brand focus:shadow-[0_0_0_3px_rgba(239,83,80,0.15)] dark:border-[#55565d] dark:bg-[#2b2c30] dark:[color-scheme:dark]'

  return (
    <div className="inline-block">
      <button
        ref={anchor}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={toggle}
        className={`flex h-10 cursor-pointer items-center gap-2.5 rounded-full border bg-white pl-4 pr-3.5 text-[13px] font-semibold text-ink shadow-sm outline-none transition-all dark:bg-[#34353a] ${
          open ? 'border-brand shadow-[0_0_0_3px_rgba(239,83,80,0.15)]' : 'border-transparent hover:border-brand/50'
        }`}
      >
        <CalendarDays size={16} aria-hidden className="text-brand" />
        {label}
        <ChevronDown size={15} aria-hidden className={`text-muted transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open &&
        createPortal(
          <div
            ref={pop}
            role="dialog"
            aria-label="Choose date range"
            style={popStyle}
            className="z-[300] overflow-y-auto rounded-2xl border border-[#e3e3e8] bg-white shadow-[0_16px_40px_rgba(0,0,0,0.18)] dark:border-[#55565d] dark:bg-[#34353a]"
          >
            <form onSubmit={submit} className="w-[332px] p-4 max-sm:w-full">
              {/* Quick presets */}
              <div className="grid grid-cols-2 gap-1.5">
                {presets.map((p) => {
                  const active = isPresetActive(p.range)
                  return (
                    <button
                      key={p.label}
                      type="button"
                      onClick={() => applyRange(p.range)}
                      className={`h-8 cursor-pointer rounded-full border px-3 text-[12px] font-semibold transition-colors ${
                        active
                          ? 'border-brand bg-brand/10 text-brand dark:bg-brand/20'
                          : 'border-line bg-transparent text-ink hover:border-brand/50 hover:text-brand dark:border-[#55565d]'
                      }`}
                    >
                      {p.label}
                    </button>
                  )
                })}
              </div>

              {/* Explicit From / To date inputs */}
              <div className="mt-4 grid gap-3 border-t border-[#ececf0] pt-4 dark:border-[#45464c]">
                <label className="block">
                  <span className="mb-1 block text-[12px] font-semibold text-muted">{ta('fromDateLabel')}</span>
                  <input
                    type="date"
                    value={fromStr}
                    max={toStr && toStr <= todayKey ? toStr : todayKey}
                    onChange={(e) => setFromStr(e.target.value)}
                    className={dateInputCls}
                    required
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-[12px] font-semibold text-muted">{ta('toDateLabel')}</span>
                  <input
                    type="date"
                    value={toStr}
                    min={fromStr || undefined}
                    max={todayKey}
                    onChange={(e) => setToStr(e.target.value)}
                    className={dateInputCls}
                    required
                  />
                </label>
              </div>

              {/* Summary or validation error */}
              {isFuture ? (
                <p role="alert" className="mb-0 mt-3 text-[12px] font-semibold text-[#c62f2c]">
                  {ta('futureDateError')}
                </p>
              ) : isInverted ? (
                <p role="alert" className="mb-0 mt-3 text-[12px] font-semibold text-[#c62f2c]">
                  {ta('invalidDateRange')}
                </p>
              ) : draftDays !== null ? (
                <p className="mb-0 mt-3 text-center text-[12px] font-semibold text-muted">
                  {ta('daysSelected', { n: draftDays, unit: draftDays === 1 ? ta('dayWord') : ta('daysWord') })}
                </p>
              ) : null}

              {/* Actions (label | icon) */}
              <div className="mt-4 flex items-center gap-2 border-t border-[#ececf0] pt-3 dark:border-[#45464c]">
                <button type="button" onClick={() => setOpen(false)} className={`${btnSoft} !h-9 flex-1 !px-3 !text-[12.5px]`}>
                  {ta('cancel')} <span aria-hidden className="h-3.5 w-px shrink-0 bg-current opacity-30" /> <X size={14} aria-hidden />
                </button>
                <button type="submit" disabled={!isValid} className={`${btnPrimary} !h-9 flex-1 !px-3 !text-[12.5px]`}>
                  {ta('applyDateRange')} <span aria-hidden className="h-3.5 w-px shrink-0 bg-white/40" /> <Check size={14} aria-hidden />
                </button>
              </div>
            </form>
          </div>,
          document.body,
        )}
    </div>
  )
}
