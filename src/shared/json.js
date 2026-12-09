// 无损 JSON 解析：自己写的递归下降解析器
// - 数字保留原文，12345678901234567890 这类大整数不会丢精度
// - 出错时给出行号、列号和上下文
// - 产出树节点，供树形视图、搜索、路径复制使用
//
// 节点：{ id, t: 'obj'|'arr'|'str'|'num'|'bool'|'null', k: 键名(string)|下标(number)|null, v: 原始值文本/解码后字符串, c: 子节点[], p: 父节点, d: 深度 }

export class JsonError extends Error {
  constructor(msg, pos, src) {
    const before = src.slice(0, pos), line = before.split('\n').length, col = pos - before.lastIndexOf('\n')
    super(`第 ${line} 行第 ${col} 列：${msg}`)
    this.pos = pos; this.line = line; this.col = col
    const ls = src.lastIndexOf('\n', pos - 1) + 1, le = src.indexOf('\n', pos)
    const lineText = src.slice(ls, le < 0 ? src.length : le)
    const from = Math.max(0, col - 1 - 40)
    this.snippet = lineText.slice(from, from + 80)
    this.caret = col - 1 - from
  }
}

const NUM = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y

export function parseJson(src) {
  src = String(src)
  let i = src.charCodeAt(0) === 0xFEFF ? 1 : 0, id = 0, count = 0, maxDepth = 0
  const n = src.length
  const fail = (msg, at = i) => { throw new JsonError(msg, at, src) }
  const ws = () => { while (i < n) { const c = src.charCodeAt(i); if (c === 32 || c === 10 || c === 13 || c === 9) i++; else break } }
  const desc = c => c === undefined ? '意外的结尾' : `意外的字符 ${JSON.stringify(c)}`

  function str() {
    const s = i++
    while (i < n) {
      const c = src.charCodeAt(i)
      if (c === 34) { i++; try { return JSON.parse(src.slice(s, i)) } catch { fail('字符串里有非法转义', s) } }
      if (c === 92) { i += 2; continue }
      if (c < 32) fail('字符串里不能有未转义的控制字符（如换行）')
      i++
    }
    fail('字符串没有闭合', s)
  }

  function val(k, p, d) {
    ws()
    const node = { id: id++, t: '', k, v: null, c: null, p, d }
    count++
    if (d > maxDepth) maxDepth = d
    const c = src[i]
    if (c === '{') {
      node.t = 'obj'; node.c = []; i++; ws()
      if (src[i] === '}') { i++; return node }
      for (;;) {
        ws()
        if (src[i] !== '"') fail(src[i] === '}' ? '对象末尾多了逗号' : src[i] === "'" ? '键名要用双引号' : '这里应该是带双引号的键名')
        const key = str(); ws()
        if (src[i] !== ':') fail('键名后面应该是冒号 :')
        i++
        node.c.push(val(key, node, d + 1)); ws()
        if (src[i] === ',') { i++; continue }
        if (src[i] === '}') { i++; return node }
        fail(src[i] === undefined ? '对象没有闭合，缺少 }' : '这里应该是逗号 , 或 }')
      }
    }
    if (c === '[') {
      node.t = 'arr'; node.c = []; i++; ws()
      if (src[i] === ']') { i++; return node }
      for (let k2 = 0; ; k2++) {
        ws()
        if (src[i] === ']') fail('数组末尾多了逗号')
        node.c.push(val(k2, node, d + 1)); ws()
        if (src[i] === ',') { i++; continue }
        if (src[i] === ']') { i++; return node }
        fail(src[i] === undefined ? '数组没有闭合，缺少 ]' : '这里应该是逗号 , 或 ]')
      }
    }
    if (c === '"') { node.t = 'str'; node.v = str(); return node }
    if (c === "'") fail('字符串要用双引号')
    if (c === '-' || (c >= '0' && c <= '9')) {
      NUM.lastIndex = i
      const m = NUM.exec(src)
      if (!m) fail('数字格式不对')
      node.t = 'num'; node.v = m[0]; i += m[0].length; return node
    }
    for (const [w, t] of [['true', 'bool'], ['false', 'bool'], ['null', 'null']]) {
      if (src.startsWith(w, i)) { node.t = t; node.v = w; i += w.length; return node }
    }
    if (/[a-zA-Z_$]/.test(c || '')) fail('键名 / 字符串要用双引号，或者这不是 true / false / null')
    fail(desc(c))
  }

  ws()
  if (i >= n) fail('内容为空')
  const root = val(null, null, 0)
  ws()
  if (i < n) fail('JSON 结束后还有多余内容')
  return { root, count, depth: maxDepth }
}

/** 节点 → JSON 文本（数字按原文输出） */
export function stringify(node, indent = 2) {
  const out = []
  const pad = indent ? d => '\n' + ' '.repeat(indent * d) : () => ''
  const sep = indent ? ': ' : ':'
  ;(function w(x, d) {
    if (x.t === 'obj' || x.t === 'arr') {
      const [a, b] = x.t === 'obj' ? ['{', '}'] : ['[', ']']
      if (!x.c.length) { out.push(a + b); return }
      out.push(a)
      x.c.forEach((ch, i) => {
        out.push((i ? ',' : '') + pad(d + 1))
        if (x.t === 'obj') out.push(JSON.stringify(ch.k) + sep)
        w(ch, d + 1)
      })
      out.push(pad(d) + b)
    } else if (x.t === 'str') out.push(JSON.stringify(x.v))
    else out.push(x.v)
  })(node, 0)
  return out.join('')
}

/** 节点路径，如 $.data.items[0]["first-name"] */
export function pathOf(node) {
  const parts = []
  for (let x = node; x && x.p; x = x.p) {
    parts.unshift(typeof x.k === 'number' ? `[${x.k}]` : /^[A-Za-z_$][\w$]*$/.test(x.k) ? '.' + x.k : `[${JSON.stringify(x.k)}]`)
  }
  return '$' + parts.join('')
}

/** 节点值的展示文本（叶子） */
export const leafText = x => x.t === 'str' ? JSON.stringify(x.v) : x.v

/** 「去转义」：把被转义成字符串的 JSON 还原 */
export function unescapeJson(text) {
  const t = text.trim()
  try { const v = JSON.parse(t); if (typeof v === 'string') return v } catch { /* 不是 JSON 字符串字面量 */ }
  try { return JSON.parse('"' + t.replace(/^"|"$/g, '').replace(/\n/g, '\\n') + '"') } catch { /* 无法还原 */ }
  return null
}

const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** 美化 + 高亮 HTML。返回 { html, text } 或 { error } */
export function prettyJson(src) {
  let r
  try { r = parseJson(src) } catch (e) { return { error: e.message } }
  const text = stringify(r.root, 2)
  // 对美化后的文本做词法着色
  const html = text.replace(/("(?:[^"\\]|\\.)*")(\s*:)?|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|\b(true|false)\b|\b(null)\b|([{}[\],])/g,
    (m, s, colon, num, b, nul, p) => s ? `<span class="${colon ? 'k' : 's'}">${esc(s)}</span>${colon ? '<span class="p">' + colon + '</span>' : ''}`
      : num ? `<span class="d">${num}</span>` : b ? `<span class="b">${b}</span>` : nul ? `<span class="n">null</span>` : `<span class="p">${p}</span>`)
  return { html, text, ...r }
}
