import { MessageCircle, PhoneCall, RotateCcw } from 'lucide-react'
import { Link } from 'react-router-dom'
import { formatIndiaPhone, telHref } from '../lib/format'
import { whatsappUrl } from '../lib/links'
import { useStore } from '../store/StoreContext'
import InfoPageLayout from './InfoPageLayout'

export default function ReturnPolicyPage() {
  const { settings } = useStore()
  const { business } = settings
  const name = business.name || 'Raut Traders'
  const hasPhone = business.phone.trim().length > 0
  const hasWa = business.whatsappNumber.replace(/\D/g, '').length >= 10

  return (
    <InfoPageLayout
      title="Return Policy"
      subtitle={`Clear delivery inspection and replacement guidelines for wholesale orders at ${name}`}
      icon={<RotateCcw size={24} aria-hidden />}
    >
      <section>
        <h2 className="m-0 mb-2 text-[18px] font-bold text-ink max-md:text-[16px]">1. Inspection at Delivery</h2>
        <p className="m-0">
          We kindly request you to carefully inspect all carton counts, outer seals, expiry dates, and product condition <strong>at the time of delivery in the presence of our delivery staff</strong>. Our team takes great care to supply genuine, fresh wholesale stock directly from authorized brand channels.
        </p>
        <p className="m-0 mt-2.5">
          If you observe any damage, shortage, or inconvenience, please inform our delivery team immediately before accepting the goods. <strong>Once the delivery is accepted and our team leaves your shop premises, we are respectfully unable to take responsibility or entertain return or replacement claims afterward.</strong>
        </p>
      </section>

      <section>
        <h2 className="m-0 mb-2 text-[18px] font-bold text-ink max-md:text-[16px]">2. Eligible Returns &amp; Replacements (At Delivery Only)</h2>
        <p className="m-0 mb-2">Returns or replacements are accepted strictly when pointed out to our delivery staff during handover under the following conditions:</p>
        <ul className="m-0 list-disc space-y-1.5 pl-5">
          <li>Items found in damaged, torn, or leaking condition at the time of delivery.</li>
          <li>Wrong product, variant, or quantity mismatch noticed while checking your order at delivery.</li>
          <li>Products found past or close to expiry upon inspection at delivery.</li>
        </ul>
      </section>

      <section>
        <h2 className="m-0 mb-2 text-[18px] font-bold text-ink max-md:text-[16px]">3. On-the-Spot Resolution</h2>
        <p className="m-0">
          Any eligible issue reported during delivery is settled right away with our team — either by excluding the affected items from your final bill, replacing them immediately if available, or adjusting your invoice balance as mutually agreed.
        </p>

        <div className="mt-4 flex flex-wrap gap-3">
          <Link
            to="/#contact"
            className="inline-flex h-10 items-center gap-2 rounded-full bg-brand px-5 text-[13px] font-semibold text-white no-underline shadow-[0_4px_12px_rgba(239,83,80,0.3)] transition-colors hover:bg-brand-hover"
          >
            Contact Us
          </Link>
          {hasPhone && (
            <a
              href={telHref(business.phone)}
              className="inline-flex h-10 items-center gap-2 rounded-full bg-brand/10 px-5 text-[13px] font-semibold text-brand no-underline transition-colors hover:bg-brand hover:text-white dark:bg-brand/20"
            >
              Call {formatIndiaPhone(business.phone)} <span aria-hidden className="h-4 w-px bg-current opacity-30" /> <PhoneCall size={14} aria-hidden />
            </a>
          )}
          {hasWa && (
            <a
              href={whatsappUrl(settings)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-10 items-center gap-2 rounded-full bg-[#25D366]/15 px-5 text-[13px] font-semibold text-[#15803d] no-underline transition-colors hover:bg-[#25D366] hover:text-white dark:bg-[#25D366]/20 dark:text-[#4ade80] dark:hover:text-white"
            >
              WhatsApp Support <span aria-hidden className="h-4 w-px bg-current opacity-30" /> <MessageCircle size={14} aria-hidden />
            </a>
          )}
        </div>
      </section>
    </InfoPageLayout>
  )
}
