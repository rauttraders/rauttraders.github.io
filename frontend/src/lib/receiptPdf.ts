import logoUrl from '../assets/logo.png'
import type { ReceiptOrder } from '../components/Order/OrderReceipt'
import { TRANSLATIONS, type Lang } from '../i18n/translations'
import { calcBillTotals, formatINR, formatINRExact, formatRoundOff, toPaise } from './format'

interface PdfBusiness {
  businessName?: string
  businessPhone?: string
  businessAddress?: string
}

const A4_W = 595
const A4_H = 842

const BORDER = '#777777'
const LIGHT_DIVIDER = '#d4d4d4'
const TEXT_PRIMARY = '#222222'
const TEXT_SECONDARY = '#555555'
const HEADER_BG = '#F2F2F2'
const SUBTLE_BG = '#F8F8F8'

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => resolve(img)
    img.onerror = () => resolve(null)
    img.src = src
  })
}

function toGrayscaleCanvas(img: HTMLImageElement, w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const ctx = c.getContext('2d')!
  ctx.drawImage(img, 0, 0, w, h)
  try {
    const data = ctx.getImageData(0, 0, w, h)
    const d = data.data
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] === 0) continue
      const lum = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2])
      const ink = Math.max(0, Math.min(255, Math.round((lum - 128) * 1.15 + 128)))
      d[i] = ink
      d[i + 1] = ink
      d[i + 2] = ink
    }
    ctx.putImageData(data, 0, 0)
  } catch {
    /* keep original pixels if image pixel read is blocked */
  }
  return c
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.trim().split(/\s+/)
  if (!words.length || !words[0]) return []
  const lines: string[] = []
  let line = ''
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word
    if (ctx.measureText(candidate).width <= maxWidth) {
      line = candidate
    } else {
      if (line) lines.push(line)
      if (ctx.measureText(word).width <= maxWidth) {
        line = word
      } else {
        let part = ''
        for (const ch of word) {
          if (ctx.measureText(part + ch).width <= maxWidth) {
            part += ch
          } else {
            if (part) lines.push(part)
            part = ch
          }
        }
        line = part
      }
    }
  }
  if (line) lines.push(line)
  return lines
}

function drawFittedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  fontWeight: number,
  basePx: number,
  fontFamily: string,
  align: CanvasTextAlign = 'left',
) {
  let size = basePx
  ctx.font = `${fontWeight} ${size}px ${fontFamily}`
  while (size > 11 && ctx.measureText(text).width > maxWidth) {
    size -= 1
    ctx.font = `${fontWeight} ${size}px ${fontFamily}`
  }
  ctx.textAlign = align
  ctx.fillText(text, x, y)
  ctx.textAlign = 'left'
}

function drawRectBorder(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color = BORDER) {
  ctx.strokeStyle = color
  ctx.lineWidth = 1
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1)
}

function drawHLine(ctx: CanvasRenderingContext2D, x1: number, x2: number, y: number, color = BORDER) {
  ctx.strokeStyle = color
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(x1, y + 0.5)
  ctx.lineTo(x2, y + 0.5)
  ctx.stroke()
}

