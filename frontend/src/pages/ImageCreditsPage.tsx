import { Copyright, ExternalLink, Globe } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useStore } from '../store/StoreContext'
import InfoPageLayout from './InfoPageLayout'

const BRAND_SOURCES = [
  { brand: 'Britannia Industries', website: 'https://www.britannia.co.in', note: 'Brand logo & Good Day / Bourbon / Coconut biscuit imagery' },
  { brand: 'Gopal Snacks (Gopal Namkeen)', website: 'https://www.gopalsnacks.com', note: 'Brand logo & namkeen / wafer packaging imagery' },
  { brand: 'Patanjali Ayurved', website: 'https://www.patanjaliayurved.net', note: 'Brand logo & Dant Kanti / personal care imagery' },
  { brand: 'Pushp Brand Spices', website: 'https://www.pushpbrand.com', note: 'Brand logo & spices / masala packaging imagery' },
  { brand: 'DS Group (Pulse / Pass Pass)', website: 'https://www.dsgroup.com', note: 'Brand logo & Pulse / Pass Pass confectionery imagery' },
  { brand: 'Lotte India', website: 'https://www.lotteindia.com', note: 'Brand logo & Lotte Choco Pie / Pepero sticks imagery' },
  { brand: 'Mayora India (Malkist)', website: 'https://www.mayoraindia.com', note: 'Brand logo & Malkist biscuit packaging imagery' },
  { brand: 'Jyothy Labs (Ujala / Exo)', website: 'https://www.jyothylabs.com', note: 'Brand logo & Ujala / Exo home care imagery' },
  { brand: 'Nilons Enterprises', website: 'https://www.nilons.com', note: 'Brand logo & gravy / vermicelli / ginger-garlic paste imagery' },
  { brand: 'Sunder Biscuit Industries', website: 'https://sunderbiscuit.com', note: 'Brand logo & Sunder biscuits, toast, sweets & confectionery imagery' },
  { brand: 'MamyPoko (Unicharm India)', website: 'https://www.unicharm.co.in', note: 'Brand logo & MamyPoko baby care packaging imagery' },
  { brand: 'Perfetti Van Melle (Boomer / Mentos)', website: 'https://www.perfettivanmelle.com', note: 'Boomer, Chupa Chups, Center Fruit, Center Fresh, Mentos & Alpenliebe imagery' },
  { brand: 'Hindustan Unilever (HUL)', website: 'https://www.hul.co.in', note: 'Bru Coffee, Clinic Plus, Sunsilk, Dove, Lux, Lifebuoy, Pears, Surf Excel, Comfort & Vaseline' },
  { brand: 'Marico (Parachute / Nihar)', website: 'https://www.marico.com', note: 'Parachute coconut oil/shampoo & Nihar hair oil packaging imagery' },
  { brand: 'Colgate-Palmolive India', website: 'https://www.colgatepalmolive.co.in', note: 'Colgate White & MaxFresh oral care imagery' },
  { brand: 'Godrej Consumer Products', website: 'https://www.godrejcp.com', note: 'Godrej No.1 soap, Godrej Expert & Magic handwash imagery' },
  { brand: 'Dabur India', website: 'https://www.dabur.com', note: 'Vatika shampoo & Babool oral care packaging imagery' },
  { brand: 'Emami (BoroPlus / Zandu)', website: 'https://www.emamiltd.in', note: 'BoroPlus antiseptic cream & Zandu Balm imagery' },
  { brand: 'Bajaj Consumer Care', website: 'https://www.bajajconsumercare.com', note: 'Bajaj Almond Drops hair oil packaging imagery' },
  { brand: 'Reckitt (Dettol)', website: 'https://www.reckitt.com', note: 'Dettol soap & hygiene product imagery' },
  { brand: 'Gillette India (Procter & Gamble)', website: 'https://www.gillette.co.in', note: 'Gillette Guard & shaving blade packaging imagery' },
  { brand: 'Mondelez India (Cadbury)', website: 'https://www.mondelezinternational.com', note: 'Bournvita, Cadbury Oreo & Cadbury Gems imagery' },
  { brand: 'Nestlé India (Maggi)', website: 'https://www.nestle.in', note: 'Maggi Masala seasoning packaging imagery' },
  { brand: 'Mars (Snickers)', website: 'https://www.mars.com', note: 'Snickers chocolate bar packaging imagery' },
  { brand: 'Pidilite Industries', website: 'https://www.pidilite.com', note: 'Fevikwik & M-Seal adhesive packaging imagery' },
  { brand: 'Haleon (Eno)', website: 'https://www.haleon.com', note: 'Eno fruit salt sachet packaging imagery' },
  { brand: 'Wipro Consumer Care (Santoor)', website: 'https://wiproconsumercare.com', note: 'Santoor soap packaging imagery' },
  { brand: 'CavinKare (Chik / Indica)', website: 'https://cavinkare.com', note: 'Chik shampoo & Indica hair colour imagery' },
  { brand: 'Prem Green (Nisha / Prem Dulhan)', website: 'https://www.premgreen.com', note: 'Nisha hair colour & Prem Dulhan mehndi cone imagery' },
  { brand: 'G.D. Pharmaceuticals (Boroline)', website: 'https://boroline.com', note: 'Boroline antiseptic cream packaging imagery' },
  { brand: 'Shree Baidyanath Ayurved', website: 'https://www.baidyanath.com', note: 'Baidyanath Dant Manjan product imagery' },
  { brand: 'RSH Global (Joy)', website: 'https://joypersonalcare.com', note: 'Joy body lotion packaging imagery' },
  { brand: 'Vithoba Industries', website: 'https://vithoba.co.in', note: 'Vithoba Ayurvedic Dant Manjan product imagery' },
  { brand: 'Malhotra Marketing (Topaz / Vijay)', website: 'https://lasershaving.org', note: 'Topaz & Vijay shaving blade packaging imagery' },
  { brand: 'Wonder Polymers (Wonder Tape)', website: 'https://www.wondertape.in', note: 'Wonder adhesive tape box imagery' },
]

