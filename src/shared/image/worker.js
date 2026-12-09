// 图片编解码 Worker：解码 → 缩放 → 编码全在这里做，主线程不卡
// 编码器：mozjpeg / libwebp / libavif / oxipng（WASM，按需加载），UPNG 颜色量化，gifenc，UTIF
import UPNG from 'upng-js'
import UTIF from 'utif2'
import { GIFEncoder, quantize, applyPalette } from 'gifenc'
import { pngColors } from './formats.js'

const lazy = f => { let p; return () => (p ||= f().catch(e => { p = null; throw e })) }
const mozjpeg = lazy(() => import('@jsquash/jpeg/encode.js').then(m => m.default))
const webpEnc = lazy(() => import('@jsquash/webp/encode.js').then(m => m.default))
const avifEnc = lazy(() => import('@jsquash/avif/encode.js').then(m => m.default))
const oxipng = lazy(() => import('@jsquash/oxipng/optimise.js').then(m => m.default))

const MIME = { png: 'image/png', jpeg: 'image/jpeg', webp: 'image/webp', avif: 'image/avif', gif: 'image/gif', bmp: 'image/bmp', ico: 'image/x-icon', tiff: 'image/tiff', svg: 'image/svg+xml' }

/* ---------- 解码 ---------- */
async function decode(blob, fmt) {
  if (fmt === 'tiff') {
    const buf = await blob.arrayBuffer()
    const ifds = UTIF.decode(buf)
    // 选最大的那一页（有的 TIFF 第一页是缩略图）
    let best = ifds[0], area = 0
    for (const f of ifds) {
      const a = (f.t256?.[0] || 0) * (f.t257?.[0] || 0)
      if (a > area) { area = a; best = f }
    }
    UTIF.decodeImage(buf, best, ifds)
    const rgba = UTIF.toRGBA8(best)
    return createImageBitmap(new ImageData(new Uint8ClampedArray(rgba.buffer, rgba.byteOffset, rgba.length), best.width, best.height))
  }
  try {
    return await createImageBitmap(blob)
  } catch {
    throw new Error(fmt === 'heic' ? '当前浏览器不能解码 HEIC（Safari 可以）。iPhone 可在 设置→相机→格式 里选「兼容性最佳」' : '图片解码失败，文件可能已损坏或格式不受支持')
  }
}

function canvas(w, h) {
  const c = new OffscreenCanvas(w, h)
  const ctx = c.getContext('2d', { willReadFrequently: true })
  ctx.imageSmoothingQuality = 'high'
  return [c, ctx]
}

// 高质量缩小：一次缩太多会发虚/锯齿，按一半一半地缩
async function resized(bmp, w, h) {
  if (bmp.width === w && bmp.height === h) return bmp
  let cur = bmp
  while (cur.width / 2 > w && cur.height / 2 > h) {
    const next = await createImageBitmap(cur, { resizeWidth: Math.ceil(cur.width / 2), resizeHeight: Math.ceil(cur.height / 2), resizeQuality: 'high' })
    if (cur !== bmp) cur.close()
    cur = next
  }
  const out = await createImageBitmap(cur, { resizeWidth: w, resizeHeight: h, resizeQuality: 'high' })
  if (cur !== bmp) cur.close()
  return out
}

function pixels(bmp, bg) {
  const [c, ctx] = canvas(bmp.width, bmp.height)
  if (bg) { ctx.fillStyle = bg; ctx.fillRect(0, 0, c.width, c.height) }
  ctx.drawImage(bmp, 0, 0)
  return { c, img: ctx.getImageData(0, 0, c.width, c.height) }
}

function hasAlpha(d) {
  for (let i = 3; i < d.length; i += 4) if (d[i] < 255) return true
  return false
}

/* ---------- 各格式编码器，返回 Uint8Array ---------- */
const u8 = b => new Uint8Array(b)
const toBytes = async blob => u8(await blob.arrayBuffer())

async function canvasEncode(c, mime, q) {
  const b = await c.convertToBlob({ type: mime, quality: q / 100 })
  if (b.type !== mime) throw new Error(`浏览器不支持编码 ${mime}`)
  return toBytes(b)
}

