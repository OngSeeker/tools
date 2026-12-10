// 码生成 + 绘制：QR 用 qrcode 库（小、快），其他码制按需加载 bwip-js
import QRCode from 'qrcode'

export const SYMBOLOGIES = [
  { value: 'qr', label: 'QR Code', hint: '最通用的二维码，微信 / 支付宝 / 相机都能扫' },
  { value: 'datamatrix', label: 'Data Matrix', hint: '小巧，常用于电子元件、药品追溯', bwip: 'datamatrix' },
  { value: 'pdf417', label: 'PDF417', hint: '长条形二维码，常见于证件、登机牌', bwip: 'pdf417' },
  { value: 'aztec', label: 'Aztec', hint: '不需要空白边，常见于火车票、机票', bwip: 'azteccode' },
  { value: 'code128', label: 'Code 128 条形码', hint: '一维条形码，支持字母数字（不支持中文）', bwip: 'code128', linear: true },
  { value: 'ean13', label: 'EAN-13 商品条码', hint: '12 或 13 位数字，商品包装上的条码', bwip: 'ean13', linear: true },
]
export const symOf = v => SYMBOLOGIES.find(s => s.value === v) || SYMBOLOGIES[0]

export const ECC = [
  { value: 'L', label: '7%' }, { value: 'M', label: '15%' }, { value: 'Q', label: '25%' }, { value: 'H', label: '30%' },
]

export const DEFAULTS = {
  sym: 'qr', ecc: 'Q', version: 0, mask: -1, margin: 2, size: 512,
  fg: '#111111', bg: '#ffffff', transparent: false,
  dot: 'square', eye: 'square', logo: '', logoSize: 22, caption: '',
}

export class CodeError extends Error {}

let bwipP = null
const bwip = () => (bwipP ||= import('bwip-js/browser').then(m => m.default))

const cache = new Map()

// 返回 { kind: 'matrix', w, h, on(x,y), version?, eyes } 或 { kind: 'bars', sbs, text }
export async function encode(text, o) {
  const key = JSON.stringify([text, o.sym, o.ecc, o.version, o.mask])
  if (cache.has(key)) return cache.get(key)
  const r = await encodeRaw(text, o)
  if (cache.size > 300) cache.clear()
  cache.set(key, r)
  return r
}

async function encodeRaw(text, o) {
  if (!text) throw new CodeError('内容为空')
  const sym = symOf(o.sym)
  if (sym.value === 'qr') {
    let q
    try {
      q = QRCode.create(text, {
        errorCorrectionLevel: o.ecc,
        version: o.version || undefined,
        maskPattern: o.mask >= 0 ? o.mask : undefined,
      })
    } catch (e) {
      if (o.version) {
        let need = 0
        try { need = QRCode.create(text, { errorCorrectionLevel: o.ecc }).version } catch { /* 太长 */ }
        throw new CodeError(need ? `内容太多，版本 ${o.version} 放不下，至少需要版本 ${need}（或降低容错率）` : '内容太多，QR 码放不下')
      }
      throw new CodeError(/too big|Too big|amount of data/i.test(e.message) ? '内容太多，QR 码最多约 2900 个字节（容错率越低能放越多）' : e.message)
    }
    const n = q.modules.size, d = q.modules.data
    return { kind: 'matrix', w: n, h: n, on: (x, y) => d[y * n + x] === 1, version: q.version, mask: q.maskPattern, eyes: true }
  }
  if (sym.value === 'code128' && /[^\x20-\x7e]/.test(text)) throw new CodeError('Code 128 只支持英文、数字和常见符号，不支持中文和换行')
  const bw = await bwip()
  let raw
  try {
    raw = bw.raw(sym.bwip, text, sym.value === 'ean13' ? { includetext: false } : {})
  } catch (e) {
    throw new CodeError(bwipMsg(sym, e))
  }
  const r = raw[0]
  if (sym.linear) return { kind: 'bars', sbs: r.sbs, text: sym.value === 'ean13' ? eanText(text) : text }
  const w = r.pixx, h = r.pixy, px = r.pixs
  return { kind: 'matrix', w, h, on: (x, y) => px[y * w + x] === 1, eyes: false }
}

