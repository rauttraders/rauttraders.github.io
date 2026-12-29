import { ArrowLeft, Check } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import logo from '../../assets/logo.png'

interface AuthLayoutProps {
  illustration: ReactNode
  headline: string
  text: string
  bullets: string[]
  backTo: string
  backLabel: string
  topRight?: ReactNode
  children: ReactNode
}

/** Full-viewport split sign-in / sign-up screen: auto-fitting brand panel on the left, full-bleed borderless form on the right. */
export default function AuthLayout({
  illustration,
  headline,
  text,
  bullets,
  backTo,
  backLabel,
  topRight,
  children,
}: AuthLayoutProps) {
  return (
    <div className="flex min-h-dvh w-full flex-col md:grid md:h-dvh md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:grid-cols-[minmax(0,1.08fr)_minmax(0,1fr)]">
      <aside className="relative order-2 flex min-h-0 flex-col overflow-hidden bg-gradient-to-br from-[#ef5350] via-[#f4655b] to-[#ff8a65] p-[clamp(1.25rem,3.5dvh,3.25rem)] text-white md:order-1 md:h-full md:overflow-y-auto">
        <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
          <span className="absolute -left-24 -top-24 h-72 w-72 rounded-full bg-white/10" />
          <span className="absolute -bottom-32 -right-20 h-96 w-96 rounded-full bg-white/10" />
          <span className="absolute bottom-24 left-10 h-24 w-24 rounded-full bg-white/10" />
        </div>
        <div className="relative shrink-0">
          <img
            src={logo}
            alt="Raut Traders"
            className="sticker-outline block h-[clamp(3.5rem,9.5dvh,5.5rem)] w-auto object-contain"
          />
        </div>
        <div className="relative flex min-h-0 w-full flex-1 items-center justify-center py-[clamp(0.75rem,2.5dvh,1.75rem)]">
          {illustration}
        </div>
        <div className="relative max-w-[500px] shrink-0">
          <h2 className="m-0 text-[clamp(1.25rem,3.2dvh,2rem)] font-semibold leading-tight">{headline}</h2>
          <p className="mb-0 mt-[clamp(0.375rem,1.2dvh,0.625rem)] text-[clamp(0.8125rem,1.9dvh,0.9375rem)] leading-relaxed text-white/85">
            {text}
          </p>
          <ul className="m-0 mt-[clamp(0.625rem,2dvh,1.25rem)] flex list-none flex-col gap-[clamp(0.375rem,1.1dvh,0.625rem)] p-0">
            {bullets.map((b) => (
              <li
                key={b}
                className="flex items-center gap-2.5 text-[clamp(0.75rem,1.7dvh,0.875rem)] font-semibold leading-snug"
              >
                <span className="flex h-[clamp(1.25rem,2.6dvh,1.5rem)] w-[clamp(1.25rem,2.6dvh,1.5rem)] shrink-0 items-center justify-center rounded-full bg-white/25">
                  <Check size={13} strokeWidth={3} aria-hidden />
                </span>
                {b}
              </li>
            ))}
          </ul>
        </div>
      </aside>

      <main className="relative order-1 flex min-h-dvh w-full flex-col bg-[radial-gradient(ellipse_at_top_right,#ffeaea_0%,#ffffff_55%)] dark:bg-[radial-gradient(ellipse_at_top_right,#3a2323_0%,#2b2c30_55%)] md:order-2 md:h-full md:min-h-0 md:overflow-y-auto">
        <div aria-hidden className="bg-dots pointer-events-none absolute inset-0 opacity-60" />
        <div className="relative z-20 flex w-full shrink-0 items-center justify-between gap-3 px-5 pt-5 sm:px-8 sm:pt-6 lg:px-10">
          <Link
            to={backTo}
            className="flex shrink-0 items-center gap-2 rounded-full bg-white/85 px-4 py-2 text-[13px] font-semibold text-ink no-underline shadow-sm backdrop-blur transition-colors hover:text-brand dark:bg-[#34353a]/85 max-md:px-3 max-md:py-1.5 max-md:text-xs"
          >
            {backLabel} <span aria-hidden className="h-3.5 w-px shrink-0 bg-current opacity-30" /> <ArrowLeft size={15} aria-hidden />
          </Link>
          {topRight}
        </div>
        <div className="relative z-10 flex w-full flex-1 flex-col">{children}</div>
      </main>
    </div>
  )
}
