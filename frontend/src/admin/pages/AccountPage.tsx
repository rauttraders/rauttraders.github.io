import { Camera, Check, ChevronDown, Crop, Database, Download, Eraser, Eye, EyeOff, Images, KeyRound, Languages, LogOut, Palette, Save, SlidersHorizontal, Trash2, Upload, UserRound } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useConfirm } from '../../components/ui/ConfirmDialog'
import { useToast } from '../../components/ui/Toast'
import { useTheme } from '../../hooks/useTheme'
import { useAdminI18n } from '../../i18n/adminTranslations'
import { useStore } from '../../store/StoreContext'
import { useAuth } from '../auth'
import { CROP_PRESETS } from '../imageTools'
import ImageCropDialog from '../ui/ImageCropDialog'
import Avatar from '../ui/Avatar'
import { btnDanger, btnPrimary, btnSoft, Card, PanelHeader } from '../ui/Card'
import { TextInput } from '../ui/Inputs'
import LanguagePills from '../ui/LanguagePills'
import Select from '../ui/Select'
import { usePopover } from '../ui/usePopover'
import { validateBackupFile, validateEmail, validatePassword, validateUsername } from '../../lib/validation'

/** 0–4 score from length and character variety. */
function strength(p: string): { score: number; label: string } {
  let n = 0
  if (p.length >= 8) n++
  if (p.length >= 12) n++
  if (/[a-z]/.test(p) && /[A-Z]/.test(p)) n++
  if (/\d/.test(p) && /[^A-Za-z0-9]/.test(p)) n++
  return { score: p ? Math.max(1, n) : 0, label: ['', 'Weak', 'Fair', 'Good', 'Strong'][p ? Math.max(1, n) : 0] }
}
const STRENGTH_COLOR = ['', '#e53935', '#eda100', '#1baf7a', '#008300']

function useFlash() {
  const [msg, setMsg] = useState('')
  useEffect(() => {
    if (!msg) return
    const t = setTimeout(() => setMsg(''), 3000)
    return () => clearTimeout(t)
  }, [msg])
  return [msg, setMsg] as const
}

const Ok = ({ children }: { children: string }) => (
  <span role="status" className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#1c6b3c] dark:text-[#7fd6a1]"><Check size={15} aria-hidden /> {children}</span>
)