function bwipMsg(sym, e) {
  const m = String(e.message || e)
  if (sym.value === 'ean13') return 'EAN-13 需要 12 或 13 位数字（第 13 位是校验位，填错会报错）'
  if (/badCharacter|invalid/i.test(m) && sym.value === 'code128') return 'Code 128 只支持英文、数字和常见符号，不支持中文'
  if (/tooLong|too long|exceed|capacity/i.test(m)) return '内容太多，这种码制放不下'
  return m.replace(/^bwipp\.\w+#\d+:\s*/, '')
}

// EAN-13：补算校验位，用于显示在条码下方
function eanText(t) {
  const d = t.replace(/\D/g, '').slice(0, 12)
  if (d.length < 12) return t
  let s = 0
  for (let i = 0; i < 12; i++) s += (+d[i]) * (i % 2 ? 3 : 1)
  return d + ((10 - s % 10) % 10)
}

/* ---------------- 版面计算 ---------------- */
const CAP_FONT = '"PingFang SC","Microsoft YaHei",sans-serif'

// 计算画布尺寸：二维码为正方形（PDF417 等长条按比例），条形码固定 2:1；有底部文字时加高
export function layout(code, o, size = o.size) {
  if (code.kind === 'bars') {
    const mods = code.sbs.reduce((a, b) => a + b, 0)
    const quiet = 10, totalM = mods + quiet * 2
    const W = size, unit = W / totalM
    const barH = Math.round(W * 0.42), textH = Math.round(unit * 12)
    const capH = o.caption ? Math.round(W * 0.09) : 0
    return { W, H: Math.round(unit * 6) + barH + textH + capH + Math.round(unit * 4), unit, quiet, barH, textH, capH }
  }
  const m = o.sym === 'aztec' ? Math.min(o.margin, 1) : o.margin
  const cols = code.w + m * 2, rows = code.h + m * 2
  const W = size, cell = W / cols
  const capH = o.caption ? Math.round(W * 0.12) : 0
  return { W, H: Math.round(rows * cell) + capH, cell, m, capH }
}

const imgCache = new Map()
export function loadImg(src) {
  if (!src) return Promise.resolve(null)
  if (imgCache.has(src)) return imgCache.get(src)
  const p = new Promise(res => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src })
  imgCache.set(src, p)
  return p
}

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath()
  ctx.roundRect ? ctx.roundRect(x, y, w, h, r) : ctx.rect(x, y, w, h)
}

// QR 三个定位角（码眼）的位置
const isEye = (code, x, y) => code.eyes && ((x < 7 && y < 7) || (x >= code.w - 7 && y < 7) || (x < 7 && y >= code.h - 7))

