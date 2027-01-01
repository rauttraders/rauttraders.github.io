import { ArrowLeft, CheckCircle2, ExternalLink, MailCheck, Send, ShieldAlert } from 'lucide-react'
import { useState } from 'react'
import { api, ApiError } from '../../lib/api'
import { btnPrimary, btnSoft, Card, PanelHeader } from '../ui/Card'

const FALLBACK_WORKFLOW_URL = 'https://github.com/rauttraders/rauttraders.github.io/actions/workflows/daily-backup.yml'

interface TriggerResponse {
  ok?: boolean
  workflowUrl?: string
  error?: string
}

export default function LabTestPage() {
  const [active, setActive] = useState<'email' | null>(null)
  const [sending, setSending] = useState(false)
  const [result, setResult] = useState<{ ok: boolean; text: string; url?: string; setup?: boolean } | null>(null)

  const sendTestBackupEmail = async () => {
    if (sending) return
    setSending(true)
    setResult(null)
    try {
      const res = await api<TriggerResponse>('/admin/lab/backup-email', { method: 'POST', body: {} })
      setResult({
        ok: true,
        text: 'Backup email job started! Check every configured recipient inbox (and Spam once) in about 15–30 seconds.',
        url: res.workflowUrl ?? FALLBACK_WORKFLOW_URL,
      })
    } catch (e) {
      const err = e as ApiError
      const needsSetup = err.status === 503
      setResult({
        ok: false,
        text: err.message || 'Could not trigger backup email test.',
        url: FALLBACK_WORKFLOW_URL,
        setup: needsSetup,
      })
    } finally {
      setSending(false)
    }
  }

  if (active === 'email') {
    return (
      <div className="mx-auto flex max-w-[780px] flex-col gap-5 max-md:gap-3.5">
        <div>
          <button
            type="button"
            onClick={() => {
              setActive(null)
              setResult(null)
            }}
            className={btnSoft}
          >
            Back to Lab test <span aria-hidden className="h-4 w-px shrink-0 bg-current opacity-30" /> <ArrowLeft size={15} aria-hidden />
          </button>
        </div>

        <Card>
          <PanelHeader
            icon={MailCheck}
            title="Email backup test"
            subtitle="Triggers the exact daily 9:00 PM IST backup email workflow right now"
          />

          <p className="m-0 text-[13.5px] leading-relaxed text-muted">
            When you click the button below, your server triggers the scheduled{' '}
            <strong className="text-ink">Daily DB Backup Email</strong> job. It exports the live database backup JSON,
            compresses it to <code className="rounded bg-black/5 px-1.5 py-0.5 text-[12px] text-ink dark:bg-white/10">.json.gz</code>,
            and sends it to every configured recipient address in <code className="rounded bg-black/5 px-1.5 py-0.5 text-[12px] text-ink dark:bg-white/10">BACKUP_TO_EMAILS</code>.
          </p>

          <div className="mt-5 flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={sending}
              onClick={() => void sendTestBackupEmail()}
              className={btnPrimary}
            >
              {sending ? 'Sending trigger…' : 'Send backup email'}
              <span aria-hidden className="h-4 w-px shrink-0 bg-white/40" />
              <Send size={15} aria-hidden />
            </button>

            <a
              href={result?.url ?? FALLBACK_WORKFLOW_URL}
              target="_blank"
              rel="noopener noreferrer"
              className={`${btnSoft} no-underline`}
            >
              Open GitHub Actions
              <span aria-hidden className="h-4 w-px shrink-0 bg-current opacity-30" />
              <ExternalLink size={14} aria-hidden />
            </a>
          </div>

          {result && (
            <div
              role={result.ok ? 'status' : 'alert'}
              className={`mt-5 rounded-xl border p-4 text-[13px] ${
                result.ok
                  ? 'border-[#1c6b3c]/25 bg-[#dff5e8]/60 text-[#1c6b3c] dark:border-[#7fd6a1]/30 dark:bg-[#1d3a2a]/60 dark:text-[#7fd6a1]'
                  : 'border-[#c62f2c]/25 bg-[#fdeaea] text-[#8f2321] dark:border-[#ff8a87]/30 dark:bg-[#4a2f2f]/60 dark:text-[#ff9c9a]'
              }`}
            >
              <p className="m-0 flex items-start gap-2 font-semibold">
                {result.ok ? <CheckCircle2 size={16} className="mt-0.5 shrink-0" aria-hidden /> : <ShieldAlert size={16} className="mt-0.5 shrink-0" aria-hidden />}
                <span>{result.text}</span>
              </p>
              {result.setup && (
                <ol className="mb-0 mt-2.5 pl-5 text-[12.5px] leading-relaxed">
                  <li>Create a GitHub fine-grained token with only <strong>Actions: Read and write</strong> on <code>rauttraders/rauttraders.github.io</code>.</li>
                  <li>Run <code>npx wrangler secret put GITHUB_DISPATCH_TOKEN</code> in <code>backend/</code> and run <code>npm run deploy</code>.</li>
                  <li>Until then, you can click <strong>Open GitHub Actions → Run workflow</strong> above to test immediately.</li>
                </ol>
              )}
              {result.ok && result.url && (
                <a
                  href={result.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-2 inline-flex items-center gap-1 text-[12.5px] font-bold underline underline-offset-2"
                >
                  View live workflow status <ExternalLink size={12} aria-hidden />
                </a>
              )}
            </div>
          )}
        </Card>
      </div>
    )
  }

  return (
    <div className="mx-auto flex max-w-[920px] flex-col gap-5 max-md:gap-3.5">
      <div className="grid grid-cols-2 gap-4 max-md:grid-cols-1">
        <button
          type="button"
          onClick={() => {
            setActive('email')
            setResult(null)
          }}
          className="group grid w-full cursor-pointer grid-cols-[52px_minmax(0,1fr)] items-center gap-4 rounded-2xl border border-[#ececf0] bg-white p-5 text-left shadow-[0_1px_3px_rgba(0,0,0,0.04)] transition-all hover:border-brand/45 hover:shadow-[0_6px_20px_rgba(239,83,80,0.08)] dark:border-[#45464c] dark:bg-[#34353a]"
        >
          <span className="flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-2xl bg-brand/10 text-brand transition-colors group-hover:bg-brand group-hover:text-white dark:bg-brand/20">
            <MailCheck size={24} aria-hidden />
          </span>
          <span className="min-w-0">
            <span className="block text-[15.5px] font-extrabold text-ink group-hover:text-brand">Email backup test</span>
            <span className="mt-1 block text-[12.5px] leading-snug text-muted">
              Send the daily database backup file to your configured email recipients to verify delivery.
            </span>
          </span>
        </button>
      </div>
    </div>
  )
}