function bmp({ data, width: w, height: h }) {
  const alpha = hasAlpha(data)
  const row = alpha ? w * 4 : (w * 3 + 3) & ~3
  const hdr = alpha ? 108 : 40, off = 14 + hdr, size = off + row * h
  const buf = new ArrayBuffer(size), v = new DataView(buf), o = new Uint8Array(buf)
  v.setUint16(0, 0x4d42, true); v.setUint32(2, size, true); v.setUint32(10, off, true)
  v.setUint32(14, hdr, true); v.setInt32(18, w, true); v.setInt32(22, h, true)
  v.setUint16(26, 1, true); v.setUint16(28, alpha ? 32 : 24, true); v.setUint32(30, alpha ? 3 : 0, true)
  v.setUint32(34, row * h, true); v.setInt32(38, 2835, true); v.setInt32(42, 2835, true)
  if (alpha) {
    v.setUint32(54, 0x00ff0000, true); v.setUint32(58, 0x0000ff00, true); v.setUint32(62, 0x000000ff, true); v.setUint32(66, 0xff000000, true)
    v.setUint32(70, 0x73524742, true) // 'sRGB'
  }
  const bpp = alpha ? 4 : 3
  for (let y = 0; y < h; y++) {
    let s = (h - 1 - y) * w * 4, d = off + y * row
    for (let x = 0; x < w; x++, s += 4, d += bpp) {
      o[d] = data[s + 2]; o[d + 1] = data[s + 1]; o[d + 2] = data[s]
      if (alpha) o[d + 3] = data[s + 3]
    }
  }
  return o
}

function gif({ data, width, height }) {
  const alpha = hasAlpha(data)
  const format = alpha ? 'rgba4444' : 'rgb565'
  const palette = quantize(data, 256, alpha ? { format, oneBitAlpha: true } : { format })
  const index = applyPalette(data, palette, format)
  const ti = alpha ? palette.findIndex(c => c[3] === 0) : -1
  const g = GIFEncoder()
  g.writeFrame(index, width, height, { palette, transparent: ti >= 0, transparentIndex: Math.max(ti, 0) })
  g.finish()
  return g.bytes()
}

// ICO：每个尺寸一张 PNG（Vista 以后的系统都支持 PNG 格式的 ICO）
async function ico(bmpSrc, sizes) {
  const list = [...new Set(sizes)].sort((a, b) => a - b)
  const pngs = []
  for (const s of list) {
    const k = s / Math.max(bmpSrc.width, bmpSrc.height)
    const w = Math.max(1, Math.round(bmpSrc.width * k)), h = Math.max(1, Math.round(bmpSrc.height * k))
    const r = await resized(bmpSrc, w, h)
    const [c, ctx] = canvas(s, s)
    ctx.drawImage(r, (s - w) >> 1, (s - h) >> 1)
    if (r !== bmpSrc) r.close()
    pngs.push(await toBytes(await c.convertToBlob({ type: 'image/png' })))
  }
  const head = new Uint8Array(6 + 16 * list.length), v = new DataView(head.buffer)
  v.setUint16(2, 1, true); v.setUint16(4, list.length, true)
  let off = head.length
  list.forEach((s, i) => {
    const p = 6 + 16 * i
    head[p] = s >= 256 ? 0 : s; head[p + 1] = s >= 256 ? 0 : s
    v.setUint16(p + 4, 1, true); v.setUint16(p + 6, 32, true)
    v.setUint32(p + 8, pngs[i].length, true); v.setUint32(p + 12, off, true)
    off += pngs[i].length
  })
  const out = new Uint8Array(off)
  out.set(head)
  let o = head.length
  for (const p of pngs) { out.set(p, o); o += p.length }
  return out
}