/* ---------------- Canvas 绘制 ---------------- */
export async function draw(canvas, code, o, size = o.size) {
  const L = layout(code, o, size)
  canvas.width = L.W; canvas.height = L.H
  const ctx = canvas.getContext('2d')
  ctx.clearRect(0, 0, L.W, L.H)
  if (!o.transparent) { ctx.fillStyle = o.bg; ctx.fillRect(0, 0, L.W, L.H) }
  ctx.fillStyle = o.fg

  if (code.kind === 'bars') {
    let x = L.quiet * L.unit
    const y = L.unit * 6
    code.sbs.forEach((wd, i) => {
      if (i % 2 === 0) ctx.fillRect(Math.round(x), y, Math.round(x + wd * L.unit) - Math.round(x), L.barH)
      x += wd * L.unit
    })
    ctx.font = `${Math.round(L.textH * 0.8)}px ui-monospace, Menlo, Consolas, monospace`
    ctx.textAlign = 'center'; ctx.textBaseline = 'top'
    ctx.fillText(code.text, L.W / 2, y + L.barH + L.unit * 2, L.W - 2 * L.quiet * L.unit)
    if (o.caption) captionText(ctx, o.caption, L, L.H - L.capH - L.unit * 2)
    return L
  }

  const { cell, m } = L
  const pos = i => Math.round((i + m) * cell)
  for (let y = 0; y < code.h; y++) {
    for (let x = 0; x < code.w; x++) {
      if (!code.on(x, y) || isEye(code, x, y)) continue
      const x0 = pos(x), y0 = pos(y), w = pos(x + 1) - x0, h = pos(y + 1) - y0
      if (o.dot === 'round') { ctx.beginPath(); ctx.arc(x0 + w / 2, y0 + h / 2, Math.min(w, h) * 0.46, 0, Math.PI * 2); ctx.fill() }
      else if (o.dot === 'rounded') { rr(ctx, x0, y0, w, h, Math.min(w, h) * 0.32); ctx.fill() }
      else ctx.fillRect(x0, y0, w, h)
    }
  }
  if (code.eyes) for (const [ex, ey] of [[0, 0], [code.w - 7, 0], [0, code.h - 7]]) drawEye(ctx, pos(ex), pos(ey), pos(ex + 7) - pos(ex), o)

  if (o.logo) {
    const img = await loadImg(o.logo)
    if (img) {
      const area = (code.h + 2 * m) * cell
      const s = area * o.logoSize / 100, pad = s * 0.1
      const cx = L.W / 2, cy = area / 2
      ctx.fillStyle = o.transparent ? '#ffffff' : o.bg
      rr(ctx, cx - s / 2 - pad, cy - s / 2 - pad, s + pad * 2, s + pad * 2, pad * 1.5); ctx.fill()
      const k = Math.min(s / img.naturalWidth, s / img.naturalHeight)
      const iw = img.naturalWidth * k, ih = img.naturalHeight * k
      ctx.save(); rr(ctx, cx - iw / 2, cy - ih / 2, iw, ih, pad); ctx.clip()
      ctx.drawImage(img, cx - iw / 2, cy - ih / 2, iw, ih)
      ctx.restore()
    }
  }
  if (o.caption) { ctx.fillStyle = o.fg; captionText(ctx, o.caption, L, L.H - L.capH - Math.max(0, cell * (m - 1)) * 0.5) }
  return L
}

function drawEye(ctx, x, y, s, o) {
  const c = s / 7
  ctx.fillStyle = o.fg
  if (o.eye === 'circle') {
    ctx.beginPath(); ctx.arc(x + s / 2, y + s / 2, s / 2, 0, Math.PI * 2); ctx.arc(x + s / 2, y + s / 2, s / 2 - c, 0, Math.PI * 2, true); ctx.fill()
    ctx.beginPath(); ctx.arc(x + s / 2, y + s / 2, c * 1.5, 0, Math.PI * 2); ctx.fill()
    return
  }
  const r1 = o.eye === 'rounded' ? c * 2 : 0, r2 = o.eye === 'rounded' ? c * 1.2 : 0, r3 = o.eye === 'rounded' ? c * 0.8 : 0
  ctx.beginPath()
  ctx.roundRect ? (ctx.roundRect(x, y, s, s, r1), ctx.roundRect(x + c, y + c, s - 2 * c, s - 2 * c, r2)) : (ctx.rect(x, y, s, s), ctx.rect(x + c, y + c, s - 2 * c, s - 2 * c))
  ctx.fill('evenodd')
  rr(ctx, x + 2 * c, y + 2 * c, 3 * c, 3 * c, r3); ctx.fill()
}

function captionText(ctx, text, L, top) {
  ctx.font = `${Math.round(L.capH * 0.55)}px ${CAP_FONT}`
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
  ctx.fillText(text, L.W / 2, top + L.capH / 2, L.W * 0.92)
}

/* ---------------- SVG ---------------- */
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
const f = n => +n.toFixed(2)

