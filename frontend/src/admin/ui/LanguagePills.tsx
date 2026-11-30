import { ChevronDown, Languages } from 'lucide-react'
import { useAdminI18n } from '../../i18n/adminTranslations'

/** Shared 3-language dropdown selector (English / हिन्दी / मराठी) for the admin UI, defaulting to English. */
export default function LanguagePills({ compact = false, fullWidth = false }: { compact?: boolean; fullWidth?: boolean }) {
  const { language, setLanguage, languages, ta } = useAdminI18n()
  return (
    <div className={`relative inline-flex items-center ${fullWidth ? 'w-full' : ''}`}>
      <Languages
        size={compact ? 13 : 15}
        aria-hidden
        className="pointer-events-none absolute left-3 text-brand"
      />
      <select
        aria-label={ta('language')}
        value={language || 'en'}
        onChange={(e) => setLanguage(e.target.value)}
        className={`w-full cursor-pointer appearance-none rounded-xl border border-line bg-white text-ink outline-none transition-colors hover:border-brand/60 focus:border-brand dark:border-[#55565d] dark:bg-[#2b2c30] ${
          compact ? 'h-8 pl-8 pr-8 text-[12px] font-semibold' : 'h-[44px] pl-9 pr-9 text-sm font-medium max-md:h-[38px] max-md:text-[13px]'
        }`}
      >
        {languages.map((l) => (
          <option key={l.code} value={l.code}>
            {l.label}
          </option>
        ))}
      </select>
      <ChevronDown
        size={compact ? 14 : 16}
        aria-hidden
        className="pointer-events-none absolute right-2.5 text-muted"
      />
    </div>
  )
}
