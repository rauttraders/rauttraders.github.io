import { Languages } from 'lucide-react'
import { useAdminI18n } from '../../i18n/adminTranslations'

/** Shared 3-language selector pills (English / हिन्दी / मराठी) for the admin UI. */
export default function LanguagePills({ compact = false }: { compact?: boolean }) {
  const { language, setLanguage, languages, ta } = useAdminI18n()
  return (
    <div role="group" aria-label={ta('language')} className="flex items-center gap-1">
      {!compact && <Languages size={14} aria-hidden className="mr-1 shrink-0 text-brand" />}
      {languages.map((l) => {
        const active = language === l.code
        return (
          <button
            key={l.code}
            type="button"
            aria-pressed={active}
            onClick={() => setLanguage(l.code)}
            className={`cursor-pointer whitespace-nowrap rounded-full border font-semibold transition-colors ${
              compact ? 'h-7 px-2.5 text-[11.5px]' : 'h-7 flex-1 px-2 text-[12px]'
            } ${
              active
                ? 'border-brand bg-brand text-white'
                : 'border-[#e3e3e8] bg-transparent text-ink hover:border-brand/60 hover:text-brand dark:border-[#55565d]'
            }`}
          >
            {l.label}
          </button>
        )
      })}
    </div>
  )
}