function ProfileCard() {
  const { profile, updateProfile } = useAuth()
  const { ta } = useAdminI18n()
  const [name, setName] = useState(profile.name)
  const [email, setEmail] = useState(profile.email)
  const [err, setErr] = useState('')
  const [ok, setOk] = useFlash()
  const dirty = name !== profile.name || email !== profile.email
  useEffect(() => {
    setName(profile.name)
    setEmail(profile.email)
  }, [profile.name, profile.email])

  const [cropSrc, setCropSrc] = useState<File | string | null>(null)
  const [cropAutoBg, setCropAutoBg] = useState(false)
  const onPhoto = (f?: File) => {
    if (f) {
      setCropAutoBg(false)
      setCropSrc(f)
    }
  }
  const toast = useToast()
  const applyPhoto = async (url: string) => {
    setCropSrc(null)
    setCropAutoBg(false)
    const e = await updateProfile({ photo: url })
    if (e) { setErr(e); toast.error(e); return }
    setErr('')
    setOk('Photo updated')
    toast.success('Photo updated')
  }
  const save = async () => {
    if (!name.trim()) { const m = 'Enter your name.'; setErr(m); toast.error(m); return }
    const emailProblem = validateEmail(email.trim())
    if (emailProblem) { setErr(emailProblem); toast.error(emailProblem); return }
    const e = await updateProfile({ name: name.trim(), email: email.trim() })
    if (e) { setErr(e); toast.error(e); return }
    setErr('')
    setOk('Profile saved')
    toast.success('Profile saved')
  }

  return (
    <Card>
      <PanelHeader icon={UserRound} title={ta('profileTitle')} subtitle={ta('profileSub')} />
      <div className="flex flex-wrap items-center gap-5">
        <div className="relative">
          <Avatar photo={profile.photo} name={profile.name} size={96} className="ring-4 ring-brand/15" />
          <label title="Change photo" className="absolute -bottom-1 -right-1 flex h-9 w-9 cursor-pointer items-center justify-center rounded-full bg-brand text-white shadow-[0_4px_10px_rgba(239,83,80,0.45)] transition-transform hover:scale-105">
            <Camera size={16} aria-hidden />
            <span className="sr-only">Upload profile photo</span>
            <input type="file" accept="image/*" className="sr-only" onChange={(e) => { onPhoto(e.target.files?.[0]); e.target.value = '' }} />
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className={`${btnSoft} !h-9`}>
            {ta('uploadPhotoBtn')} <span aria-hidden className="h-4 w-px shrink-0 bg-current opacity-30" /> <Upload size={15} aria-hidden />
            <input type="file" accept="image/*" className="sr-only" onChange={(e) => { onPhoto(e.target.files?.[0]); e.target.value = '' }} />
          </label>
          {profile.photo && <button type="button" className={`${btnSoft} !h-9`} onClick={() => { setCropAutoBg(false); setCropSrc(profile.photo!) }}>{ta('adjustBtn')} <span aria-hidden className="h-4 w-px shrink-0 bg-current opacity-30" /> <Crop size={15} aria-hidden /></button>}
          {profile.photo && <button type="button" className={`${btnSoft} !h-9`} onClick={() => { setCropAutoBg(true); setCropSrc(profile.photo!) }}>{ta('removeBgBtn')} <span aria-hidden className="h-4 w-px shrink-0 bg-current opacity-30" /> <Eraser size={15} aria-hidden /></button>}
          {profile.photo && <button type="button" className={`${btnDanger} !h-9 !px-4`} onClick={() => { void updateProfile({ photo: '' }).then(() => setOk('Photo removed')) }}>{ta('removeBtn')} <span aria-hidden className="h-4 w-px shrink-0 bg-current opacity-30" /> <Trash2 size={14} aria-hidden /></button>}
        </div>
      </div>

      {cropSrc && <ImageCropDialog src={cropSrc} preset={CROP_PRESETS.avatar} autoRemoveBg={cropAutoBg} onCancel={() => { setCropSrc(null); setCropAutoBg(false) }} onApply={(u) => void applyPhoto(u)} />}

      <div className="mt-6 grid grid-cols-2 gap-4 max-sm:grid-cols-1">
        <TextInput label={ta('displayNameLabel')} value={name} onChange={(e) => { setName(e.target.value); setErr('') }} autoComplete="name" />
        <TextInput label={ta('emailLabel')} type="email" value={email} onChange={(e) => { setEmail(e.target.value); setErr('') }} autoComplete="email" />
      </div>
      <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-[#ececf0] pt-4 dark:border-[#45464c]">
        <button type="button" className={btnPrimary} disabled={!dirty} onClick={() => void save()}>{ta('saveProfileBtn')} <span aria-hidden className="h-4 w-px shrink-0 bg-white/40" /> <Save size={15} aria-hidden /></button>
        {err ? <span role="alert" className="text-[13px] font-semibold text-[#c62f2c]">{err}</span> : ok ? <Ok>{ok}</Ok> : null}
      </div>
    </Card>
  )
}

function SecurityCard() {
  const { username, usingDefaults, changeCredentials } = useAuth()
  const { ta } = useAdminI18n()
  const [user, setUser] = useState(username)
  const [cur, setCur] = useState('')
  const [next, setNext] = useState('')
  const [again, setAgain] = useState('')
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [ok, setOk] = useFlash()
  const st = useMemo(() => strength(next), [next])

  const pass = (label: string, v: string, set: (s: string) => void, auto: string) => (
    <TextInput label={label} type={show ? 'text' : 'password'} value={v} onChange={(e) => { set(e.target.value); setErr('') }} autoComplete={auto} />
  )

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!cur) return setErr('Enter your current password to confirm it\'s you.')
    const userProblem = validateUsername(user.trim())
    if (userProblem) return setErr(userProblem)
    if (next) {
      const passProblem = validatePassword(next, user.trim())
      if (passProblem) return setErr(passProblem)
      if (next === cur) return setErr('The new password must be different from the current one.')
      if (next !== again) return setErr('The new passwords do not match.')
    }
    if (!next && user.trim() === username) return setErr('Nothing to change. Enter a new username or password.')
    setBusy(true)
    const e2 = await changeCredentials({ currentPassword: cur, newUsername: user.trim(), newPassword: next || undefined })
    setBusy(false)
    if (e2) return setErr(e2)
    setCur('')
    setNext('')
    setAgain('')
    setErr('')
    setOk('Sign-in details updated')
  }

  return (
    <Card>
      <PanelHeader icon={KeyRound} title={ta('securityTitle')} subtitle={ta('securitySub')} />
      {usingDefaults && <p className="mb-4 mt-0 rounded-xl bg-[#fff4f4] px-4 py-3 text-[13px] font-semibold text-[#8a2c2a] dark:bg-[#3a2e2e] dark:text-[#ffb3b0]">{ta('tempPassHint')}</p>}
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <TextInput label={ta('username')} value={user} onChange={(e) => { setUser(e.target.value); setErr('') }} autoComplete="username" wrapClass="max-w-[360px]" />
        <div className="grid grid-cols-3 gap-4 max-lg:grid-cols-1">
          {pass(ta('currentPassword'), cur, setCur, 'current-password')}
          <div>
            {pass(ta('newPassword'), next, setNext, 'new-password')}
            {next && (
              <div className="mt-2" aria-live="polite">
                <div className="flex gap-1.5">{[1, 2, 3, 4].map((i) => <span key={i} className="h-1.5 flex-1 rounded-full bg-[var(--color-line)]" style={st.score >= i ? { background: STRENGTH_COLOR[st.score] } : undefined} />)}</div>
                <p className="m-0 mt-1 text-xs font-semibold text-muted">Strength: <span style={{ color: STRENGTH_COLOR[st.score] }}>{st.label}</span></p>
              </div>
            )}
          </div>
          {pass(ta('confirmNewPassword'), again, setAgain, 'new-password')}
        </div>
        <button type="button" onClick={() => setShow((v) => !v)} className="inline-flex w-fit cursor-pointer items-center gap-1.5 border-0 bg-transparent p-0 text-[13px] font-semibold text-muted hover:text-brand">
          {show ? <EyeOff size={15} aria-hidden /> : <Eye size={15} aria-hidden />} {show ? ta('hidePasswords') : ta('showPasswords')}
        </button>
        <p className="m-0 text-xs text-muted">{ta('passwordHelp')}</p>
        <div className="flex flex-wrap items-center gap-3 border-t border-[#ececf0] pt-4 dark:border-[#45464c]">
          <button type="submit" className={btnPrimary} disabled={busy}>{ta('updateSignInBtn')} <span aria-hidden className="h-4 w-px shrink-0 bg-white/40" /> <KeyRound size={15} aria-hidden /></button>
          {err ? <span role="alert" className="text-[13px] font-semibold text-[#c62f2c]">{err}</span> : ok ? <Ok>{ok}</Ok> : null}
        </div>
      </form>
    </Card>
  )
}

