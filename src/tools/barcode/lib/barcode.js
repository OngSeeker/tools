// 一维条码：bwip-js 负责编码和画条码（含 EAN/UPC 护栏线、OCR-B 字体），
// 中文说明文字和旋转由这里自己加，PNG 与 SVG 输出效果一致

let bwipP = null
export const bwip = () => (bwipP ||= import('bwip-js/browser').then(m => m.default))

export const SYMBOLOGIES = [
  { value: 'code128', label: 'Code 128', sample: 'ABC-12345', hint: '最通用：英文、数字、符号都行，物流 / 仓储 / 资产标签常用' },
  { value: 'code39', label: 'Code 39', sample: 'CODE39-01', hint: '大写字母、数字和 - . $ / + % 空格，工业和老系统常用', check: true },
  { value: 'code93', label: 'Code 93', sample: 'CODE93', hint: '比 Code 39 更紧凑，字符集相同' },
  { value: 'ean13', label: 'EAN-13', sample: '690123456789', hint: '商品条码：12 位数字，自动补校验位（也可填完整 13 位）', retail: true },
  { value: 'ean8', label: 'EAN-8', sample: '1234567', hint: '小包装商品：7 位数字，自动补校验位', retail: true },
  { value: 'upca', label: 'UPC-A', sample: '01234567890', hint: '北美商品条码：11 位数字，自动补校验位', retail: true },
  { value: 'upce', label: 'UPC-E', sample: '0123456', hint: 'UPC 压缩版：以 0 或 1 开头的 7 位数字', retail: true },
  { value: 'isbn', label: 'ISBN', sample: '978-7-111-12345-3', hint: '图书号：978 开头 13 位（可带横线），校验位需正确', retail: true },
  { value: 'itf14', label: 'ITF-14', sample: '1690123456789', hint: '外箱条码：13 位数字，自动补校验位' },
  { value: 'interleaved2of5', label: 'ITF 交叉 25', sample: '12345678', hint: '只能是数字；位数为奇数时会自动在前面补 0', check: true },
  { value: 'gs1-128', label: 'GS1-128', sample: '(01)06901234567892(17)261231(10)ABC123', hint: '带应用标识符的物流码，格式如 (01)商品码(17)有效期(10)批号' },
  { value: 'rationalizedCodabar', label: 'Codabar 库德巴', sample: 'A123456B', hint: '数字和 - $ : / . +，首尾是 A~D 起止符，图书馆 / 血库常用' },
  { value: 'msi', label: 'MSI', sample: '1234567', hint: '只能是数字，货架标签常用', check: true },
  { value: 'pharmacode', label: 'Pharmacode', sample: '1234', hint: '药品包装：3 ~ 131070 之间的整数' },
]
export const symOf = v => SYMBOLOGIES.find(s => s.value === v) || SYMBOLOGIES[0]

export const DEFAULTS = {
  sym: 'code128', scale: 3, height: 15, text: true, textsize: 10, check: false,
  pad: 10, fg: '#111111', bg: '#ffffff', transparent: false, rotate: 'N', caption: '', capsize: 14,
}

export class CodeError extends Error {}

const hex = c => c.replace('#', '').toUpperCase()

function bwipOpts(text, o) {
  const s = symOf(o.sym)
  const r = {
    bcid: s.value, text, scale: o.scale, height: o.height,
    includetext: !!o.text, textxalign: 'center', textsize: o.textsize,
    paddingwidth: o.pad, paddingheight: Math.round(o.pad / 2),
    barcolor: hex(o.fg), textcolor: hex(o.fg),
  }
  if (!o.transparent) r.backgroundcolor = hex(o.bg)
  if (s.retail && o.text) r.guardwhitespace = true // EAN/UPC 两侧的 < > 静区标记
  if (s.check && o.check) { r.includecheck = true; r.includecheckintext = true }
  if (s.value === 'code93') r.includecheck = true // Code 93 规范要求两位校验字符，bwip-js 默认不加
  if (s.value === 'pharmacode') r.includetext = false
  return r
}