function drawVLine(ctx: CanvasRenderingContext2D, x: number, y1: number, y2: number, color = BORDER) {
  ctx.strokeStyle = color
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(x + 0.5, y1)
  ctx.lineTo(x + 0.5, y2)
  ctx.stroke()
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

export interface ReceiptPagePreview {
  dataUrl: string
  pxW: number
  pxH: number
  orderId: string
}

export interface CombinedReceiptsPreview {
  file: File
  pages: ReceiptPagePreview[]
}

interface PageImage extends ReceiptPagePreview {
  jpegBytes: Uint8Array
}

/** Builds a valid multi-page A4 PDF 1.4 binary from one or more JPEG page slices. */
function buildMultiPageA4Pdf(pages: PageImage[]): Uint8Array {
  const enc = new TextEncoder()
  const chunks: Uint8Array[] = []
  const offsets: number[] = [0]
  let pos = 0

  const pushStr = (s: string) => {
    const b = enc.encode(s)
    chunks.push(b)
    pos += b.length
  }
  const pushBytes = (b: Uint8Array) => {
    chunks.push(b)
    pos += b.length
  }

  pushStr('%PDF-1.4\n%\xFF\xFF\xFF\xFF\n')

  offsets.push(pos)
  pushStr('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n')

  const pageIds = pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ')
  offsets.push(pos)
  pushStr(`2 0 obj\n<< /Type /Pages /Kids [${pageIds}] /Count ${pages.length} >>\nendobj\n`)

  pages.forEach((p, i) => {
    const pageObjId = 3 + i * 3
    const imgObjId = 4 + i * 3
    const contentObjId = 5 + i * 3
    const drawH = Math.round((p.pxH / p.pxW) * A4_W * 100) / 100
    const drawY = Math.max(0, A4_H - drawH)

    offsets.push(pos)
    pushStr(
      `${pageObjId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4_W} ${A4_H}] /Resources << /XObject << /Im0 ${imgObjId} 0 R >> >> /Contents ${contentObjId} 0 R >>\nendobj\n`,
    )

    offsets.push(pos)
    pushStr(
      `${imgObjId} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${p.pxW} /Height ${p.pxH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpegBytes.length} >>\nstream\n`,
    )
    pushBytes(p.jpegBytes)
    pushStr('\nendstream\nendobj\n')

    const content = `q ${A4_W} 0 0 ${drawH} 0 ${drawY} cm /Im0 Do Q\n`
    offsets.push(pos)
    pushStr(`${contentObjId} 0 obj\n<< /Length ${content.length} >>\nstream\n${content}endstream\nendobj\n`)
  })

  const xrefPos = pos
  pushStr(`xref\n0 ${offsets.length}\n0000000000 65535 f \n`)
  for (let i = 1; i < offsets.length; i++) {
    pushStr(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`)
  }
  pushStr(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`)

  const pdf = new Uint8Array(pos)
  let writeAt = 0
  for (const c of chunks) {
    pdf.set(c, writeAt)
    writeAt += c.length
  }
  return pdf
}

/** Returns only the receipt mobile number saved in DB Site Settings (no hardcoded or fallback phone). */
export function receiptDisplayPhone(b: { receiptPhone?: string }): string {
  const raw = b.receiptPhone?.trim() || ''
  if (!raw) return ''
  const digits = raw.replace(/\D/g, '')
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2)
  return raw
}

/** Triggers a browser download for a generated PDF File. */
export function downloadPdfFile(file: File): void {
  const url = URL.createObjectURL(file)
  const a = document.createElement('a')
  a.href = url
  a.download = file.name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
}

/** Renders one receipt onto one or more A4 JPEG page slices. */
async function renderReceiptPages(
  order: ReceiptOrder,
  biz: PdfBusiness,
  lang: Lang = 'en',
  preloadedLogo?: HTMLImageElement | null,
): Promise<PageImage[]> {
  const tr = TRANSLATIONS[lang] ?? TRANSLATIONS.en
  const businessName = biz.businessName?.trim() || 'Raut Traders'
  const displayPhone = biz.businessPhone?.trim() || ''
  const W = 840
  const pageSliceH = Math.floor((A4_H / A4_W) * W)
  const frameX = 40
  const frameW = W - frameX * 2 // 760
  const pagePadY = 34
  const font = "'Nunito', 'Noto Sans', system-ui, -apple-system, sans-serif"

  const measureCanvas = document.createElement('canvas')
  const mctx = measureCanvas.getContext('2d')!

  const logo = preloadedLogo === undefined ? await loadImage(logoUrl) : preloadedLogo
  const logoH = 72
  const logoW = logo ? Math.round((logo.width / logo.height) * logoH) : 0
  const bizTextX = logo ? frameX + 18 + logoW + 18 : frameX + 18
  const bizMaxTextW = frameX + frameW - 18 - bizTextX

  mctx.font = `500 15px ${font}`
  const headerAddressLines = biz.businessAddress ? wrapText(mctx, biz.businessAddress, bizMaxTextW) : []
  const bizTextH = 34 + headerAddressLines.length * 20 + (displayPhone ? 22 : 0)
  const bizHeaderH = Math.max(logo ? 98 : 66, bizTextH + 28)

  const headingY = pagePadY + 22
  const frameTop = pagePadY + 38
  const billingTop = frameTop + bizHeaderH
  const billingColW = Math.round(frameW / 2)
  const billingSubHdrH = 32

  const isPending = order.status === 'pending'
  const fmtDate = new Date(order.createdAt).toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })

  type AlignedEntry = { label: string; valueLines: string[]; bold?: boolean }
  const buildAlignedBlock = (
    pairs: { label: string; value: string; bold?: boolean }[],
    colLeftX: number,
    colWidth: number,
  ) => {
    mctx.font = `500 15px ${font}`
    const maxLabelW = pairs.reduce((m, p) => Math.max(m, mctx.measureText(p.label).width), 0)
    const labelX = colLeftX + 14
    const colonX = labelX + maxLabelW + 10
    const valX = colonX + 12
    const valMaxW = Math.max(70, colLeftX + colWidth - 14 - valX)
    const entries: AlignedEntry[] = pairs.map((p) => {
      mctx.font = `${p.bold ? 700 : 600} 15px ${font}`
      const wrapped = wrapText(mctx, p.value, valMaxW)
      return { label: p.label, valueLines: wrapped.length ? wrapped : [''], bold: p.bold }
    })
    const totalLines = entries.reduce((s, e) => s + e.valueLines.length, 0)
    return { labelX, colonX, valX, entries, totalLines }
  }

  const leftPairs: { label: string; value: string; bold?: boolean }[] = [
    ...(order.customer?.name ? [{ label: tr.billCustomerName, value: order.customer.name.toUpperCase(), bold: true }] : []),
    ...(order.customer?.shopName ? [{ label: tr.billShopName, value: order.customer.shopName }] : []),
    ...(order.customer?.phone ? [{ label: tr.billPhoneNo, value: order.customer.phone }] : []),
    ...(order.customer?.email ? [{ label: tr.customerEmail, value: order.customer.email }] : []),
  ]
  const rightPairs: { label: string; value: string; bold?: boolean }[] = [
    { label: tr.invoiceNo, value: order.id, bold: true },
    { label: tr.dateTime, value: fmtDate },
    { label: tr.status, value: isPending ? tr.awaitingConfirmation : tr.confirmed },
  ]

  const leftBlock = buildAlignedBlock(leftPairs, frameX, billingColW)
  const rightBlock = buildAlignedBlock(rightPairs, frameX + billingColW, frameW - billingColW)

  const billingBodyH = Math.max(
    Math.max(1, leftBlock.totalLines) * 22 + 20,
    Math.max(1, rightBlock.totalLines) * 22 + 20,
    56,
  )
  const firstTableTop = billingTop + billingSubHdrH + billingBodyH

  // 6 columns totaling frameW = 760: [6%, 42%, 11%, 11%, 15%, 15%]
  const colW = [46, 319, 84, 84, 114, 113] as const
  const colX = [
    frameX,
    frameX + colW[0],
    frameX + colW[0] + colW[1],
    frameX + colW[0] + colW[1] + colW[2],
    frameX + colW[0] + colW[1] + colW[2] + colW[3],
    frameX + colW[0] + colW[1] + colW[2] + colW[3] + colW[4],
  ] as const

  mctx.font = `600 15px ${font}`
  const itemRows = order.items.map((item) => {
    const nameLines = wrapText(mctx, item.name, colW[1] - 18)
    const rowH = Math.max(36, nameLines.length * 20 + (item.company ? 18 : 0) + 14)
    return { item, nameLines, rowH }
  })

  const tableHeaderH = 38
  let curY = firstTableTop + tableHeaderH
  const headerPlacements: number[] = [firstTableTop]
  const rowPlacements: { idx: number; y: number }[] = []

  const pageBottomOf = (yPos: number) => (Math.floor(yPos / pageSliceH) + 1) * pageSliceH - pagePadY
  const nextPageTopOf = (yPos: number) => (Math.floor(yPos / pageSliceH) + 1) * pageSliceH + pagePadY

  itemRows.forEach((row, idx) => {
    if (curY + row.rowH > pageBottomOf(curY)) {
      curY = nextPageTopOf(curY)
      headerPlacements.push(curY)
      curY += tableHeaderH
    }
    rowPlacements.push({ idx, y: curY })
    curY += row.rowH
  })

  const totalRowH = 36
  if (curY + totalRowH > pageBottomOf(curY)) {
    curY = nextPageTopOf(curY)
  }
  const totalRowY = curY
  curY += totalRowH

  // Measure summary + footer block and keep them together on one page when feasible
  const leftSummaryW = colX[3] - frameX - 28
  mctx.font = `500 14px ${font}`
  const waNoteLines = wrapText(mctx, tr.receiptWaNote, leftSummaryW)
  const leftSummaryH = 26 + 22 + waNoteLines.length * 19 + 20
  const rightSummaryH = 34 + 34 + 38 + 68
  const summaryH = Math.max(leftSummaryH, rightSummaryH)

  const footerH = 44

  let summaryTop = curY
  if (summaryTop + summaryH + footerH > pageBottomOf(summaryTop)) {
    if (summaryH + footerH < pageSliceH - pagePadY * 2) {
      summaryTop = nextPageTopOf(summaryTop)
    }
  }
  const footerTop = summaryTop + summaryH
  const totalH = Math.max(pageSliceH, Math.ceil((footerTop + footerH + pagePadY) / pageSliceH) * pageSliceH)

  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = totalH
  const ctx = canvas.getContext('2d')!

  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, W, totalH)

  // A. Centered Document Heading
  ctx.fillStyle = TEXT_PRIMARY
  ctx.font = `700 22px ${font}`
  ctx.textAlign = 'center'
  ctx.fillText(tr.invoiceHeading.toUpperCase(), W / 2, headingY)
  ctx.textAlign = 'left'

  // B. Business Header
  drawRectBorder(ctx, frameX, frameTop, frameW, bizHeaderH)
  if (logo) {
    const grayLogo = toGrayscaleCanvas(logo, logoW, logoH)
    const logoY = frameTop + Math.round((bizHeaderH - logoH) / 2)
    ctx.drawImage(grayLogo, frameX + 18, logoY)
  }

  let ty = frameTop + 42
  ctx.fillStyle = TEXT_PRIMARY
  drawFittedText(ctx, businessName.toUpperCase(), bizTextX, ty, bizMaxTextW, 800, 28, font, 'left')
  if (headerAddressLines.length) {
    ctx.fillStyle = TEXT_SECONDARY
    ctx.font = `500 15px ${font}`
    for (const ln of headerAddressLines) {
      ty += 20
      ctx.fillText(ln, bizTextX, ty)
    }
  }
  if (displayPhone) {
    ty += 22
    ctx.fillStyle = TEXT_PRIMARY
    ctx.font = `600 15px ${font}`
    ctx.fillText(`${tr.customerPhone}: ${displayPhone}`, bizTextX, ty)
  }

  // C. Bill To & Invoice Details
  const billingH = billingSubHdrH + billingBodyH
  drawRectBorder(ctx, frameX, billingTop, frameW, billingH)
  const billingMidX = frameX + billingColW
  drawVLine(ctx, billingMidX, billingTop, billingTop + billingH)

  ctx.fillStyle = HEADER_BG
  ctx.fillRect(frameX + 1, billingTop + 1, billingColW - 1, billingSubHdrH - 1)
  ctx.fillRect(billingMidX + 1, billingTop + 1, frameW - billingColW - 2, billingSubHdrH - 1)
  drawHLine(ctx, frameX, frameX + frameW, billingTop + billingSubHdrH)

  ctx.fillStyle = TEXT_PRIMARY
  ctx.font = `700 15px ${font}`
  ctx.fillText(`${tr.billTo}:`, frameX + 14, billingTop + 21)
  ctx.fillText(`${tr.invoiceDetails}:`, billingMidX + 14, billingTop + 21)

  const drawAlignedBlock = (block: typeof leftBlock, startY: number) => {
    let rowY = startY
    for (const entry of block.entries) {
      ctx.fillStyle = TEXT_SECONDARY
      ctx.font = `500 15px ${font}`
      ctx.fillText(entry.label, block.labelX, rowY)
      ctx.fillText(':', block.colonX, rowY)
      ctx.fillStyle = TEXT_PRIMARY
      ctx.font = `${entry.bold ? 700 : 600} 15px ${font}`
      for (const ln of entry.valueLines) {
        ctx.fillText(ln, block.valX, rowY)
        rowY += 22
      }
    }
  }

  const infoStartY = billingTop + billingSubHdrH + 24
  if (leftBlock.entries.length) {
    drawAlignedBlock(leftBlock, infoStartY)
  } else {
    ctx.fillStyle = TEXT_SECONDARY
    ctx.font = `500 15px ${font}`
    ctx.fillText('—', frameX + 14, infoStartY)
  }
  drawAlignedBlock(rightBlock, infoStartY)

  // D. Table Headers (repeated cleanly if items span multiple A4 pages)
  const drawTableHeaderAt = (hy: number) => {
    ctx.fillStyle = HEADER_BG
    ctx.fillRect(frameX, hy, frameW, tableHeaderH)
    drawRectBorder(ctx, frameX, hy, frameW, tableHeaderH)
    for (let c = 1; c < colX.length; c++) drawVLine(ctx, colX[c], hy, hy + tableHeaderH)

    ctx.fillStyle = TEXT_PRIMARY
    const headBaseY = hy + 24
    drawFittedText(ctx, '#', colX[0] + colW[0] / 2, headBaseY, colW[0] - 8, 700, 14, font, 'center')
    drawFittedText(ctx, tr.itemName, colX[1] + 10, headBaseY, colW[1] - 18, 700, 14, font, 'left')
    drawFittedText(ctx, tr.quantityLabel, colX[2] + colW[2] - 10, headBaseY, colW[2] - 14, 700, 14, font, 'right')
    drawFittedText(ctx, tr.unitLabel, colX[3] + colW[3] / 2, headBaseY, colW[3] - 12, 700, 14, font, 'center')
    drawFittedText(ctx, `${tr.pricePerUnit} (₹)`, colX[4] + colW[4] - 10, headBaseY, colW[4] - 14, 700, 14, font, 'right')
    drawFittedText(ctx, `${tr.amount} (₹)`, colX[5] + colW[5] - 10, headBaseY, colW[5] - 14, 700, 14, font, 'right')
  }

  for (const hy of headerPlacements) drawTableHeaderAt(hy)

  // Items rows
  rowPlacements.forEach(({ idx, y: ry }) => {
    const row = itemRows[idx]
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(frameX, ry, frameW, row.rowH)
    drawRectBorder(ctx, frameX, ry, frameW, row.rowH)
    for (let c = 1; c < colX.length; c++) drawVLine(ctx, colX[c], ry, ry + row.rowH)

    const baseLineY = ry + 23
    ctx.fillStyle = TEXT_SECONDARY
    ctx.font = `500 15px ${font}`
    ctx.textAlign = 'center'
    ctx.fillText(String(idx + 1), colX[0] + colW[0] / 2, baseLineY)
    ctx.textAlign = 'left'

    let lineY = baseLineY
    ctx.fillStyle = TEXT_PRIMARY
    ctx.font = `600 15px ${font}`
    for (const ln of row.nameLines) {
      ctx.fillText(ln, colX[1] + 10, lineY)
      lineY += 20
    }
    if (row.item.company) {
      ctx.fillStyle = TEXT_SECONDARY
      ctx.font = `500 13px ${font}`
      ctx.fillText(row.item.company, colX[1] + 10, lineY)
    }

    ctx.fillStyle = TEXT_PRIMARY
    ctx.font = `500 15px ${font}`
    ctx.textAlign = 'right'
    ctx.fillText(String(row.item.qty), colX[2] + colW[2] - 10, baseLineY)

    ctx.fillStyle = TEXT_SECONDARY
    ctx.textAlign = 'center'
    const unitText = row.item.size && row.item.size !== '0' ? row.item.size : '-'
    drawFittedText(ctx, unitText, colX[3] + colW[3] / 2, baseLineY, colW[3] - 10, 500, 14, font, 'center')

    ctx.fillStyle = TEXT_PRIMARY
    ctx.font = `500 15px ${font}`
    ctx.textAlign = 'right'
    ctx.fillText(formatINRExact(row.item.price), colX[4] + colW[4] - 10, baseLineY)

    ctx.font = `600 15px ${font}`
    ctx.fillText(formatINRExact((toPaise(row.item.price) * row.item.qty) / 100), colX[5] + colW[5] - 10, baseLineY)
    ctx.textAlign = 'left'
  })

  // E. Items Total Row
  const { subtotal, roundOffPaise, total: payableTotal } = calcBillTotals(order.items)
  const totalUnits = order.items.reduce((s, i) => s + i.qty, 0)

  ctx.fillStyle = SUBTLE_BG
  ctx.fillRect(frameX, totalRowY, frameW, totalRowH)
  drawRectBorder(ctx, frameX, totalRowY, frameW, totalRowH)
  for (let c = 1; c < colX.length; c++) drawVLine(ctx, colX[c], totalRowY, totalRowY + totalRowH)

  ctx.fillStyle = TEXT_PRIMARY
  ctx.font = `700 15px ${font}`
  ctx.fillText(tr.total, colX[1] + 10, totalRowY + 23)
  ctx.textAlign = 'right'
  ctx.fillText(String(totalUnits), colX[2] + colW[2] - 10, totalRowY + 23)
  ctx.fillText(formatINRExact(subtotal), colX[5] + colW[5] - 10, totalRowY + 23)
  ctx.textAlign = 'left'

  // F. Billing Summary
  const summarySplitX = colX[3]
  const rightSumW = frameX + frameW - summarySplitX
  drawRectBorder(ctx, frameX, summaryTop, frameW, summaryH)
  drawVLine(ctx, summarySplitX, summaryTop, summaryTop + summaryH)

  ctx.fillStyle = TEXT_PRIMARY
  ctx.font = `700 15px ${font}`
  ctx.fillText(`${tr.delivery}:`, frameX + 14, summaryTop + 26)
  ctx.fillStyle = TEXT_SECONDARY
  ctx.font = `500 15px ${font}`
  ctx.fillText(tr.agreedOnWa, frameX + 14, summaryTop + 48)
  let noteY = summaryTop + 74
  ctx.font = `500 14px ${font}`
  for (const ln of waNoteLines) {
    ctx.fillText(ln, frameX + 14, noteY)
    noteY += 19
  }

  // Right summary rows
  const row1Y = summaryTop
  const row2Y = summaryTop + 34
  const row3Y = row2Y + 34
  const totalHRow = 38
  const row4Y = row3Y + totalHRow

  ctx.fillStyle = TEXT_SECONDARY
  ctx.font = `500 15px ${font}`
  ctx.fillText(tr.subTotalLabel, summarySplitX + 14, row1Y + 22)
  ctx.fillStyle = TEXT_PRIMARY
  ctx.font = `600 15px ${font}`
  ctx.textAlign = 'right'
  ctx.fillText(formatINRExact(subtotal), frameX + frameW - 14, row1Y + 22)
  ctx.textAlign = 'left'
  drawHLine(ctx, summarySplitX, frameX + frameW, row2Y, LIGHT_DIVIDER)

  ctx.fillStyle = TEXT_SECONDARY
  ctx.font = `500 15px ${font}`
  ctx.fillText(tr.roundOff, summarySplitX + 14, row2Y + 22)
  ctx.fillStyle = TEXT_PRIMARY
  ctx.font = `600 15px ${font}`
  ctx.textAlign = 'right'
  ctx.fillText(formatRoundOff(roundOffPaise), frameX + frameW - 14, row2Y + 22)
  ctx.textAlign = 'left'
  drawHLine(ctx, summarySplitX, frameX + frameW, row3Y, LIGHT_DIVIDER)

  ctx.fillStyle = HEADER_BG
  ctx.fillRect(summarySplitX + 1, row3Y + 1, rightSumW - 2, totalHRow - 1)
  ctx.fillStyle = TEXT_PRIMARY
  ctx.font = `700 17px ${font}`
  ctx.fillText(tr.total, summarySplitX + 14, row3Y + Math.round(totalHRow / 2) + 6)
  ctx.font = `800 19px ${font}`
  ctx.textAlign = 'right'
  ctx.fillText(formatINR(payableTotal), frameX + frameW - 14, row3Y + Math.round(totalHRow / 2) + 6)
  ctx.textAlign = 'left'
  drawHLine(ctx, summarySplitX, frameX + frameW, row4Y, BORDER)

  // Authorized Signatory block (clean solid black line for physical signature on printed/xerox copy)
  const signCenterX = summarySplitX + Math.round(rightSumW / 2)
  const signLineHalf = 92
  const signLineY = summaryTop + summaryH - 26
  ctx.save()
  ctx.strokeStyle = TEXT_PRIMARY
  ctx.lineWidth = 1.2
  ctx.beginPath()
  ctx.moveTo(signCenterX - signLineHalf, signLineY)
  ctx.lineTo(signCenterX + signLineHalf, signLineY)
  ctx.stroke()
  ctx.restore()

  ctx.fillStyle = TEXT_SECONDARY
  ctx.font = `600 13px ${font}`
  ctx.textAlign = 'center'
  ctx.fillText(tr.authorizedSign, signCenterX, summaryTop + summaryH - 9)
  ctx.textAlign = 'left'

  // G. Formal Footer
  drawRectBorder(ctx, frameX, footerTop, frameW, footerH)
  ctx.textAlign = 'center'
  ctx.fillStyle = TEXT_PRIMARY
  ctx.font = `700 15px ${font}`
  ctx.fillText(tr.receiptThanks, W / 2, footerTop + 27)
  ctx.textAlign = 'left'

  // Slice rendered canvas into A4 JPEG pages
  const pageCount = Math.max(1, Math.ceil(totalH / pageSliceH))
  const pages: PageImage[] = []
  for (let p = 0; p < pageCount; p++) {
    const srcY = p * pageSliceH
    const sliceH = Math.min(pageSliceH, totalH - srcY)
    const sliceCanvas = document.createElement('canvas')
    sliceCanvas.width = W
    sliceCanvas.height = sliceH
    const sctx = sliceCanvas.getContext('2d')!
    sctx.fillStyle = '#ffffff'
    sctx.fillRect(0, 0, W, sliceH)
    sctx.drawImage(canvas, 0, srcY, W, sliceH, 0, 0, W, sliceH)
    const dataUrl = sliceCanvas.toDataURL('image/jpeg', 0.92)
    pages.push({
      dataUrl,
      jpegBytes: base64ToBytes(dataUrl.split(',')[1]),
      pxW: W,
      pxH: sliceH,
      orderId: order.id,
    })
  }

  return pages
}