function PreferencesCard() {
  const { prefs, updatePrefs } = useAuth()
  const { theme, setTheme } = useTheme()
  const { ta } = useAdminI18n()
  const idleOptions = [
    { value: '0', label: ta('idleNever') },
    { value: '15', label: ta('idle15m') },
    { value: '30', label: ta('idle30m') },
    { value: '60', label: ta('idle1h') },
    { value: '240', label: ta('idle4h') },
  ]
  const rangeOptions = [
    { value: '7', label: ta('range7') },
    { value: '30', label: ta('range30') },
    { value: '90', label: ta('range90') },
  ]
  return (
    <Card>
      <PanelHeader icon={SlidersHorizontal} title={ta('preferencesTitle')} subtitle={ta('preferencesSub')} />
      <div className="grid grid-cols-2 gap-5 max-sm:grid-cols-1">
        <div className="flex flex-col gap-1.5">
          <span className="flex items-center gap-1.5 text-xs font-semibold text-muted"><Languages size={13} aria-hidden className="text-brand" /> {ta('language')}</span>
          <LanguagePills fullWidth />
          <span className="text-[11.5px] text-muted">{ta('languagePrefHint')}</span>
        </div>
        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold text-muted">{ta('themeLabel')}</span>
          <div className="flex h-[44px] items-center gap-3 rounded-xl border border-line px-3.5">
            <Palette size={16} aria-hidden className="text-brand" />
            <span id="pref-theme" className="flex-1 text-sm text-ink">{theme === 'dark' ? ta('darkMode') : ta('lightMode')}</span>
            <button type="button" role="switch" aria-checked={theme === 'dark'} aria-labelledby="pref-theme" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')} className={`relative h-6 w-11 shrink-0 cursor-pointer rounded-full border-0 p-0 transition-colors ${theme === 'dark' ? 'bg-brand' : 'bg-[#c9c9ce] dark:bg-[#55565d]'}`}>
              <span className={`absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${theme === 'dark' ? 'translate-x-5' : ''}`} />
            </button>
          </div>
        </div>
        <Select label={ta('dashboardOpensOn')} value={String(prefs.defaultRangeDays)} onChange={(v) => updatePrefs({ defaultRangeDays: Number(v) })} options={rangeOptions} hint={ta('dashboardOpensHint')} />
        <Select label={ta('autoSignOut')} value={String(prefs.idleMinutes)} onChange={(v) => updatePrefs({ idleMinutes: Number(v) })} options={idleOptions} hint={ta('autoSignOutHint')} />
      </div>
    </Card>
  )
}

function readLastBackup(): string | null {
  try {
    const raw = localStorage.getItem('rt-last-backup')
    if (!raw || Number.isNaN(Date.parse(raw))) return null
    return raw
  } catch {
    return null
  }
}

function DataCard() {
  const confirm = useConfirm()
  const { exportJson, exportImagesZip, importJson } = useStore()
  const toast = useToast()
  const { logout } = useAuth()
  const { ta } = useAdminI18n()
  const menu = usePopover<HTMLButtonElement>()
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [lastBackup, setLastBackup] = useState<string | null>(readLastBackup)
  const [busy, setBusy] = useState<'db' | 'images' | null>(null)
  const [progress, setProgress] = useState('')
  const [imagesZip, setImagesZip] = useState<{ url: string; filename: string; count: number; totalBytes: number } | null>(null)

  useEffect(() => {
    return () => {
      if (imagesZip?.url) URL.revokeObjectURL(imagesZip.url)
    }
  }, [imagesZip])

  const backupAgeDays = lastBackup ? Math.floor((Date.now() - Date.parse(lastBackup)) / 86_400_000) : null
  const backupStale = backupAgeDays === null || backupAgeDays >= 14

  const triggerDownload = (url: string, filename: string) => {
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    a.click()
  }

  const downloadDatabase = async () => {
    if (busy) return
    menu.setOpen(false)
    setBusy('db')
    setMsg(null)
    setProgress('Preparing database backup…')
    const dateTag = new Date().toISOString().slice(0, 10)
    try {
      const jsonText = await exportJson()
      const jsonUrl = URL.createObjectURL(new Blob([jsonText], { type: 'application/json' }))
      triggerDownload(jsonUrl, `raut-traders-backup-${dateTag}.json`)
      setTimeout(() => URL.revokeObjectURL(jsonUrl), 5000)
      const nowIso = new Date().toISOString()
      try { localStorage.setItem('rt-last-backup', nowIso) } catch { /* ignore */ }
      setLastBackup(nowIso)
      setMsg({ ok: true, text: 'Database backup (.json) downloaded.' })
      toast.success('Database backup downloaded')
    } catch (e) {
      const text = (e as Error).message
      setMsg({ ok: false, text })
      toast.error(text)
    } finally {
      setBusy(null)
      setProgress('')
    }
  }

  const downloadImages = async () => {
    if (busy) return
    menu.setOpen(false)
    setBusy('images')
    setMsg(null)
    setProgress('Downloading images…')
    if (imagesZip?.url) {
      URL.revokeObjectURL(imagesZip.url)
      setImagesZip(null)
    }
    const dateTag = new Date().toISOString().slice(0, 10)
    try {
      const { blob, count, totalBytes } = await exportImagesZip((done, total) => {
        setProgress(total > 0 ? `Downloading images… ${done} / ${total}` : 'No uploaded images to pack')
      })
      if (count > 0) {
        const zipName = `raut-traders-images-${dateTag}.zip`
        const zipUrl = URL.createObjectURL(blob)
        setImagesZip({ url: zipUrl, filename: zipName, count, totalBytes })
        triggerDownload(zipUrl, zipName)
        const mb = (totalBytes / (1024 * 1024)).toFixed(1)
        const summary = `Image backup downloaded (${count} images, ${mb} MB ZIP).`
        setMsg({ ok: true, text: summary })
        toast.success(summary)
      } else {
        setMsg({ ok: true, text: 'No uploaded images found to back up.' })
        toast.info('No uploaded images found')
      }
    } catch (e) {
      const text = (e as Error).message
      setMsg({ ok: false, text })
      toast.error(text)
    } finally {
      setBusy(null)
      setProgress('')
    }
  }

  const restore = async (f?: File) => {
    if (!f) return
    const fileProblem = validateBackupFile(f)
    if (fileProblem) { setMsg({ ok: false, text: fileProblem }); toast.error(fileProblem); return }
    const go = await confirm({ tone: 'warning', title: ta('restoreBackupTitle'), message: ta('restoreBackupMsg'), details: [{ label: 'File', value: f.name }, { label: 'Size', value: `${Math.max(1, Math.round(f.size / 1024))} KB` }], confirmLabel: ta('restoreBackupConfirm') })
    if (!go) return
    const err = await importJson(await f.text())
    setMsg(err ? { ok: false, text: err } : { ok: true, text: 'Backup restored.' })
    if (err) toast.error(err)
    else toast.success('Backup restored')
  }

  return (
    <Card>
      <PanelHeader icon={Download} title={ta('backupTitle')} subtitle={ta('backupSub')} />
      <p className="mb-3 mt-0 text-[13px] text-muted">{ta('backupDesc')} Choose Database backup (.json) or Image backups (.zip).</p>
      <p className={`mb-4 mt-0 text-[12.5px] font-semibold ${backupStale ? 'text-[#8a5a00] dark:text-[#f0c56b]' : 'text-[#1c6b3c] dark:text-[#7fd6a1]'}`}>
        {ta('lastBackupLabel')}{' '}
        {lastBackup
          ? `${new Date(lastBackup).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })}${backupAgeDays && backupAgeDays >= 14 ? ` ${ta('backupOverdueDays', { n: backupAgeDays })}` : ''}`
          : ta('backupNever')}
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <button
          ref={menu.anchor}
          type="button"
          disabled={busy !== null}
          aria-haspopup="menu"
          aria-expanded={menu.open}
          className={btnPrimary}
          onClick={() => menu.setOpen((o) => !o)}
        >
          {busy ? (progress || 'Preparing…') : ta('downloadBackupBtn')}
          <span aria-hidden className="h-4 w-px shrink-0 bg-white/40" />
          <ChevronDown size={15} aria-hidden className={`transition-transform ${menu.open ? 'rotate-180' : ''}`} />
        </button>
        {menu.open &&
          createPortal(
            <div
              ref={menu.pop}
              role="menu"
              aria-label={ta('downloadBackupBtn')}
              style={{
                position: 'fixed',
                top: menu.pos.top,
                bottom: menu.pos.bottom,
                left: Math.min(menu.pos.left, Math.max(12, window.innerWidth - 280)),
                width: 268,
              }}
              className="z-[300] overflow-hidden rounded-2xl border border-[#e3e3e8] bg-white p-1.5 shadow-[0_12px_32px_rgba(0,0,0,0.16)] dark:border-[#55565d] dark:bg-[#34353a]"
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => void downloadDatabase()}
                className="flex w-full cursor-pointer items-start gap-3 rounded-xl border-0 bg-transparent px-3 py-2.5 text-left transition-colors hover:bg-brand/10"
              >
                <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand/10 text-brand dark:bg-brand/20">
                  <Database size={16} aria-hidden />
                </span>
                <span className="min-w-0">
                  <span className="block text-[13px] font-bold text-ink">Database backup</span>
                  <span className="block text-[11.5px] text-muted">Orders, products, shops & settings (.json)</span>
                </span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => void downloadImages()}
                className="mt-0.5 flex w-full cursor-pointer items-start gap-3 rounded-xl border-0 bg-transparent px-3 py-2.5 text-left transition-colors hover:bg-brand/10"
              >
                <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#e3effd] text-[#17519c] dark:bg-[#1c3350] dark:text-[#8fbcf5]">
                  <Images size={16} aria-hidden />
                </span>
                <span className="min-w-0">
                  <span className="block text-[13px] font-bold text-ink">Image backups</span>
                  <span className="block text-[11.5px] text-muted">All uploaded photos & manifest (.zip)</span>
                </span>
              </button>
            </div>,
            document.body,
          )}
        <label className={btnSoft}>
          {ta('restoreFromFileBtn')} <span aria-hidden className="h-4 w-px shrink-0 bg-current opacity-30" /> <Upload size={15} aria-hidden />
          <input type="file" accept="application/json,.json" className="sr-only" onChange={(e) => { void restore(e.target.files?.[0]); e.target.value = '' }} />
        </label>
        <button type="button" className={`${btnDanger} ml-auto max-sm:ml-0`} onClick={logout}>{ta('signOut')} <span aria-hidden className="h-4 w-px shrink-0 bg-current opacity-30" /> <LogOut size={15} aria-hidden /></button>
      </div>
      {imagesZip && (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-[12.5px] text-muted">
          <span>If the images ZIP did not start automatically:</span>
          <a
            href={imagesZip.url}
            download={imagesZip.filename}
            className="font-semibold text-brand underline underline-offset-2 hover:opacity-80"
          >
            Save {imagesZip.filename} ({imagesZip.count} images, {(imagesZip.totalBytes / (1024 * 1024)).toFixed(1)} MB)
          </a>
        </div>
      )}
      {msg && (msg.ok ? <p className="mb-0 mt-3"><Ok>{msg.text}</Ok></p> : <p role="alert" className="mb-0 mt-3 text-[13px] font-semibold text-[#c62f2c]">{msg.text}</p>)}
    </Card>
  )
}

export default function AccountPage() {
  const { usingDefaults } = useAuth()
  const securityRef = useRef<HTMLDivElement>(null)

  // When the admin is forced here due to a temporary password, scroll to the security card immediately
  useEffect(() => {
    if (usingDefaults && securityRef.current) {
      securityRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
  }, [usingDefaults])

  return (
    <div className="mx-auto flex max-w-[900px] flex-col gap-5">
      {/* When using a temp password show security card first so it's the first thing they see */}
      {usingDefaults ? (
        <>
          <div ref={securityRef}><SecurityCard /></div>
          <ProfileCard />
        </>
      ) : (
        <>
          <ProfileCard />
          <div ref={securityRef}><SecurityCard /></div>
        </>
      )}
      <PreferencesCard />
      <DataCard />
    </div>
  )
}
