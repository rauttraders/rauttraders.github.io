import { Check, Clock, MapPin, MessageSquareText, Phone, RotateCcw, Save, Smartphone, Type } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { defaultSettings } from '../../data/company'
import { buildBasketMessage } from '../../lib/order'
import { useStore } from '../../store/StoreContext'
import { useToast } from '../../components/ui/Toast'
import type { WhatsAppSettings } from '../../store/types'
import type { BasketItem } from '../../components/Navbar/BasketMenu'
import { Card, PanelHeader, btnPrimary, btnSoft } from '../ui/Card'
import { TextArea, TextInput, Toggle, IndiaPhoneInput } from '../ui/Inputs'
import Select from '../ui/Select'
import WhatsAppPreview from '../ui/WhatsAppPreview'
import { useAdminI18n } from '../../i18n/adminTranslations'

const SAMPLE_WHEN = new Date(2026, 10, 22, 10, 42)

export default function WhatsAppPage() {
  const toast = useToast()
  const { ta } = useAdminI18n()
  const { settings, products, updateSettings } = useStore()
  const [d, setD] = useState<WhatsAppSettings>(() => structuredClone(settings.whatsapp))
  const [whatsappNumber, setWhatsappNumber] = useState(() => settings.business.whatsappNumber)
  const [numError, setNumError] = useState('')
  const [saved, setSaved] = useState(false)
  const dirty = JSON.stringify(d) !== JSON.stringify(settings.whatsapp) || whatsappNumber !== settings.business.whatsappNumber

  useEffect(() => {
    if (!saved) return
    const t = setTimeout(() => setSaved(false), 2500)
    return () => clearTimeout(t)
  }, [saved])

  const up = <K extends keyof WhatsAppSettings>(k: K, v: WhatsAppSettings[K]) => {
    setD((x) => ({ ...x, [k]: v }))
    setSaved(false)
  }

  // Preview basket: your real products when you have them, otherwise a small sample.
  const sample = useMemo<BasketItem[]>(() => {
    const real = products.filter((p) => p.active).slice(0, 3)
    const qtys = [12, 6, 3]
    if (real.length) return real.map((p, i) => ({ id: p.id, name: p.name, company: p.company, size: p.size, price: p.price, qty: qtys[i], mrp: p.mrp, image: p.image, isLogo: p.isLogo }))
    return [{ id: 's1', name: 'Sample Biscuits', company: 'Brand', size: '70 g', price: 10, qty: 12, image: '' }, { id: 's2', name: 'Sample Namkeen', company: 'Brand', size: '200 g', price: 40, qty: 6, image: '' }]
  }, [products])

  const liveBusiness = useMemo(
    () => ({ ...settings.business, whatsappNumber: whatsappNumber.trim() }),
    [settings.business, whatsappNumber],
  )
  const text = useMemo(() => buildBasketMessage(sample, liveBusiness, d, 'RT-1042', SAMPLE_WHEN), [sample, liveBusiness, d])

  const save = () => {
    const digits = whatsappNumber.replace(/\D/g, '')
    if (digits && digits.length < 12) {
      const msg = 'Enter a valid 10-digit mobile number.'
      setNumError(msg)
      toast.error(msg)
      return
    }
    setNumError('')
    updateSettings({ ...settings, business: { ...settings.business, whatsappNumber: digits }, whatsapp: d })
    setSaved(true)
  }

  const row = 'grid grid-cols-2 gap-x-6 gap-y-3.5 max-sm:grid-cols-1'

  return (
    <div className="mx-auto grid max-w-[1180px] grid-cols-[minmax(0,1fr)_370px] gap-6 pb-24 max-xl:grid-cols-1 max-sm:pb-36">
      <div className="flex flex-col gap-5">
        <Card>
          <PanelHeader icon={MessageSquareText} title={ta('waShopDetailsTitle')} subtitle={ta('waShopDetailsSub')} />
          <div className="mb-5">
            <IndiaPhoneInput
              label={ta('waNumberLabel')}
              value={whatsappNumber}
              onValueChange={(v) => { setWhatsappNumber(v); setNumError(''); setSaved(false) }}
              error={numError}
              hint={ta('waNumberHint')}
            />
          </div>
          <p className="mb-4 mt-0 text-[13px] text-muted">{ta('waDetailsHint')} (<Link to="/admin/settings" className="font-semibold text-brand no-underline hover:underline">{ta('navSettings')}</Link>)</p>
          <div className="grid grid-cols-2 gap-x-6 gap-y-3.5 max-sm:gap-x-3 max-sm:gap-y-2.5">
            <Toggle checked={d.showShopName} onChange={(v) => up('showShopName', v)} label={ta('waToggleShopName')} />
            <Toggle checked={d.showAddress} onChange={(v) => up('showAddress', v)} label={ta('waToggleAddress')} />
            <Toggle checked={d.showPhone} onChange={(v) => up('showPhone', v)} label={ta('waTogglePhone')} />
            <Toggle checked={d.showHours} onChange={(v) => up('showHours', v)} label={ta('waToggleHours')} />
          </div>
          <div className="mt-5">
            <TextInput label={ta('waIntroLabel')} value={d.intro} onChange={(e) => up('intro', e.target.value)} placeholder={ta('waIntroPlaceholder')} />
          </div>
        </Card>

        <Card>
          <PanelHeader icon={Check} title={ta('waOrderDetailsTitle')} subtitle={ta('waOrderDetailsSub')} />
          <div className={row}>
            <TextInput label={ta('waOrderHeadingLabel')} value={d.orderLabel} onChange={(e) => up('orderLabel', e.target.value)} hint={ta('waOrderHeadingHint')} />
            <div className="flex flex-col justify-center gap-3.5">
              <Toggle checked={d.showDate} onChange={(v) => up('showDate', v)} label={ta('waShowDate')} />
            </div>
          </div>
        </Card>

        <Card>
          <PanelHeader icon={Type} title={ta('waItemsTotalsTitle')} subtitle={ta('waItemsTotalsSub')} />
          <div className={row}>
            <Select label={ta('waItemLinesLabel')} value={d.itemStyle} onChange={(v) => up('itemStyle', v as WhatsAppSettings['itemStyle'])} options={[{ value: 'detailed', label: ta('waDetailedOpt') }, { value: 'compact', label: ta('waCompactOpt') }]} />
            <Select label={ta('waDividerLabel')} value={d.divider} onChange={(v) => up('divider', v as WhatsAppSettings['divider'])} options={[{ value: 'line', label: ta('waDivLine') }, { value: 'dots', label: ta('waDivDots') }, { value: 'none', label: ta('waDivNone') }]} />
            <TextInput label={ta('waTotalLabel')} value={d.totalLabel} onChange={(e) => up('totalLabel', e.target.value)} />
            <div className="flex flex-col justify-center gap-3.5">
              <Toggle checked={d.showCounts} onChange={(v) => up('showCounts', v)} label={ta('waShowCounts')} />
              <Toggle checked={d.showDiscount} onChange={(v) => up('showDiscount', v)} label={ta('waShowDiscount')} />
            </div>
          </div>
        </Card>

        <Card>
          <PanelHeader icon={MessageSquareText} title={ta('waWordingTitle')} subtitle={ta('waWordingSub')} />
          <div className="flex flex-col gap-4">
            <TextArea label={ta('waNoteLabel')} rows={2} value={d.note} onChange={(e) => up('note', e.target.value)} />
            <TextInput label={ta('waClosingLabel')} value={d.closing} onChange={(e) => up('closing', e.target.value)} />
            <Toggle
              checked={d.emojis}
              onChange={(v) => up('emojis', v)}
              label={
                <span className="inline-flex flex-wrap items-center gap-1.5">
                  {ta('waUseIconsLabel')} (<MapPin size={14} className="text-brand" aria-hidden /> <Phone size={14} className="text-brand" aria-hidden /> <Clock size={14} className="text-brand" aria-hidden />)
                </span>
              }
            />
          </div>
        </Card>
      </div>

      <aside className="xl:sticky xl:top-[84px] xl:self-start">
        <Card>
          <PanelHeader icon={Smartphone} title={ta('waPreviewTitle')} subtitle={ta('waPreviewSub')} />
          <WhatsAppPreview text={text} name={settings.business.name || 'Raut Traders'} />
          <p className="mb-0 mt-3 text-center text-xs text-muted">{ta('waPreviewCaption')}</p>
        </Card>
      </aside>

      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-[#ececf0] bg-white/95 px-6 py-3 backdrop-blur dark:border-[#45464c] dark:bg-[#34353a]/95 max-sm:px-4 max-sm:py-2.5 lg:pl-[288px]">
        <div className="mx-auto flex max-w-[1180px] flex-wrap items-center gap-3 max-sm:gap-2">
          <div className="min-w-0 flex-1 text-[13px] max-sm:w-full max-sm:flex-none max-sm:text-xs">
            {saved ? <span className="inline-flex items-center gap-1.5 font-semibold text-[#1c6b3c] dark:text-[#7fd6a1]"><Check size={15} aria-hidden /> {ta('waSavedMsg')}</span> : dirty ? <span className="font-semibold text-ink">{ta('unsavedChanges')}</span> : <span className="text-muted">{ta('noChanges')}</span>}
          </div>
          <button type="button" className={`${btnSoft} max-sm:!h-9 max-sm:flex-1 max-sm:!px-2 max-sm:!text-[12px]`} onClick={() => { setD(structuredClone(defaultSettings.whatsapp)); setNumError(''); setSaved(false) }}><span className="max-sm:hidden">{ta('resetToDefault')}</span><span className="sm:hidden">{ta('resetShort')}</span> <span aria-hidden className="h-4 w-px shrink-0 bg-current opacity-30" /> <RotateCcw size={15} aria-hidden /></button>
          <button type="button" className={`${btnSoft} max-sm:!h-9 max-sm:flex-1 max-sm:!px-2 max-sm:!text-[12px]`} disabled={!dirty} onClick={() => { setD(structuredClone(settings.whatsapp)); setWhatsappNumber(settings.business.whatsappNumber); setNumError('') }}>{ta('discard')}</button>
          <button type="button" className={`${btnPrimary} max-sm:!h-9 max-sm:flex-1 max-sm:!px-2 max-sm:!text-[12px]`} disabled={!dirty} onClick={save}><span className="max-sm:hidden">{ta('saveChanges')}</span><span className="sm:hidden">{ta('saveShort')}</span> <span aria-hidden className="h-4 w-px shrink-0 bg-white/40" /> <Save size={15} aria-hidden /></button>
        </div>
      </div>
    </div>
  )
}
