import LanguageDropdown from '../../components/ui/LanguageDropdown'
import { useAdminI18n } from '../../i18n/adminTranslations'

/** Shared 3-language themed dropdown selector (English / हिन्दी / मराठी) for the admin UI. */
export default function LanguagePills({ compact = false, fullWidth = false }: { compact?: boolean; fullWidth?: boolean }) {
  const { language, setLanguage, ta } = useAdminI18n()
  return (
    <LanguageDropdown
      value={language}
      onChange={setLanguage}
      label={ta('language')}
      compact={compact}
      fullWidth={fullWidth}
    />
  )
}
