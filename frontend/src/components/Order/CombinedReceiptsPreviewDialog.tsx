/**
 * CombinedReceiptsPreviewDialog – In-browser page-by-page preview for combined multi-receipt PDFs.
 * Renders the exact A4 page slices so previewing, printing, downloading, and WhatsApp sharing match 1:1 on mobile and desktop.
 */
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Download, MessageCircle, Printer, X } from 'lucide-react'
import { useAdminI18n } from '../../i18n/adminTranslations'
import type { CombinedReceiptsPreview } from '../../lib/receiptPdf'

interface Props {
  preview: CombinedReceiptsPreview
  onClose: () => void
  onDownload: (file: File) => void
  onShareWhatsApp: (file: File) => Promise<void>
}

export default function CombinedReceiptsPreviewDialog({ preview, onClose, onDownload, onShareWhatsApp }: Props) {
  const { ta } = useAdminI18n()
  const [sharingWa, setSharingWa] = useState(false)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const handleWa = async () => {
    if (sharingWa) return
    setSharingWa(true)
    try {
      await onShareWhatsApp(preview.file)
    } finally {
      setSharingWa(false)
    }
  }

  return createPortal(
    <div
      className="receipt-portal-root fixed inset-0 z-[1300] flex items-center justify-center bg-black/60 p-4 max-sm:p-2"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
      aria-modal="true"
      role="dialog"
      aria-label={ta('pdfPreviewTitle', { count: preview.pages.length })}
    >
      <div
        className="receipt-dialog-card flex w-full max-w-[840px] flex-col overflow-hidden rounded-2xl bg-[#f5f5f5] shadow-[0_20px_60px_rgba(0,0,0,0.35)] dark:bg-[#26272b]"
        style={{ maxHeight: '92vh' }}
      >
        {/* Header bar */}
        <div className="no-print flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#ececf0] bg-white px-5 py-3.5 dark:border-[#45464c] dark:bg-[#34353a] max-sm:px-3 max-sm:py-2.5">
          <span className="truncate text-[14px] font-bold text-[#111] dark:text-[#f3f3f3] max-sm:text-[13px]">
            {ta('pdfPreviewTitle', { count: preview.pages.length })}
          </span>
          <div className="flex shrink-0 flex-wrap items-center gap-2 max-sm:gap-1.5">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border-0 bg-black/5 px-3.5 text-[12.5px] font-semibold text-[#222] transition-colors hover:bg-black/10 dark:bg-white/10 dark:text-[#f3f3f3] dark:hover:bg-white/20 max-sm:h-8 max-sm:px-2.5 max-sm:text-[12px]"
              title={ta('printBtn')}
            >
              <span className="max-sm:hidden">{ta('printBtn')}</span> <span aria-hidden className="h-4 w-px shrink-0 bg-current opacity-30 max-sm:hidden" /> <Printer size={14} aria-hidden />
            </button>
            <button
              type="button"
              disabled={sharingWa}
              onClick={() => void handleWa()}
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border-0 bg-[#25D366]/15 px-3.5 text-[12.5px] font-semibold text-[#15803d] transition-colors hover:bg-[#25D366] hover:text-white disabled:cursor-wait disabled:opacity-60 dark:bg-[#25D366]/20 dark:text-[#4ade80] dark:hover:text-white max-sm:h-8 max-sm:px-3 max-sm:text-[12px]"
              title={ta('shareWhatsApp')}
            >
              {sharingWa ? ta('preparingPdf') : ta('shareWhatsApp')} <span aria-hidden className="h-4 w-px bg-current opacity-30" /> <MessageCircle size={14} aria-hidden />
            </button>
            <button
              type="button"
              onClick={() => onDownload(preview.file)}
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border-0 bg-brand/10 px-4 text-[12.5px] font-semibold text-brand transition-colors hover:bg-brand hover:text-white dark:bg-brand/20 max-sm:h-8 max-sm:px-3 max-sm:text-[12px]"
              title={ta('downloadPdfBtn')}
            >
              {ta('downloadPdfBtn')} <span aria-hidden className="h-4 w-px bg-current opacity-30" /> <Download size={14} aria-hidden />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close PDF preview"
              className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent text-[#596579] transition-colors hover:bg-black/5 dark:text-[#b4b4b8] dark:hover:bg-white/10 max-sm:h-8 max-sm:w-8"
            >
              <X size={18} aria-hidden />
            </button>
          </div>
        </div>

        {/* Scrollable A4 pages preview */}
        <div className="receipt-dialog-scroll flex flex-col items-center gap-5 overflow-y-auto bg-[#e5e5e7] p-6 dark:bg-[#1f2023] max-sm:gap-3.5 max-sm:p-2.5" style={{ WebkitOverflowScrolling: 'touch' }}>
          {preview.pages.map((p, idx) => (
            <div key={`${p.orderId}-${idx}`} className="receipt-preview-sheet w-full max-w-[740px]">
              <p className="no-print m-0 mb-1.5 px-1 text-[11px] font-semibold uppercase tracking-wide text-[#555] dark:text-[#b4b4b8]">
                {ta('pageOfTotal', { page: idx + 1, total: preview.pages.length, id: p.orderId })}
              </p>
              <div
                className="w-full overflow-hidden bg-white shadow-[0_2px_14px_rgba(0,0,0,0.16)] print:shadow-none"
                style={{ aspectRatio: '595 / 842' }}
              >
                <img
                  src={p.dataUrl}
                  alt={ta('pageOfTotal', { page: idx + 1, total: preview.pages.length, id: p.orderId })}
                  className="block w-full bg-white"
                />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>,
    document.body,
  )
}
