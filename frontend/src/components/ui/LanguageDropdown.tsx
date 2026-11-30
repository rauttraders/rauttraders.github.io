import { Check, ChevronDown, Languages } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { languages } from '../../hooks/useLanguage'

interface LanguageDropdownProps {
  value: string
  onChange: (code: string) => void
  label: string
  compact?: boolean
  fullWidth?: boolean
}

/** Custom UI-themed language dropdown (English / हिन्दी / मराठी) defaulting to English. */
export default function LanguageDropdown({
  value,
  onChange,
  label,
  compact = false,
  fullWidth = false,
}: LanguageDropdownProps) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const listId = useId()
  const current = languages.find((l) => l.code === value) ?? languages[0]

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const onTriggerKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (!open) {
        setOpen(true)
        return
      }
      const idx = Math.max(0, languages.findIndex((l) => l.code === current.code))
      const nextIdx = (idx + (e.key === 'ArrowDown' ? 1 : languages.length - 1)) % languages.length
      onChange(languages[nextIdx].code)
    }
  }

  return (
    <div ref={rootRef} className={`relative ${fullWidth ? 'w-full' : 'inline-block'}`}>
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-label={label}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={onTriggerKeyDown}
        className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl border bg-white text-left text-ink outline-none transition-all dark:bg-[#2b2c30] ${
          compact ? 'h-8 px-2.5 text-[12px] font-semibold' : 'h-[44px] px-3.5 text-sm font-medium max-md:h-[38px] max-md:px-3 max-md:text-[13px]'
        } ${
          open
            ? 'border-brand shadow-[0_0_0_3px_rgba(239,83,80,0.15)]'
            : 'border-line hover:border-brand/60 dark:border-[#55565d]'
        }`}
      >
        <span className="flex min-w-0 items-center gap-2">
          <Languages size={compact ? 13 : 15} aria-hidden className="shrink-0 text-brand" />
          <span className="truncate">{current.label}</span>
        </span>
        <ChevronDown
          size={compact ? 14 : 16}
          aria-hidden
          className={`shrink-0 text-muted transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {open && (
        <ul
          id={listId}
          role="listbox"
          aria-label={label}
          className="absolute right-0 top-full z-[1250] m-0 mt-1.5 min-w-full list-none rounded-xl border border-[#e3e3e8] bg-white p-1.5 shadow-[0_12px_32px_rgba(0,0,0,0.18)] dark:border-[#55565d] dark:bg-[#34353a]"
        >
          {languages.map((l) => {
            const active = current.code === l.code
            return (
              <li key={l.code} role="option" aria-selected={active}>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    onChange(l.code)
                    setOpen(false)
                  }}
                  className={`flex w-full cursor-pointer items-center justify-between gap-3 rounded-lg border-0 px-2.5 py-2 text-left text-[12.5px] transition-colors ${
                    active
                      ? 'bg-brand/10 font-bold text-brand'
                      : 'bg-transparent font-medium text-ink hover:bg-black/5 dark:hover:bg-white/10'
                  }`}
                >
                  <span className="whitespace-nowrap">{l.label}</span>
                  {active && <Check size={14} aria-hidden className="shrink-0 text-brand" />}
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
