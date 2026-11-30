import { ChevronDown, Languages, Moon, Palette, Sun, UserRound } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { languages, useLanguage } from '../../hooks/useLanguage'

export interface ProfileMenuProps {
  theme: 'light' | 'dark'
  onThemeChange: (theme: 'light' | 'dark') => void
  language: string
  onLanguageChange: (code: string) => void
  showLabel?: boolean
}

/** Opens a small dropdown with the language and theme choices (there are no customer accounts). */
export default function ProfileMenu({ theme, onThemeChange, language, onLanguageChange }: ProfileMenuProps) {
  const { t } = useLanguage()
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const panelId = useId()

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        aria-label="Language and theme" title="Language and theme"
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((v) => !v)}
        className="relative flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent p-0 text-ink transition-colors hover:bg-brand/10 hover:text-brand focus-visible:outline-2 focus-visible:outline-brand"
      >
        <UserRound size={20} aria-hidden />
      </button>

      {open && (
        <div
          id={panelId}
          className="absolute right-0 top-full z-[1100] mt-3 w-[236px] max-w-[calc(100vw-24px)] overflow-hidden rounded-xl border border-[#ececf0] bg-white shadow-[0_10px_28px_rgba(0,0,0,0.16)] dark:border-[#45464c] dark:bg-[#3a3b41]"
        >
          <div className="border-t border-[#ececf0] px-3 py-2.5 dark:border-[#45464c]">
            <p className="m-0 mb-1.5 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.1em] text-muted">
              <Languages size={12} className="text-brand" aria-hidden /> {t('language')}
            </p>
            <div className="relative">
              <select
                aria-label={t('language')}
                value={language || 'en'}
                onChange={(e) => onLanguageChange(e.target.value)}
                className="h-8 w-full cursor-pointer appearance-none rounded-lg border border-[#e3e3e8] bg-white pl-2.5 pr-7 text-[12.5px] font-semibold text-ink outline-none transition-colors hover:border-brand/60 focus:border-brand dark:border-[#55565d] dark:bg-[#2b2c30]"
              >
                {languages.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.label}
                  </option>
                ))}
              </select>
              <ChevronDown size={14} aria-hidden className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-muted" />
            </div>
          </div>

          <div className="flex items-center gap-2 border-t border-[#ececf0] px-3 py-2.5 dark:border-[#45464c]">
            <Palette size={14} aria-hidden className="shrink-0 text-brand" />
            <span id={`${panelId}-theme`} className="flex-1 text-[13px] font-semibold text-ink">{theme === 'dark' ? t('darkMode') : t('lightMode')}</span>
            <button
              type="button"
              role="switch"
              aria-checked={theme === 'dark'}
              aria-labelledby={`${panelId}-theme`}
              onClick={() => onThemeChange(theme === 'dark' ? 'light' : 'dark')}
              className={`relative h-5 w-9 shrink-0 cursor-pointer rounded-full border-0 p-0 transition-colors ${theme === 'dark' ? 'bg-brand' : 'bg-[#c9c9ce] dark:bg-[#55565d]'}`}
            >
              <span className={`absolute left-0.5 top-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-white shadow transition-transform ${theme === 'dark' ? 'translate-x-4 text-brand' : 'text-[#6b6c74]'}`}>
                {theme === 'dark' ? <Moon size={9} aria-hidden /> : <Sun size={9} aria-hidden />}
              </span>
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