// 把 bwip-js 的英文报错翻成人话
function errMsg(e, o) {
  const m = String(e?.message || e)
  const s = symOf(o.sym)
  const map = [
    [/badLength|badCheckDigit|BadCheckDigit|invalidLength/i, `${s.label} 位数不对或校验位错误。${s.hint}`],
    [/badCharacter|invalidCharacter|badchar|BadCharacter/i, `${s.label} 不支持里面的某些字符。${s.hint}`],
    [/oddLength|evenLength/i, `${s.label} 需要偶数位数字`],
    [/badAI|GS1/i, 'GS1 格式不对：应用标识符要写在括号里，如 (01)06901234567892'],
    [/outOfRange|badValue/i, `数值超出范围。${s.hint}`],
  ]
  for (const [re, t] of map) if (re.test(m)) return t
  return `${s.label}：${m.replace(/^bwipp?\.\w+#\d+:\s*/, '')}`
}

export function check(text, o) {
  if (!text) throw new CodeError('内容为空')
  if (/[^\x20-\x7e]/.test(text)) throw new CodeError('条码只能用英文、数字和符号（不支持中文和换行）。中文可以写在「说明文字」里')
}

// 画到 canvas，返回 canvas
export async function toCanvas(text, o, canvas = document.createElement('canvas')) {
  check(text, o)
  const bw = await bwip()
  const bar = document.createElement('canvas')
  try { bw.toCanvas(bar, bwipOpts(text, o)) } catch (e) { throw new CodeError(errMsg(e, o)) }

  const capH = o.caption ? Math.round(o.capsize * o.scale * 0.6 + o.scale * 6) : 0
  const W = bar.width, H = bar.height + capH
  const rot = o.rotate === 'R' || o.rotate === 'L'
  canvas.width = rot ? H : W
  canvas.height = rot ? W : H
  const ctx = canvas.getContext('2d')
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  ctx.save()
  if (o.rotate === 'R') { ctx.translate(H, 0); ctx.rotate(Math.PI / 2) }
  else if (o.rotate === 'L') { ctx.translate(0, W); ctx.rotate(-Math.PI / 2) }
  else if (o.rotate === 'I') { ctx.translate(W, H); ctx.rotate(Math.PI) }
  if (!o.transparent) { ctx.fillStyle = o.bg; ctx.fillRect(0, 0, W, H) }
  ctx.drawImage(bar, 0, 0)
  if (capH) {
    ctx.fillStyle = o.fg
    ctx.font = `${Math.round(o.capsize * o.scale * 0.6)}px "PingFang SC","Microsoft YaHei",sans-serif`
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
    ctx.fillText(o.caption, W / 2, bar.height + capH / 2 - o.scale, W * 0.95)
  }
  ctx.restore()
  return canvas
}

export async function toPng(text, o) {
  const c = await toCanvas(text, o)
  return new Promise(r => c.toBlob(r, 'image/png'))
}

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])

export async function toSvg(text, o) {
  check(text, o)
  const bw = await bwip()
  let svg
  try { svg = bw.toSVG(bwipOpts(text, o)) } catch (e) { throw new CodeError(errMsg(e, o)) }
  const m = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg)
  const W = +m[1], h = +m[2]
  const inner = svg.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '')
  const capH = o.caption ? Math.round(o.capsize * o.scale * 0.6 + o.scale * 6) : 0
  const H = h + capH
  const rot = o.rotate === 'R' || o.rotate === 'L'
  const OW = rot ? H : W, OH = rot ? W : H
  const tf = { N: '', R: `translate(${H} 0) rotate(90)`, L: `translate(0 ${W}) rotate(-90)`, I: `translate(${W} ${H}) rotate(180)` }[o.rotate] || ''
  const cap = capH ? `<text x="${W / 2}" y="${h + capH / 2 - o.scale}" font-family='"PingFang SC","Microsoft YaHei",sans-serif' font-size="${Math.round(o.capsize * o.scale * 0.6)}" text-anchor="middle" dominant-baseline="middle" fill="${o.fg}">${esc(o.caption)}</text>` : ''
  const bg = !o.transparent && capH ? `<rect width="${W}" height="${H}" fill="${o.bg}"/>` : ''
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${OW}" height="${OH}" viewBox="0 0 ${OW} ${OH}"><g transform="${tf}">${bg}${inner}${cap}</g></svg>`
}

// 批量序号：前缀 + 递增数字（可补零）+ 后缀
export function serials({ prefix = '', start = 1, count = 10, pad = 0, suffix = '' }) {
  const out = []
  const n = Math.max(1, Math.min(500, count | 0))
  for (let i = 0; i < n; i++) out.push(prefix + String((start | 0) + i).padStart(pad | 0, '0') + suffix)
  return out
}
