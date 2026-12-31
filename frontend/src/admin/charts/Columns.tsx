import { useState } from 'react'
import { useAdminI18n } from '../../i18n/adminTranslations'
import { inrCompact } from '../analytics'

export interface ColumnDatum {
  label: string
  value: number
  display: string
  sub?: string
}

const niceMax = (v: number) => {
  if (v <= 0) return 1000
  const p = 10 ** Math.floor(Math.log10(v))
  const f = v / p
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p
}

/**
 * Responsive horizontal ranked bar graph.
 * Avoids X-axis label collisions on long product names across narrow mobile and wide desktop viewports.
 */
export default function Columns({ data, title }: { data: ColumnDatum[]; title: string }) {
  const { ta } = useAdminI18n()
  const [hover, setHover] = useState<number | null>(null)
  const [selected, setSelected] = useState<number | null>(null)
  if (!data.length) return <p className="m-0 py-10 text-center text-[13px] text-muted">{ta('noSalesInPeriod')}</p>

  const active = hover ?? selected
  const toggleSelect = (i: number) => {
    if (selected === i) {
      setSelected(null)
      setHover(null)
    } else {
      setSelected(i)
    }
  }
  const onEnter = (i: number) => (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse') setHover(i)
  }
  const onLeave = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse') setHover(null)
  }

  const max = niceMax(Math.max(...data.map((d) => d.value), 0))
  const ticks = [0, 0.5, 1].map((f) => f * max)

  return (
    <div className="viz-root w-full min-w-0 select-none [-webkit-touch-callout:none]" role="region" aria-label={title}>
      <ul className="m-0 flex list-none flex-col gap-3.5 p-0">
        {data.map((d, i) => {
          const pct = max > 0 ? Math.min(100, Math.max(d.value > 0 ? 3 : 0, (d.value / max) * 100)) : 0
          const isSelected = selected === i
          const on = active === i || (active === null && i === 0)
          return (
            <li
              key={`${d.label}-${i}`}
              aria-pressed={isSelected}
              role="button"
              tabIndex={0}
              onPointerEnter={onEnter(i)}
              onPointerLeave={onLeave}
              onClick={() => toggleSelect(i)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  toggleSelect(i)
                }
              }}
              className={`min-w-0 cursor-pointer touch-manipulation rounded-lg px-1.5 py-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--viz-brand)] ${
                isSelected ? 'bg-[#f4f1f1] dark:bg-[#2b2c30]' : 'hover:bg-[#faf7f7] dark:hover:bg-[#2b2c30]'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 flex-1 items-start gap-2">
                  <span
                    className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold tabular-nums ${
                      on ? 'bg-brand text-white' : 'bg-[#f3f3f6] text-muted dark:bg-[#2b2c30]'
                    }`}
                  >
                    {i + 1}
                  </span>
                  <span className="min-w-0 flex-1 break-words text-[13px] font-semibold leading-snug text-ink">
                    {d.label}
                  </span>
                </div>
                <span className="shrink-0 whitespace-nowrap text-[13.5px] font-extrabold tabular-nums text-ink">
                  {d.display}
                </span>
              </div>

              <div className="mt-1.5 pl-7">
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#f3f3f6] dark:bg-[#2b2c30]" aria-hidden>
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{ width: `${pct}%`, background: 'var(--viz-brand)', opacity: on ? 1 : 0.45 }}
                  />
                </div>
                {d.sub && <p className="m-0 mt-1 truncate text-[11.5px] text-muted">{d.sub}</p>}
              </div>
            </li>
          )
        })}
      </ul>

      <div
        className="mt-3 flex items-center justify-between border-t border-[var(--viz-grid)] pl-7 pt-2 text-[11px] font-medium tabular-nums text-[var(--viz-axis)]"
        aria-hidden
      >
        {ticks.map((t) => (
          <span key={t}>{inrCompact(t)}</span>
        ))}
      </div>

      <table className="sr-only">
        <caption>{title}</caption>
        <tbody>
          {data.map((d, i) => (
            <tr key={`${d.label}-${i}`}>
              <td>{d.label}</td>
              <td>{d.display}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
