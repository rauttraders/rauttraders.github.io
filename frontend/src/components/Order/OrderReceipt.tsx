/**
 * OrderReceipt – Traditional A4 portrait Indian retail invoice / estimate layout.
 * Used in both the customer order confirmation / history and the admin orders panel.
 *
 * Always renders on a crisp #FFFFFF paper surface regardless of app light/dark theme,
 * with @media print handling in index.css.
 */

import { Fragment } from 'react'
import { calcBillTotals, formatINR, formatINRExact, formatRoundOff, toPaise } from '../../lib/format'
import { DEFAULT_RECEIPT_PHONE } from '../../lib/receiptPdf'
import type { OrderCustomerInfo, OrderItem } from '../../store/types'
import { useLanguage } from '../../hooks/useLanguage'
import logoUrl from '../../assets/logo.png'

export interface ReceiptOrder {
  id: string
  createdAt: string
  items: OrderItem[]
  total: number
  customer?: OrderCustomerInfo
  /** 'pending' when sent on WhatsApp during a server outage; defaults to 'confirmed'. */
  status?: 'confirmed' | 'pending'
}

interface Props {
  order: ReceiptOrder
  businessName?: string
  businessPhone?: string
  businessAddress?: string
}

function fmt(iso: string) {
  return new Date(iso).toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

interface InfoRowItem {
  label: string
  value: string
  bold?: boolean
  uppercase?: boolean
  breakAll?: boolean
}

function InfoRows({ rows }: { rows: InfoRowItem[] }) {
  return (
    <div className="grid grid-cols-[max-content_auto_minmax(0,1fr)] items-baseline gap-x-2 gap-y-0.5 text-[12px] leading-relaxed">
      {rows.map((r) => (
        <Fragment key={r.label}>
          <span className="whitespace-nowrap text-[#555555]">{r.label}</span>
          <span className="text-[#555555]">:</span>
          <span
            className={`min-w-0 text-[#222222] ${r.bold ? 'font-bold' : 'font-semibold'} ${
              r.uppercase ? 'uppercase' : ''
            } ${r.breakAll ? 'break-all' : 'break-words'}`}
          >
            {r.value}
          </span>
        </Fragment>
      ))}
    </div>
  )
}

export default function OrderReceipt({ order, businessName = 'Raut Traders', businessPhone, businessAddress }: Props) {
  const { t } = useLanguage()
  const displayPhone = businessPhone?.trim() || DEFAULT_RECEIPT_PHONE
  const { subtotal, roundOffPaise, total: payableTotal } = calcBillTotals(order.items)
  const totalUnits = order.items.reduce((s, i) => s + i.qty, 0)
  const isPending = order.status === 'pending'

  const billRows: InfoRowItem[] = [
    ...(order.customer?.name ? [{ label: t('billCustomerName'), value: order.customer.name, bold: true, uppercase: true }] : []),
    ...(order.customer?.shopName ? [{ label: t('billShopName'), value: order.customer.shopName }] : []),
    ...(order.customer?.phone ? [{ label: t('billPhoneNo'), value: order.customer.phone }] : []),
    ...(order.customer?.email ? [{ label: t('customerEmail'), value: order.customer.email, breakAll: true }] : []),
  ]
  const invoiceRows: InfoRowItem[] = [
    { label: t('invoiceNo'), value: order.id, bold: true },
    { label: t('dateTime'), value: fmt(order.createdAt) },
    { label: t('status'), value: isPending ? t('awaitingConfirmation') : t('confirmed') },
  ]

  return (
    <div
      id="printable-receipt"
      style={{ fontFamily: "'Nunito', 'Noto Sans', system-ui, -apple-system, sans-serif" }}
      className="mx-auto w-full max-w-[740px] select-none bg-white p-7 text-[#222222] shadow-[0_2px_14px_rgba(0,0,0,0.14)] max-sm:p-3 print:max-w-none print:p-0 print:shadow-none"
    >
      {/* Centered Document Heading */}
      <h2 className="m-0 mb-2.5 text-center text-[17px] font-bold uppercase tracking-[0.12em] text-[#222222]">
        {t('invoiceHeading')}
      </h2>

      {/* Outer Formal Invoice Frame */}
      <div className="border border-[#777777] bg-white">
        {/* Business Header */}
        <div className="flex items-center gap-4 border-b border-[#777777] px-4 py-3 max-sm:gap-2.5 max-sm:px-2.5">
          <img
            src={logoUrl}
            alt={businessName}
            className="h-14 w-auto shrink-0 object-contain grayscale contrast-125 max-sm:h-10"
          />
          <div className="min-w-0">
            <p className="m-0 text-[22px] font-extrabold uppercase leading-tight tracking-tight text-[#222222] max-sm:text-[17px]">
              {businessName}
            </p>
            {businessAddress && (
              <p className="m-0 mt-0.5 text-[11.5px] leading-snug text-[#555555]">
                {businessAddress}
              </p>
            )}
            <p className="m-0 mt-0.5 text-[11.5px] text-[#555555]">
              {t('customerPhone')}: <span className="font-semibold text-[#222222]">{displayPhone}</span>
            </p>
          </div>
        </div>

        {/* Bill To & Invoice Details */}
        <div className="grid grid-cols-2 border-b border-[#777777] max-sm:grid-cols-1">
          <div className="border-r border-[#777777] max-sm:border-b max-sm:border-r-0">
            <div className="border-b border-[#777777] bg-[#F2F2F2] px-3 py-1.5 text-[11.5px] font-bold text-[#222222]">
              {t('billTo')}:
            </div>
            <div className="px-3 py-2 text-[12px] leading-relaxed">
              {billRows.length > 0 ? <InfoRows rows={billRows} /> : <p className="m-0 text-[#555555]">—</p>}
            </div>
          </div>

          <div>
            <div className="border-b border-[#777777] bg-[#F2F2F2] px-3 py-1.5 text-[11.5px] font-bold text-[#222222]">
              {t('invoiceDetails')}:
            </div>
            <div className="px-3 py-2 text-[12px] leading-relaxed">
              <InfoRows rows={invoiceRows} />
            </div>
          </div>
        </div>

        {/* Items Ordered Table */}
        <div className="overflow-x-auto print:overflow-visible">
          <table className="w-full min-w-[500px] border-collapse text-[12px] text-[#222222] print:min-w-0">
            <colgroup>
              <col className="w-[6%]" />
              <col className="w-[42%]" />
              <col className="w-[11%]" />
              <col className="w-[11%]" />
              <col className="w-[15%]" />
              <col className="w-[15%]" />
            </colgroup>
            <thead>
              <tr className="bg-[#F2F2F2] text-[#222222]">
                <th className="border-b border-r border-[#777777] px-2 py-1.5 text-center font-bold">#</th>
                <th className="border-b border-r border-[#777777] px-2 py-1.5 text-left font-bold">{t('itemName')}</th>
                <th className="border-b border-r border-[#777777] px-2 py-1.5 text-right font-bold">{t('quantityLabel')}</th>
                <th className="border-b border-r border-[#777777] px-2 py-1.5 text-center font-bold">{t('unitLabel')}</th>
                <th className="border-b border-r border-[#777777] px-2 py-1.5 text-right font-bold whitespace-nowrap">
                  {t('pricePerUnit')} (₹)
                </th>
                <th className="border-b border-[#777777] px-2 py-1.5 text-right font-bold whitespace-nowrap">
                  {t('amount')} (₹)
                </th>
              </tr>
            </thead>
            <tbody>
              {order.items.map((item, idx) => (
                <tr key={item.id} className="bg-white">
                  <td className="border-b border-r border-[#777777] px-2 py-1.5 text-center align-top tabular-nums text-[#555555]">
                    {idx + 1}
                  </td>
                  <td className="border-b border-r border-[#777777] px-2 py-1.5 text-left align-top">
                    <span className="block font-medium leading-snug text-[#222222]">{item.name}</span>
                    {item.company && (
                      <span className="block text-[10.5px] leading-tight text-[#555555]">{item.company}</span>
                    )}
                  </td>
                  <td className="border-b border-r border-[#777777] px-2 py-1.5 text-right align-top tabular-nums text-[#222222]">
                    {item.qty}
                  </td>
                  <td className="border-b border-r border-[#777777] px-2 py-1.5 text-center align-top text-[#555555]">
                    {item.size && item.size !== '0' ? item.size : '-'}
                  </td>
                  <td className="border-b border-r border-[#777777] px-2 py-1.5 text-right align-top tabular-nums whitespace-nowrap text-[#222222]">
                    {formatINRExact(item.price)}
                  </td>
                  <td className="border-b border-[#777777] px-2 py-1.5 text-right align-top tabular-nums whitespace-nowrap font-medium text-[#222222]">
                    {formatINRExact((toPaise(item.price) * item.qty) / 100)}
                  </td>
                </tr>
              ))}
              {/* Items Total Row */}
              <tr className="bg-[#F8F8F8] font-bold text-[#222222]">
                <td className="border-b border-r border-[#777777] px-2 py-1.5" />
                <td className="border-b border-r border-[#777777] px-2 py-1.5 text-left">{t('total')}</td>
                <td className="border-b border-r border-[#777777] px-2 py-1.5 text-right tabular-nums">{totalUnits}</td>
                <td className="border-b border-r border-[#777777] px-2 py-1.5" />
                <td className="border-b border-r border-[#777777] px-2 py-1.5" />
                <td className="border-b border-[#777777] px-2 py-1.5 text-right tabular-nums whitespace-nowrap">
                  {formatINRExact(subtotal)}
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* Billing Summary */}
        <div className="grid grid-cols-[59%_41%] max-sm:grid-cols-1">
          <div className="border-r border-[#777777] px-3 py-2 text-[11.5px] leading-relaxed max-sm:border-b max-sm:border-r-0">
            <p className="m-0 font-bold text-[#222222]">{t('delivery')}:</p>
            <p className="m-0 mt-0.5 text-[#555555]">{t('agreedOnWa')}</p>
            <p className="m-0 mt-2 text-[11px] text-[#555555]">{t('receiptWaNote')}</p>
          </div>

          <div className="flex flex-col text-[12px]">
            <div className="flex items-center justify-between gap-2 border-b border-[#d4d4d4] px-3 py-1.5">
              <span className="text-[#555555]">{t('subTotalLabel')}</span>
              <span className="font-medium tabular-nums text-[#222222]">{formatINRExact(subtotal)}</span>
            </div>
            <div className="flex items-center justify-between gap-2 border-b border-[#d4d4d4] px-3 py-1.5">
              <span className="text-[#555555]">{t('roundOff')}</span>
              <span className="font-medium tabular-nums text-[#222222]">{formatRoundOff(roundOffPaise)}</span>
            </div>
            <div className="flex items-center justify-between gap-2 border-b border-[#777777] bg-[#F2F2F2] px-3 py-2 font-bold text-[#222222]">
              <span className="text-[13px]">{t('total')}</span>
              <span className="text-[14px] tabular-nums">{formatINR(payableTotal)}</span>
            </div>
            <div className="flex flex-1 flex-col items-center justify-end px-3 pb-2 pt-9 text-center">
              <span className="block w-40 border-t border-dashed border-[#555555]" aria-hidden />
              <span className="mt-1 text-[11px] font-semibold text-[#555555]">{t('authorizedSign')}</span>
            </div>
          </div>
        </div>

        {/* Formal Footer */}
        <div className="border-t border-[#777777] px-3 py-2.5 text-center text-[11px] text-[#555555]">
          <p className="m-0 font-semibold text-[#222222]">{t('receiptThanks')}</p>
        </div>
      </div>
    </div>
  )
}