/** Generates a multi-page A4 PDF matching the formal invoice layout in OrderReceipt. */
export async function generateReceiptPdfFile(order: ReceiptOrder, biz: PdfBusiness, lang: Lang = 'en'): Promise<File> {
  const pages = await renderReceiptPages(order, biz, lang)
  const pdfBytes = buildMultiPageA4Pdf(pages)
  const blob = new Blob([pdfBytes.buffer as ArrayBuffer], { type: 'application/pdf' })
  return new File([blob], `Receipt-${order.id}.pdf`, { type: 'application/pdf' })
}

/** Builds a combined multi-page PDF plus A4 page preview images (one receipt per new page). */
export async function generateCombinedReceiptsPreview(
  orders: ReceiptOrder[],
  biz: PdfBusiness,
  lang: Lang = 'en',
): Promise<CombinedReceiptsPreview> {
  const logo = await loadImage(logoUrl)
  const allPages: PageImage[] = []
  for (const order of orders) {
    const pages = await renderReceiptPages(order, biz, lang, logo)
    allPages.push(...pages)
  }
  const pdfBytes = buildMultiPageA4Pdf(allPages)
  const blob = new Blob([pdfBytes.buffer as ArrayBuffer], { type: 'application/pdf' })
  const filename =
    orders.length === 1
      ? `Receipt-${orders[0].id}.pdf`
      : `Receipts-${orders.length}-orders-${new Date().toISOString().slice(0, 10)}.pdf`
  return {
    file: new File([blob], filename, { type: 'application/pdf' }),
    pages: allPages.map(({ dataUrl, pxW, pxH, orderId }) => ({ dataUrl, pxW, pxH, orderId })),
  }
}

/** Combines multiple selected receipts into one PDF, starting every receipt on a new A4 page. */
export async function generateCombinedReceiptsPdfFile(
  orders: ReceiptOrder[],
  biz: PdfBusiness,
  lang: Lang = 'en',
): Promise<File> {
  return (await generateCombinedReceiptsPreview(orders, biz, lang)).file
}
