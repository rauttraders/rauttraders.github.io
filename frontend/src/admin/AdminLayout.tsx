import { BadgeCheck, ChevronDown, ExternalLink, GalleryHorizontal, Inbox, Languages, MessageSquareText, ShieldAlert, ShoppingCart, Store, UserCog, LayoutDashboard, LogOut, Menu, Moon, Package, Palette, ReceiptText, Settings, Sun, Tags, X, type LucideIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link, NavLink, Navigate, Outlet, useLocation } from 'react-router-dom'
import logo from '../assets/logo.png'
import { useTheme } from '../hooks/useTheme'
import { useAdminI18n, type AdminTranslationKey } from '../i18n/adminTranslations'
import { useStore } from '../store/StoreContext'
import { AdminSkeleton } from '../components/ui/Skeleton'
import { inr } from './analytics'
import { useAuth } from './auth'
import { usePopover } from './ui/usePopover'
import Avatar from './ui/Avatar'
import LanguagePills from './ui/LanguagePills'
import { api } from '../lib/api'

/** Poll for unread contact messages count (paused while the tab is hidden; refreshes when visible). */
function useUnreadCount(authed: boolean | null): number {
  const [count, setCount] = useState(0)
  useEffect(() => {
    if (!authed) return
    const load = () => {
      if (document.visibilityState !== 'visible') return
      void api<{ unread: number }>('/admin/contacts/unread').then((d) => setCount(d.unread)).catch(() => {})
    }
    void api<{ unread: number }>('/admin/contacts/unread').then((d) => setCount(d.unread)).catch(() => {})
    const t = setInterval(load, 60_000)
    document.addEventListener('visibilitychange', load)
    return () => {
      clearInterval(t)
      document.removeEventListener('visibilitychange', load)
    }
  }, [authed])
  return count
}

const BACKUP_KEY = 'rt-last-backup'
const BACKUP_REMIND_DAYS = 14

function isBackupOverdue(): boolean {
  try {
    const raw = localStorage.getItem(BACKUP_KEY)
    if (!raw) return true
    const ts = Date.parse(raw)
    if (Number.isNaN(ts)) return true
    return Date.now() - ts > BACKUP_REMIND_DAYS * 24 * 60 * 60 * 1000
  } catch {
    return false
  }
}

interface Item { to: string; key: AdminTranslationKey; Icon: LucideIcon; end?: boolean }
const GROUPS: { key: AdminTranslationKey; items: Item[] }[] = [
  { key: 'groupOverview', items: [{ to: '/admin', key: 'navDashboard', Icon: LayoutDashboard, end: true }, { to: '/admin/inbox', key: 'navInbox', Icon: Inbox }] },
  { key: 'groupSales', items: [{ to: '/admin/create-order', key: 'navCreateOrder', Icon: ShoppingCart }, { to: '/admin/orders', key: 'navOrders', Icon: ReceiptText }, { to: '/admin/shops', key: 'navShops', Icon: Store }] },
  { key: 'groupCatalog', items: [{ to: '/admin/products', key: 'navProducts', Icon: Package }, { to: '/admin/categories', key: 'navCategories', Icon: Tags }, { to: '/admin/brands', key: 'navBrands', Icon: BadgeCheck }] },
  { key: 'groupWebsite', items: [{ to: '/admin/slider', key: 'navSlider', Icon: GalleryHorizontal }, { to: '/admin/whatsapp', key: 'navWhatsapp', Icon: MessageSquareText }, { to: '/admin/settings', key: 'navSettings', Icon: Settings }] },
  { key: 'groupAccount', items: [{ to: '/admin/account', key: 'navAccount', Icon: UserCog }] },
]
const ALL = GROUPS.flatMap((g) => g.items)

