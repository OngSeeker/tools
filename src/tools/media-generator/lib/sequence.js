// 批量序号：数字 / 字母（A…Z, AA…）/ 自定义列表

export const SEQ_MAX = 500

// 字母序号与整数互转（Excel 列名规则：A=1 … Z=26, AA=27）
export function alphaToNum(str) {
  const t = String(str || '').toUpperCase().replace(/[^A-Z]/g, '')
  if (!t) return 1
  let n = 0
  for (const ch of t) n = n * 26 + (ch.charCodeAt(0) - 64)
  return n
}
export function numToAlpha(n) {
  let s = ''
  while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26) }
  return s
}

const safeFile = t => t.replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 60) || 'x'

/**
 * b: { kind: 'num' | 'alpha' | 'list', start, count, list }
 * 返回 [{ text: 画面上显示的序号, file: 文件名用的序号（数字补零，方便排序） }]
 */
export function buildSeq(b) {
  const count = Math.min(SEQ_MAX, Math.max(1, Math.round(+b.count || 1)))
  if (b.kind === 'list') {
    return String(b.list || '').split(/[,，;；\n\r\t ]+/).map(x => x.trim()).filter(Boolean).slice(0, SEQ_MAX)
      .map((text, i, all) => ({ text, file: String(i + 1).padStart(String(all.length).length, '0') + '_' + safeFile(text) }))
  }
  if (b.kind === 'alpha') {
    const s0 = alphaToNum(b.start)
    const texts = Array.from({ length: count }, (_, i) => numToAlpha(s0 + i))
    // Z 之后是 AA：位数变化时加序号前缀，保证文件按顺序排列
    const mixed = texts[0].length !== texts[texts.length - 1].length, w = String(count).length
    return texts.map((t, i) => ({ text: t, file: mixed ? String(i + 1).padStart(w, '0') + '_' + t : t }))
  }
  const s0 = Math.round(+b.start || 0), last = s0 + count - 1
  const width = Math.max(String(Math.abs(s0)).length, String(Math.abs(last)).length)
  return Array.from({ length: count }, (_, i) => {
    const v = s0 + i
    return { text: String(v), file: (v < 0 ? '-' : '') + String(Math.abs(v)).padStart(width, '0') }
  })
}
