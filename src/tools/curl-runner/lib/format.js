// 响应内容格式化：JSON（保留大整数精度）/ XML / HTML / 图片 / 文本 / 二进制

export const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** 根据 Content-Type 与内容嗅探判断类型 */
export function detectKind(ct, bytes) {
  ct = (ct || '').toLowerCase()
  if (/^image\//.test(ct)) return 'image'
  if (/json|\+json/.test(ct)) return 'json'
  if (/html/.test(ct)) return 'html'
  if (/xml/.test(ct)) return 'xml'
  if (/^(audio|video)\/|octet-stream|zip|pdf|protobuf|font\//.test(ct)) return looksText(bytes) ? 'text' : 'binary'
  // 无类型 / text/plain：嗅探
  if (!looksText(bytes)) return isImage(bytes) ? 'image' : 'binary'
  const head = new TextDecoder().decode(bytes.subarray(0, 512)).trimStart()
  if (/^[[{]/.test(head)) return 'json'
  if (/^<!doctype html|^<html/i.test(head)) return 'html'
  if (/^<\?xml|^<[a-zA-Z]/.test(head)) return 'xml'
  return 'text'
}

function looksText(b) {
  const n = Math.min(b.length, 2048)
  let bad = 0
  for (let i = 0; i < n; i++) { const c = b[i]; if (c === 0) return false; if (c < 9 || (c > 13 && c < 32)) bad++ }
  return bad < n * 0.02
}
function isImage(b) {
  const h = [...b.subarray(0, 12)].map(x => x.toString(16).padStart(2, '0')).join('')
  return /^89504e47|^ffd8ff|^47494638|^52494646.{8}57454250|^424d|^0000000c6a5020/.test(h)
}

/**
 * JSON 美化 + 高亮。用自己的词法分析逐个 token 重排，数字按原文输出，
 * 所以 12345678901234567890 这种大整数不会被 JSON.parse 截断。
 * 返回 { html, text, error }
 */
export function prettyJson(src) {
  try { JSON.parse(src) } catch (e) { return { error: e.message } }
  const re = /"(?:[^"\\]|\\.)*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null|[{}[\],:]/g
  const toks = src.match(re) || []
  let html = '', text = '', ind = 0
  const nl = () => { const s = '\n' + '  '.repeat(ind); html += s; text += s }
  const out = (t, cls) => { text += t; html += cls ? `<span class="${cls}">${esc(t)}</span>` : esc(t) }
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i], next = toks[i + 1]
    if (t === '{' || t === '[') {
      out(t, 'p')
      const close = t === '{' ? '}' : ']'
      if (next === close) { out(close, 'p'); i++; continue }
      ind++; nl()
    } else if (t === '}' || t === ']') { ind--; nl(); out(t, 'p') }
    else if (t === ',') { out(',', 'p'); nl() }
    else if (t === ':') out(': ', 'p')
    else if (t[0] === '"') out(t, next === ':' ? 'k' : 's')
    else if (t === 'true' || t === 'false') out(t, 'b')
    else if (t === 'null') out(t, 'n')
    else out(t, 'd')
  }
  return { html, text }
}

/** XML 缩进 + 高亮 */
export function prettyXml(src) {
  const parts = src.replace(/>\s+</g, '><').trim().split(/(?=<)|(?<=>)/).filter(s => s.length)
  let ind = 0, text = ''
  for (const p of parts) {
    if (/^<\//.test(p)) ind = Math.max(0, ind - 1)
    const isTag = p[0] === '<'
    if (isTag || p.trim()) text += (text ? '\n' : '') + '  '.repeat(ind) + p.trim()
    if (isTag && !/^<\/|\/>$|^<\?|^<!/.test(p)) ind++
  }
  // 把「<a>文本</a>」合并回一行
  text = text.replace(/(<([\w:.-]+)[^>]*>)\n\s*([^<\n]+)\n\s*(<\/\2>)/g, '$1$3$4')
  return { text, html: highlightMarkup(text) }
}

/** HTML / XML 标签高亮（不重排） */
export function highlightMarkup(src) {
  return esc(src).replace(/(&lt;\/?)([\w:.-]+)((?:\s+[^&]*?)?)(\/?&gt;)/g, (m, a, name, attrs, b) =>
    `<span class="p">${a}</span><span class="k">${name}</span>` +
    attrs.replace(/([\w:.-]+)(=)("[^"]*"|'[^']*')/g, '<span class="d">$1</span>$2<span class="s">$3</span>') +
    `<span class="p">${b}</span>`)
    .replace(/(&lt;!--[\s\S]*?--&gt;)/g, '<span class="n">$1</span>')
}

/** 十六进制预览 */
export function hexDump(b, max = 4096) {
  const n = Math.min(b.length, max), lines = []
  for (let i = 0; i < n; i += 16) {
    const row = b.subarray(i, Math.min(i + 16, n))
    const hex = [...row].map(x => x.toString(16).padStart(2, '0')).join(' ')
    const asc = [...row].map(x => (x >= 32 && x < 127 ? String.fromCharCode(x) : '.')).join('')
    lines.push(i.toString(16).padStart(8, '0') + '  ' + hex.padEnd(48) + ' ' + asc)
  }
  if (b.length > max) lines.push(`… 仅显示前 ${max} 字节，共 ${b.length} 字节`)
  return lines.join('\n')
}

/** 按 charset 解码文本 */
export function decodeText(bytes, ct) {
  const m = /charset=([\w-]+)/i.exec(ct || '')
  try { return new TextDecoder(m ? m[1] : 'utf-8').decode(bytes) } catch { return new TextDecoder().decode(bytes) }
}
