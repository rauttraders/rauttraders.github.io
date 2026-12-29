import { Eye, EyeOff, Lock, LogIn, User } from 'lucide-react'
import { useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import AuthLayout from '../../components/auth/AuthLayout'
import { AdminIllustration } from '../../components/auth/illustrations'
import { useAdminI18n } from '../../i18n/adminTranslations'
import { useStore } from '../../store/StoreContext'
import { useAuth } from '../auth'
import LanguagePills from '../ui/LanguagePills'
import logo from '../../assets/logo.png'

export default function LoginPage() {
  const { authed, login } = useAuth()
  const { settings } = useStore()
  const { ta } = useAdminI18n()
  const navigate = useNavigate()
  const [user, setUser] = useState('')
  const [pass, setPass] = useState('')
  const [show, setShow] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  if (authed === null) return null
  if (authed) return <Navigate to="/admin" replace />

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    const err = await login(user, pass)
    setBusy(false)
    if (err) setError(err)
    else navigate('/admin', { replace: true })
  }

  const input =
    'h-[48px] w-full rounded-full border border-line bg-white pl-11 pr-4 text-sm text-ink outline-none transition-all focus:border-brand focus:shadow-[0_0_0_3px_rgba(239,83,80,0.15)] dark:bg-[#2b2c30] max-md:h-[44px] max-md:pl-10 max-md:text-[13px]'

  return (
    <AuthLayout
      illustration={<AdminIllustration />}
      headline={ta('loginHeadline')}
      text={ta('loginText')}
      bullets={[ta('loginBullet1'), ta('loginBullet2'), ta('loginBullet3')]}
      backTo="/"
      backLabel={ta('backToStore')}
      topRight={<LanguagePills compact />}
    >
      <form
        onSubmit={submit}
        noValidate
        className="flex w-full flex-1 flex-col justify-center px-6 py-[clamp(1.5rem,4dvh,3.5rem)] sm:px-10 md:px-10 lg:px-16 xl:px-24"
      >
        <img src={logo} alt="Raut Traders" className="logo-outline mb-4 h-[64px] w-auto self-start object-contain md:hidden" />
        <h1 className="m-0 text-[clamp(1.5rem,3.4dvh,2rem)] font-extrabold leading-tight text-ink">{ta('adminSignIn')}</h1>
        <p className="mb-0 mt-2 text-[clamp(0.875rem,1.9dvh,1rem)] text-muted">{ta('loginSub', { shop: settings.business.name || ta('yourShopFallback') })}</p>

        <label className="mt-[clamp(1.25rem,3.5dvh,2rem)] block">
          <span className="mb-1.5 block text-xs font-semibold text-muted">{ta('username')}</span>
          <span className="relative block">
            <User size={16} aria-hidden className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-muted" />
            <input value={user} onChange={(e) => { setUser(e.target.value); setError('') }} placeholder={ta('usernamePlaceholder')} autoComplete="username" autoFocus className={input} />
          </span>
        </label>
        <label className="mt-4 block">
          <span className="mb-1.5 block text-xs font-semibold text-muted">{ta('password')}</span>
          <span className="relative block">
            <Lock size={16} aria-hidden className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-muted" />
            <input type={show ? 'text' : 'password'} value={pass} onChange={(e) => { setPass(e.target.value); setError('') }} placeholder={ta('passwordPlaceholder')} autoComplete="current-password" className={`${input} pr-11`} />
            <button type="button" onClick={() => setShow((v) => !v)} aria-label={show ? ta('hidePassword') : ta('showPassword')} className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent text-muted hover:text-brand">
              {show ? <EyeOff size={16} aria-hidden /> : <Eye size={16} aria-hidden />}
            </button>
          </span>
        </label>

        {error && <p role="alert" className="mb-0 mt-3 text-[13px] font-semibold text-[#c62f2c]">{error}</p>}

        <button type="submit" disabled={busy} className="mt-[clamp(1.25rem,3.5dvh,2rem)] flex h-[50px] w-full cursor-pointer items-center justify-center gap-2 rounded-full border-0 bg-brand text-sm font-semibold text-white shadow-[0_4px_12px_rgba(239,83,80,0.35)] transition-all hover:bg-brand-hover active:scale-[0.99] disabled:opacity-60 max-md:h-[44px] max-md:text-[13px]">
          {ta('signIn')}
          <span aria-hidden className="h-5 w-px bg-white/50" />
          <LogIn size={16} aria-hidden />
        </button>
      </form>
    </AuthLayout>
  )
}