function b64(bytes) {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

// AVIF 的 quality 同数值下比 JPEG 清晰得多，换算一下让同一个滑块在各格式下观感接近
const avifQ = q => Math.max(0, Math.min(100, Math.round(q * 0.82)))

async function encodeAt(o, c, img, q) {
  switch (o.fmt) {
    case 'jpeg':
      try { return u8(await (await mozjpeg())(img, { quality: q })) } catch (e) { if (o.strict) throw e; return canvasEncode(c, 'image/jpeg', q) }
    case 'webp':
      try {
        return u8(await (await webpEnc())(img, o.lossless ? { lossless: 1, quality: 100, method: 4 } : { quality: q, method: 4 }))
      } catch (e) { if (o.strict) throw e; return canvasEncode(c, 'image/webp', q) }
    case 'avif':
      return u8(await (await avifEnc())(img, o.lossless ? { lossless: true } : { quality: avifQ(q), speed: o.speed ?? 8 }))
    case 'png': {
      if (o.png === 'lossy' && q < 100) {
        const bytes = u8(UPNG.encode([img.data.buffer.slice(0)], img.width, img.height, pngColors(q)))
        return o.oxipng ? u8(await (await oxipng())(bytes.buffer, { level: 2 })) : bytes
      }
      if (o.png === 'max' || o.png === 'lossy') return u8(await (await oxipng())(img, { level: 2 }))
      return toBytes(await c.convertToBlob({ type: 'image/png' }))
    }
    case 'gif': return gif(img)
    case 'bmp': return bmp(img)
    case 'tiff': return u8(UTIF.encodeImage(img.data.buffer, img.width, img.height))
    case 'svg': {
      const png = await toBytes(await c.convertToBlob({ type: 'image/png' }))
      const { width: w, height: h } = img
      return new TextEncoder().encode(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><image width="${w}" height="${h}" xlink:href="data:image/png;base64,${b64(png)}"/></svg>`)
    }
  }
  throw new Error('不支持的输出格式 ' + o.fmt)
}

const tunable = o => (o.fmt === 'jpeg' || o.fmt === 'webp' || o.fmt === 'avif') && !o.lossless || (o.fmt === 'png' && o.png === 'lossy')

/* ---------- 任务 ---------- */
async function probe({ blob, fmt }) {
  const b = await decode(blob, fmt)
  const r = { width: b.width, height: b.height }
  // 浏览器 <img> 显示不了的格式，生成一张 PNG 预览
  if (fmt === 'tiff') {
    const [c, ctx] = canvas(b.width, b.height)
    ctx.drawImage(b, 0, 0)
    r.preview = await c.convertToBlob({ type: 'image/png' })
  }
  b.close()
  return r
}

async function encode({ blob, fmt, o }) {
  const src = await decode(blob, fmt)
  if (o.fmt === 'ico') {
    const sizes = o.icoSizes?.length ? o.icoSizes : [16, 32, 48, 256]
    const bytes = await ico(src, sizes)
    src.close()
    return { blob: new Blob([bytes], { type: MIME.ico }), width: Math.max(...sizes), height: Math.max(...sizes) }
  }
  const w = o.size?.w || src.width, h = o.size?.h || src.height
  const bmpR = await resized(src, w, h)
  const bg = o.fmt === 'jpeg' ? (o.bg || '#ffffff') : o.bg
  const { c, img } = pixels(bmpR, bg)
  if (bmpR !== src) bmpR.close()
  src.close()

  let q = o.quality ?? 80, bytes, over = false
  if (o.targetBytes > 0 && tunable(o)) {
    // 二分找满足目标大小的最高质量
    let lo = 1, hi = q, best = null, bestQ = 0
    bytes = await encodeAt(o, c, img, hi)
    if (bytes.length <= o.targetBytes) best = bytes, bestQ = hi
    else {
      hi--
      while (lo <= hi) {
        const mid = (lo + hi) >> 1
        const b = await encodeAt(o, c, img, mid)
        if (b.length <= o.targetBytes) { best = b; bestQ = mid; lo = mid + 1 } else hi = mid - 1
      }
      if (!best) { best = await encodeAt(o, c, img, 1); bestQ = 1; over = best.length > o.targetBytes }
    }
    bytes = best; q = bestQ
  } else bytes = await encodeAt(o, c, img, q)
  return { blob: new Blob([bytes], { type: MIME[o.fmt] }), width: img.width, height: img.height, quality: tunable(o) ? q : null, over }
}

self.onmessage = async e => {
  const { id, op } = e.data
  try {
    const r = op === 'probe' ? await probe(e.data) : await encode(e.data)
    self.postMessage({ id, ...r })
  } catch (err) {
    self.postMessage({ id, error: err?.message || String(err) })
  }
}
