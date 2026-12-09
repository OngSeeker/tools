// 图片格式表 + 文件头识别（图片转换 / 图片压缩共用）

export const FORMATS = {
  png: { label: 'PNG', ext: 'png', mime: 'image/png', alpha: true, lossy: false },
  jpeg: { label: 'JPG', ext: 'jpg', mime: 'image/jpeg', alpha: false, lossy: true },
  webp: { label: 'WebP', ext: 'webp', mime: 'image/webp', alpha: true, lossy: true },
  avif: { label: 'AVIF', ext: 'avif', mime: 'image/avif', alpha: true, lossy: true },
  gif: { label: 'GIF', ext: 'gif', mime: 'image/gif', alpha: true, lossy: false },
  bmp: { label: 'BMP', ext: 'bmp', mime: 'image/bmp', alpha: true, lossy: false },
  ico: { label: 'ICO', ext: 'ico', mime: 'image/x-icon', alpha: true, lossy: false },
  tiff: { label: 'TIFF', ext: 'tiff', mime: 'image/tiff', alpha: true, lossy: false },
  svg: { label: 'SVG', ext: 'svg', mime: 'image/svg+xml', alpha: true, lossy: false },
  heic: { label: 'HEIC', ext: 'heic', mime: 'image/heic', alpha: false, lossy: true },
}

export const FMT_COLOR = {
  png: 'var(--green)', jpeg: 'var(--orange)', webp: 'var(--blue)', avif: 'var(--purple)', gif: 'var(--pink)',
  bmp: 'var(--yellow)', ico: 'var(--white)', tiff: 'var(--white)', svg: 'var(--yellow)', heic: 'var(--white)',
}

export const ACCEPT = 'image/*,.tif,.tiff,.ico,.heic,.heif,.avif,.svg'

const has = (b, sig, at = 0) => sig.every((v, i) => b[at + i] === v)
const ascii = (b, s, at = 0) => [...s].every((c, i) => b[at + i] === c.charCodeAt(0))

// 根据文件头判断格式，认不出返回 null
export function sniff(b, name = '') {
  if (has(b, [0x89, 0x50, 0x4e, 0x47])) return 'png'
  if (has(b, [0xff, 0xd8, 0xff])) return 'jpeg'
  if (ascii(b, 'RIFF') && ascii(b, 'WEBP', 8)) return 'webp'
  if (ascii(b, 'GIF8')) return 'gif'
  if (ascii(b, 'BM')) return 'bmp'
  if (has(b, [0, 0, 1, 0])) return 'ico'
  if (has(b, [0x49, 0x49, 0x2a, 0]) || has(b, [0x4d, 0x4d, 0, 0x2a])) return 'tiff'
  if (ascii(b, 'ftyp', 4)) {
    const brand = String.fromCharCode(...b.slice(8, 12))
    if (/avi[fs]/.test(brand)) return 'avif'
    if (/hei[cx]|mif1|msf1|hevc/.test(brand)) return 'heic'
  }
  const head = new TextDecoder().decode(b.slice(0, 512)).trimStart()
  if (/^(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE svg[^>]*>\s*)?<svg[\s>]/i.test(head) || /\.svg$/i.test(name)) return 'svg'
  return null
}

// 把 data:URL 或纯 Base64 文本转成 Blob
export function base64ToBlob(text) {
  const s = text.trim()
  const m = /^data:([^;,]*)(;[^,]*)?,/.exec(s)
  const body = (m ? s.slice(m[0].length) : s).replace(/\s+/g, '')
  if (m && !/;base64/i.test(m[2] || '')) return new Blob([decodeURIComponent(body)], { type: m[1] || 'image/svg+xml' })
  const bin = atob(body.replace(/-/g, '+').replace(/_/g, '/'))
  const u = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i)
  return new Blob([u], { type: m?.[1] || '' })
}

export async function blobToDataUrl(blob) {
  return new Promise((res, rej) => {
    const r = new FileReader()
    r.onload = () => res(r.result)
    r.onerror = () => rej(r.error)
    r.readAsDataURL(blob)
  })
}

// 按模式计算输出尺寸，不会放大。mode: 'none' | 'pct' | 'long' | 'w' | 'h'
export function fitSize(w, h, mode, v) {
  v = +v || 0
  let k = 1
  if (mode === 'pct' && v > 0) k = Math.min(v, 100) / 100
  else if (mode === 'long' && v > 0) k = Math.min(1, v / Math.max(w, h))
  else if (mode === 'w' && v > 0) k = Math.min(1, v / w)
  else if (mode === 'h' && v > 0) k = Math.min(1, v / h)
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) }
}

// 换扩展名，并避免同名
export function outName(name, ext, used) {
  const base = name.replace(/\.[^./\\]+$/, '') || 'image'
  let n = `${base}.${ext}`, i = 2
  while (used?.has(n.toLowerCase())) n = `${base}_${i++}.${ext}`
  used?.add(n.toLowerCase())
  return n
}

// PNG 有损压缩（颜色量化）：质量 1~100 → 调色板颜色数，100 = 不量化
export const pngColors = q => (q >= 100 ? 0 : Math.max(4, Math.round(2 ** (2 + q / 100 * 6))))