export default function AdminLayout() {
  const { authed, logout, profile, username, prefs, usingDefaults } = useAuth()
  const { settings, saveError, saving, ready, newOrders, offline, retryLoad, retrySave } = useStore()
  const { ta } = useAdminI18n()
  const [backupDismissed, setBackupDismissed] = useState(false)
  const backupOverdue = !backupDismissed && isBackupOverdue()
  const [toast, setToast] = useState<{ id: number; text: string } | null>(null)
  const { theme, setTheme } = useTheme()
  const menu = usePopover<HTMLButtonElement>()
  const [open, setOpen] = useState(false)
  const { pathname } = useLocation()
  const unreadMessages = useUnreadCount(authed)

  useEffect(() => setOpen(false), [pathname])

  // New order: toast + short beep + browser-tab count.
  useEffect(() => {
    if (!newOrders.seq) return
    const n = newOrders.orders.length
    setToast({
      id: newOrders.seq,
      text: n === 1 ? ta('newOrderOne', { id: newOrders.orders[0].id, total: inr(newOrders.orders[0].total) }) : ta('newOrdersMany', { n }),
    })
    try {
      const ctx = new AudioContext()
      const o = ctx.createOscillator()
      const g = ctx.createGain()
      o.frequency.value = 880
      g.gain.setValueAtTime(0.0001, ctx.currentTime)
      g.gain.exponentialRampToValueAtTime(0.15, ctx.currentTime + 0.02)
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.4)
      o.connect(g).connect(ctx.destination)
      o.start()
      o.stop(ctx.currentTime + 0.4)
    } catch {
      /* browsers may block sound until the page has been clicked */
    }
    const t = setTimeout(() => setToast(null), 7000)
    return () => clearTimeout(t)
  }, [newOrders])

  useEffect(() => {
    document.title = 'Admin — Raut Traders'
    return () => {
      document.title = 'Raut Traders'
    }
  }, [])

  // Auto sign-out after the chosen idle time (any mouse / key / touch / scroll activity resets it).
  useEffect(() => {
    if (!authed || !prefs.idleMinutes) return
    let t = window.setTimeout(logout, prefs.idleMinutes * 60000)
    const reset = () => {
      window.clearTimeout(t)
      t = window.setTimeout(logout, prefs.idleMinutes * 60000)
    }
    const events = ['mousemove', 'keydown', 'click', 'scroll', 'touchstart'] as const
    events.forEach((e) => window.addEventListener(e, reset, { passive: true }))
    return () => {
      window.clearTimeout(t)
      events.forEach((e) => window.removeEventListener(e, reset))
    }
  }, [authed, prefs.idleMinutes, logout])

  if (authed === null || (authed && !ready)) return <AdminSkeleton />
  if (!authed) return <Navigate to="/admin/login" replace />

  // Force admin to change their temporary password before accessing anything else
  if (usingDefaults && pathname !== '/admin/account') {
    return <Navigate to="/admin/account" replace />
  }

  const currentItem = ALL.find((n) => (n.end ? pathname === n.to : pathname.startsWith(n.to)))
  const current = currentItem ? ta(currentItem.key) : 'Admin'

  return (
    <div className="min-h-screen bg-[#f4f4f7] dark:bg-[#26272b]">
      {/* Temporary-password warning banner — stays visible on every page until changed */}
      {usingDefaults && (
        <div className="sticky top-0 z-[60] flex items-center gap-3 bg-[#c62f2c] px-6 py-2.5 text-[13px] font-semibold text-white max-lg:px-4 max-md:flex-wrap max-md:gap-2 max-md:px-3 max-md:py-2 max-md:text-[12px]">
          <ShieldAlert size={16} aria-hidden className="shrink-0" />
          <span>{ta('tempPassBanner')}</span>
          <Link to="/admin/account" className="ml-auto shrink-0 rounded-lg bg-white/20 px-3 py-1 text-white no-underline hover:bg-white/30 max-md:ml-0">{ta('changePasswordLink')}</Link>
        </div>
      )}
      {/* Phase-1: offline / load-failed banner — editing is blocked until the server responds. */}
      {offline && (
        <div role="alert" className="sticky top-0 z-[60] flex items-center gap-3 bg-[#8a5a00] px-6 py-2.5 text-[13px] font-semibold text-white max-lg:px-4 max-md:flex-wrap max-md:gap-2 max-md:px-3 max-md:py-2 max-md:text-[12px]">
          <ShieldAlert size={16} aria-hidden className="shrink-0" />
          <span>{ta('offlineBanner')}</span>
          <button type="button" onClick={() => void retryLoad()} className="ml-auto shrink-0 cursor-pointer rounded-lg border-0 bg-white/20 px-3 py-1 text-white hover:bg-white/30 max-md:ml-0">{ta('retryBtn')}</button>
        </div>
      )}
      {!offline && !usingDefaults && backupOverdue && pathname !== '/admin/account' && (
        <div className="flex items-center gap-3 bg-[#fdf0d5] px-6 py-2 text-[12.5px] font-semibold text-[#8a5a00] dark:bg-[#3f3218] dark:text-[#f0c56b] max-lg:px-4 lg:pl-[288px]">
          <span>{ta('backupRemindBanner')}</span>
          <Link to="/admin/account" className="ml-auto shrink-0 rounded-lg bg-[#8a5a00]/15 px-3 py-1 text-[#8a5a00] no-underline hover:bg-[#8a5a00]/25 dark:bg-[#f0c56b]/20 dark:text-[#f0c56b]">{ta('downloadBackupLink')}</Link>
          <button type="button" onClick={() => setBackupDismissed(true)} aria-label="Dismiss backup reminder" className="cursor-pointer border-0 bg-transparent p-1 text-current opacity-70 hover:opacity-100">
            <X size={15} aria-hidden />
          </button>
        </div>
      )}
      {open && <div className="fixed inset-0 z-40 bg-black/50 lg:hidden" onClick={() => setOpen(false)} aria-hidden />}

      <aside className={`fixed inset-y-0 left-0 z-50 flex w-[264px] flex-col border-r border-[#ececf0] bg-white transition-transform dark:border-[#45464c] dark:bg-[#2d2e33] lg:translate-x-0 ${open ? 'translate-x-0' : '-translate-x-full'}`}>
        <div className="flex h-16 shrink-0 items-center gap-3 border-b border-[#ececf0] px-5 dark:border-[#45464c]">
          <img src={logo} alt="" className="logo-outline h-9 w-auto object-contain" />
          <div className="min-w-0 flex-1 leading-tight">
            <p className="m-0 truncate text-[15px] font-extrabold text-ink">{settings.business.name}</p>
            <p className="m-0 text-[11px] font-semibold text-muted">{ta('adminPanel')}</p>
          </div>
          <button type="button" aria-label="Close menu" onClick={() => setOpen(false)} className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent text-ink lg:hidden">
            <X size={18} aria-hidden />
          </button>
        </div>

        <nav aria-label="Admin" className="flex-1 overflow-y-auto px-3 py-4">
          {GROUPS.map((g) => (
            <div key={g.key} className="mb-5">
              <p className="m-0 mb-1.5 px-3 text-[11px] font-bold uppercase tracking-[0.12em] text-muted">{ta(g.key)}</p>
              {g.items.map(({ to, key: itemKey, Icon, end }) => (
                <NavLink key={to} to={to} end={end} className={({ isActive }) => `group mb-0.5 flex items-center gap-3 rounded-xl p-1.5 pr-3 text-[14px] font-semibold no-underline transition-colors ${isActive ? 'bg-brand/10 text-brand dark:bg-brand/20' : 'text-ink hover:bg-black/5 dark:hover:bg-white/5'}`}>
                  {({ isActive }) => (
                    <>
                      <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] transition-colors ${isActive ? 'bg-brand text-white shadow-[0_4px_10px_rgba(239,83,80,0.4)]' : 'bg-black/5 text-muted group-hover:text-brand dark:bg-white/10'}`}>
                        <Icon size={18} aria-hidden />
                      </span>
                      {ta(itemKey)}
                      {/* Unread badge on Inbox */}
                      {to === '/admin/inbox' && unreadMessages > 0 && (
                        <span className="ml-auto flex h-5 min-w-5 items-center justify-center rounded-full bg-brand px-1.5 text-[11px] font-bold text-white">
                          {unreadMessages > 99 ? '99+' : unreadMessages}
                        </span>
                      )}
                    </>
                  )}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>

        <div className="shrink-0 border-t border-[#ececf0] p-3 dark:border-[#45464c]">
          <Link to="/" className="flex h-10 items-center justify-center gap-2 rounded-xl bg-brand/10 text-[13px] font-semibold text-brand no-underline transition-colors hover:bg-brand hover:text-white dark:bg-brand/20">
            {ta('viewStore')} <span aria-hidden className="h-4 w-px shrink-0 bg-current opacity-30" /> <ExternalLink size={15} aria-hidden />
          </Link>
        </div>
      </aside>

      <div className="lg:pl-[264px]">
        <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-[#ececf0] bg-white/90 px-6 backdrop-blur-md dark:border-[#45464c] dark:bg-[#34353a]/90 max-lg:h-14 max-lg:px-4 max-md:gap-2 max-md:px-3">
          <button type="button" aria-label="Open menu" onClick={() => setOpen(true)} className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent text-ink hover:bg-brand/10 max-md:h-9 max-md:w-9 lg:hidden">
            <Menu size={20} aria-hidden />
          </button>
          <h1 className="m-0 min-w-0 flex-1 truncate text-[17px] font-semibold text-ink max-md:text-[15px]">{current}</h1>
          <div className="ml-auto shrink-0">
            <button
              ref={menu.anchor}
              type="button"
              aria-haspopup="menu"
              aria-expanded={menu.open}
              onClick={() => menu.setOpen((o) => !o)}
              className={`flex cursor-pointer items-center gap-2 rounded-full border bg-white py-1 pl-1 pr-2.5 text-left outline-none transition-colors dark:bg-[#2b2c30] max-sm:gap-1.5 max-sm:pr-2 ${menu.open ? 'border-brand' : 'border-[#d8d8df] hover:border-brand/60 dark:border-[#55565d]'}`}
            >
              <Avatar photo={profile.photo} name={profile.name || username} size={28} />
              <span className="min-w-0 leading-tight">
                <span className="block max-w-[110px] truncate text-[12px] font-bold text-ink sm:max-w-[150px] md:max-w-[180px] max-sm:text-[11.5px]">{profile.name || username}</span>
                {username && (
                  <span className="block max-w-[110px] truncate text-[10.5px] text-muted sm:max-w-[150px] md:max-w-[180px] max-sm:text-[10px]">
                    @{username}
                  </span>
                )}
              </span>
              <ChevronDown size={14} aria-hidden className={`shrink-0 text-muted transition-transform ${menu.open ? 'rotate-180' : ''}`} />
            </button>

            {menu.open &&
              createPortal(
                <div
                  ref={menu.pop}
                  role="menu"
                  aria-label="Account"
                  style={{ position: 'fixed', top: menu.pos.top, bottom: menu.pos.bottom, right: Math.max(12, menu.pos.right) }}
                  className="z-[300] w-[260px] max-w-[calc(100vw-24px)] overflow-visible rounded-2xl border border-[#e3e3e8] bg-white shadow-[0_16px_40px_rgba(0,0,0,0.18)] dark:border-[#55565d] dark:bg-[#34353a]"
                >
                  <div className="flex items-center gap-3 border-b border-[#ececf0] px-4 py-3.5 dark:border-[#45464c]">
                    <Avatar photo={profile.photo} name={profile.name || username} size={36} />
                    <div className="min-w-0">
                      <p className="m-0 truncate text-[14px] font-extrabold text-ink">{profile.name || username}</p>
                      {username && <p className="m-0 truncate text-xs font-semibold text-brand">@{username}</p>}
                      {profile.email && <p className="m-0 truncate text-xs text-muted">{profile.email}</p>}
                    </div>
                  </div>
                  <div className="border-b border-[#ececf0] p-2 dark:border-[#45464c]">
                    <Link to="/admin/account" role="menuitem" onClick={() => menu.setOpen(false)} className="flex h-10 w-full items-center gap-2.5 rounded-xl px-3 text-[13px] font-semibold text-ink no-underline transition-colors hover:bg-black/5 dark:hover:bg-white/10">
                      <UserCog size={16} aria-hidden className="text-brand" /> {ta('navAccount')}
                    </Link>
                  </div>
                  <div className="border-b border-[#ececf0] px-4 py-3 dark:border-[#45464c]">
                    <p className="m-0 mb-2 flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.1em] text-muted">
                      <Languages size={13} aria-hidden className="text-brand" /> {ta('language')}
                    </p>
                    <LanguagePills compact fullWidth />
                  </div>
                  <div className="px-4 py-3">
                    <div className="flex items-center gap-2.5">
                      <Palette size={16} aria-hidden className="shrink-0 text-brand" />
                      <span id="theme-label" className="flex-1 text-[13px] font-semibold text-ink">{theme === 'dark' ? ta('darkMode') : ta('lightMode')}</span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={theme === 'dark'}
                        aria-labelledby="theme-label"
                        onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
                        className={`relative h-6 w-11 shrink-0 cursor-pointer rounded-full border-0 p-0 transition-colors ${theme === 'dark' ? 'bg-brand' : 'bg-[#c9c9ce] dark:bg-[#55565d]'}`}
                      >
                        <span className={`absolute left-0.5 top-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-white text-[#6b6c74] shadow transition-transform ${theme === 'dark' ? 'translate-x-5 text-brand' : ''}`}>
                          {theme === 'dark' ? <Moon size={11} aria-hidden /> : <Sun size={11} aria-hidden />}
                        </span>
                      </button>
                    </div>
                  </div>
                  <div className="border-t border-[#ececf0] p-2 dark:border-[#45464c]">
                    <button type="button" role="menuitem" onClick={logout} className="flex h-10 w-full cursor-pointer items-center gap-2.5 rounded-xl border-0 bg-transparent px-3 text-left text-[13px] font-semibold text-[#c62f2c] transition-colors hover:bg-[#fdeaea] dark:text-[#ff8a87] dark:hover:bg-[#4a2f2f]">
                      <LogOut size={16} aria-hidden /> {ta('signOut')}
                    </button>
                  </div>
                </div>,
                document.body,
              )}
          </div>
        </header>
        <main className="p-6 max-lg:p-4 max-md:p-3">
          {saveError && (
            <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#fdeaea] px-4 py-3 text-[13px] font-semibold text-[#c62f2c]">
              <span>{ta('saveErrorPrefix')} ({saveError}).</span>
              <button type="button" disabled={saving} onClick={() => void retrySave()} className="cursor-pointer rounded-lg border-0 bg-[#c62f2c] px-3 py-1.5 text-[12px] font-semibold text-white hover:opacity-90 disabled:opacity-60">
                {saving ? ta('retrying') : ta('retrySave')}
              </button>
            </div>
          )}
          {offline ? (
            <div className="rounded-2xl border border-[#ececf0] bg-white p-8 text-center dark:border-[#45464c] dark:bg-[#34353a]">
              <p className="m-0 text-[15px] font-bold text-ink">{ta('editorOfflineTitle')}</p>
              <p className="mb-4 mt-1 text-[13px] text-muted">{ta('editorOfflineSub')}</p>
              <button type="button" onClick={() => void retryLoad()} className="cursor-pointer rounded-full border-0 bg-brand px-5 py-2 text-[13px] font-semibold text-white hover:bg-brand-hover">{ta('retryConnection')}</button>
            </div>
          ) : (
            <Outlet />
          )}
        </main>
      </div>

      {saving && <span className="fixed bottom-4 left-1/2 z-[60] -translate-x-1/2 rounded-full border border-[#e3e3e8] bg-white px-4 py-2 text-[12px] font-semibold text-ink shadow-[0_6px_18px_rgba(0,0,0,0.12)] dark:border-[#45464c] dark:bg-[#34353a] lg:ml-[132px]">{ta('saving')}</span>}
      {toast && (
        <div role="status" className="fixed bottom-5 right-5 z-[120] flex max-w-[380px] items-stretch rounded-2xl border border-[#f6c9c7] bg-[#fff1f0] text-ink shadow-[0_12px_32px_rgba(239,83,80,0.28)] dark:border-[#45464c] dark:bg-[#34353a] dark:shadow-[0_12px_32px_rgba(0,0,0,0.5)] max-lg:left-1/2 max-lg:right-auto max-lg:w-[calc(100vw-24px)] max-lg:-translate-x-1/2">
          <Link to="/admin/orders" onClick={() => setToast(null)} className="flex min-w-0 flex-1 items-center gap-3 py-3 pl-4 pr-2 text-ink no-underline">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand text-white shadow-[0_4px_10px_rgba(239,83,80,0.4)]"><ReceiptText size={17} aria-hidden /></span>
            <span className="min-w-0 text-[13px] font-semibold leading-snug">{toast.text}<span className="block text-[11px] font-normal text-muted">{ta('clickToOpenOrders')}</span></span>
          </Link>
          <button type="button" aria-label="Dismiss notification" title="Dismiss" onClick={() => setToast(null)} className="m-1.5 flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center self-start rounded-full border-0 bg-transparent text-muted transition-colors hover:bg-black/10 hover:text-ink dark:hover:bg-white/10">
            <X size={16} aria-hidden />
          </button>
        </div>
      )}
    </div>
  )
}