const ASSET_SOURCES = [
  { name: 'Lucide Icons', website: 'https://lucide.dev', note: 'Open-source UI icons (ISC License)' },
  { name: 'Google Fonts (Nunito)', website: 'https://fonts.google.com/specimen/Nunito', note: 'Open-source typography (SIL Open Font License)' },
  { name: 'Unbagrnd', website: 'https://github.com/zidniryi/unbagrnd', note: 'Open-source background removal engine used in admin image preparation' },
]

function SiteFavicon({ website, label }: { website: string; label: string }) {
  const [failed, setFailed] = useState(false)
  let host = ''
  try {
    host = new URL(website).hostname
  } catch {
    host = ''
  }
  const src = host ? `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=64` : ''
  return (
    <span className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[#ececf0] bg-white p-1 dark:border-[#45464c] dark:bg-[#34353a]">
      {src && !failed ? (
        <img
          src={src}
          alt={`${label} icon`}
          width={20}
          height={20}
          loading="lazy"
          onError={() => setFailed(true)}
          className="h-5 w-5 object-contain"
        />
      ) : (
        <Globe size={16} className="text-muted" aria-hidden />
      )}
    </span>
  )
}

export default function ImageCreditsPage() {
  const { business } = useStore().settings
  const name = business.name || 'Raut Traders'

  return (
    <InfoPageLayout
      title="Image Credits & Trademark Notice"
      subtitle={`Attribution for brand logos, product photography, and open-source assets used on ${name}`}
      icon={<Copyright size={24} aria-hidden />}
    >
      <section>
        <h2 className="m-0 mb-2 text-[18px] font-bold text-ink max-md:text-[16px]">1. Trademark &amp; Product Image Ownership</h2>
        <p className="m-0">
          {name} is an independent wholesale distributor. All company names, brand logos, trademarks, and product packaging photographs displayed on this website belong exclusively to their respective brand owners and manufacturers. They are used solely for product identification and informational purposes so retailers can recognize genuine wholesale stock.
        </p>
      </section>

      <section>
        <h2 className="m-0 mb-3 text-[18px] font-bold text-ink max-md:text-[16px]">2. Brand &amp; Product Image Sources</h2>
        <div className="grid grid-cols-2 gap-3 max-sm:grid-cols-1">
          {BRAND_SOURCES.map((item) => (
            <div key={item.brand} className="flex items-start gap-3 rounded-xl border border-[#ececf0] bg-[#faf7f7] p-3.5 dark:border-[#45464c] dark:bg-[#2b2c30]">
              <SiteFavicon website={item.website} label={item.brand} />
              <div className="min-w-0 flex-1">
                <p className="m-0 text-[14px] font-bold text-ink">{item.brand}</p>
                <p className="m-0 mt-0.5 text-[12.5px] text-muted">{item.note}</p>
                <a
                  href={item.website}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-1.5 inline-flex items-center gap-1 text-[12px] font-semibold text-brand no-underline hover:underline"
                >
                  {item.website.replace(/^https?:\/\//, '')}
                  <ExternalLink size={11} aria-hidden />
                </a>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section>
        <h2 className="m-0 mb-3 text-[18px] font-bold text-ink max-md:text-[16px]">3. Open-Source Tools, Icons &amp; Fonts</h2>
        <div className="grid grid-cols-2 gap-3 max-sm:grid-cols-1">
          {ASSET_SOURCES.map((item) => (
            <div key={item.name} className="flex items-start gap-3 rounded-xl border border-[#ececf0] bg-[#faf7f7] p-3.5 dark:border-[#45464c] dark:bg-[#2b2c30]">
              <SiteFavicon website={item.website} label={item.name} />
              <div className="min-w-0 flex-1">
                <p className="m-0 text-[14px] font-bold text-ink">{item.name}</p>
                <p className="m-0 mt-0.5 text-[12.5px] text-muted">{item.note}</p>
                <a
                  href={item.website}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-1.5 inline-flex items-center gap-1 text-[12px] font-semibold text-brand no-underline hover:underline"
                >
                  {item.website.replace(/^https?:\/\//, '')}
                  <ExternalLink size={11} aria-hidden />
                </a>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section>
        <h2 className="m-0 mb-2 text-[18px] font-bold text-ink max-md:text-[16px]">4. Credit Updates or Removal Requests</h2>
        <p className="m-0">
          If you are a copyright or trademark owner and would like any image updated, credited differently, or removed immediately, please contact us via our{' '}
          <Link to="/#contact" className="font-semibold text-brand no-underline hover:underline">Contact Us</Link> section
          {business.email ? <> or email <a href={`mailto:${business.email}`} className="font-semibold text-brand no-underline hover:underline">{business.email}</a></> : null}. We respect intellectual property rights and act promptly on all requests.
        </p>
      </section>
    </InfoPageLayout>
  )
}