export function toSvg(code, o, size = o.size) {
  const L = layout(code, o, size)
  const out = [`<svg xmlns="http://www.w3.org/2000/svg" width="${L.W}" height="${L.H}" viewBox="0 0 ${L.W} ${L.H}">`]
  if (!o.transparent) out.push(`<rect width="100%" height="100%" fill="${o.bg}"/>`)
  if (code.kind === 'bars') {
    let x = L.quiet * L.unit, d = ''
    const y = L.unit * 6
    code.sbs.forEach((wd, i) => { if (i % 2 === 0) d += `M${f(x)} ${f(y)}h${f(wd * L.unit)}v${L.barH}h${f(-wd * L.unit)}z`; x += wd * L.unit })
    out.push(`<path d="${d}" fill="${o.fg}"/>`)
    out.push(`<text x="${L.W / 2}" y="${f(y + L.barH + L.unit * 2 + L.textH * 0.4)}" font-family="monospace" font-size="${Math.round(L.textH * 0.8)}" text-anchor="middle" dominant-baseline="middle" fill="${o.fg}">${esc(code.text)}</text>`)
    if (o.caption) out.push(capSvg(o, L, L.H - L.capH - L.unit * 2))
    return out.join('') + '</svg>'
  }
  const { cell, m } = L
  let d = ''
  const rects = []
  for (let y = 0; y < code.h; y++) for (let x = 0; x < code.w; x++) {
    if (!code.on(x, y) || isEye(code, x, y)) continue
    const x0 = (x + m) * cell, y0 = (y + m) * cell
    if (o.dot === 'round') { const r = cell * 0.46; d += `M${f(x0 + cell / 2 - r)} ${f(y0 + cell / 2)}a${f(r)} ${f(r)} 0 1 0 ${f(2 * r)} 0a${f(r)} ${f(r)} 0 1 0 ${f(-2 * r)} 0z` }
    else if (o.dot === 'rounded') rects.push(`<rect x="${f(x0)}" y="${f(y0)}" width="${f(cell)}" height="${f(cell)}" rx="${f(cell * 0.32)}"/>`)
    else d += `M${f(x0)} ${f(y0)}h${f(cell)}v${f(cell)}h${f(-cell)}z`
  }
  out.push(rects.length ? `<g fill="${o.fg}">${rects.join('')}</g>` : `<path d="${d}" fill="${o.fg}"/>`)
  if (code.eyes) for (const [ex, ey] of [[0, 0], [code.w - 7, 0], [0, code.h - 7]]) {
    const x = (ex + m) * cell, y = (ey + m) * cell, s = 7 * cell, c = cell
    if (o.eye === 'circle') {
      out.push(`<circle cx="${f(x + s / 2)}" cy="${f(y + s / 2)}" r="${f(s / 2 - c / 2)}" fill="none" stroke="${o.fg}" stroke-width="${f(c)}"/><circle cx="${f(x + s / 2)}" cy="${f(y + s / 2)}" r="${f(c * 1.5)}" fill="${o.fg}"/>`)
    } else {
      const r = o.eye === 'rounded'
      out.push(`<rect x="${f(x + c / 2)}" y="${f(y + c / 2)}" width="${f(s - c)}" height="${f(s - c)}" rx="${r ? f(c * 1.5) : 0}" fill="none" stroke="${o.fg}" stroke-width="${f(c)}"/><rect x="${f(x + 2 * c)}" y="${f(y + 2 * c)}" width="${f(3 * c)}" height="${f(3 * c)}" rx="${r ? f(c * 0.8) : 0}" fill="${o.fg}"/>`)
    }
  }
  if (o.logo) {
    const area = (code.h + 2 * m) * cell, s = area * o.logoSize / 100, pad = s * 0.1
    const cx = L.W / 2, cy = area / 2
    out.push(`<rect x="${f(cx - s / 2 - pad)}" y="${f(cy - s / 2 - pad)}" width="${f(s + 2 * pad)}" height="${f(s + 2 * pad)}" rx="${f(pad * 1.5)}" fill="${o.transparent ? '#ffffff' : o.bg}"/>`)
    out.push(`<image x="${f(cx - s / 2)}" y="${f(cy - s / 2)}" width="${f(s)}" height="${f(s)}" preserveAspectRatio="xMidYMid meet" href="${o.logo}"/>`)
  }
  if (o.caption) out.push(capSvg(o, L, L.H - L.capH - Math.max(0, cell * (m - 1)) * 0.5))
  return out.join('') + '</svg>'
}

const capSvg = (o, L, top) => `<text x="${L.W / 2}" y="${f(top + L.capH / 2)}" font-family='${CAP_FONT}' font-size="${Math.round(L.capH * 0.55)}" text-anchor="middle" dominant-baseline="middle" fill="${o.fg}">${esc(o.caption)}</text>`

// 生成 PNG Blob
export async function toPng(code, o, size = o.size) {
  const c = document.createElement('canvas')
  await draw(c, code, o, size)
  return new Promise(r => c.toBlob(r, 'image/png'))
}
