// 浏览器原生不支持的编码器（BMP / TIFF / ICO / GIF）以及“精确填充到目标字节数”

import { Bytes, enc, crcUpdate, crcZeros } from '@/shared/bytes.js'

export const MAX_AREA = 268435456
export const MAX_SIDE = 32767
export const overCanvasLimit = (W, H) => W * H > MAX_AREA || W > MAX_SIDE || H > MAX_SIDE

export async function canvasBytes(c, mime, q) {
  const blob = await new Promise(r => c.toBlob(r, mime, q))
  if (!blob) throw new Error('浏览器编码失败（尺寸过大或内存不足）')
  return new Uint8Array(await blob.arrayBuffer())
}
export const rgba = c => c.getContext('2d').getImageData(0, 0, c.width, c.height).data

export function encBMP(d, w, h) {
  const row = (w * 3 + 3) & ~3, size = 54 + row * h, b = new Uint8Array(size), v = new DataView(b.buffer)
  b[0] = 66; b[1] = 77; v.setUint32(2, size, true); v.setUint32(10, 54, true); v.setUint32(14, 40, true)
  v.setInt32(18, w, true); v.setInt32(22, h, true); v.setUint16(26, 1, true); v.setUint16(28, 24, true)
  v.setUint32(34, row * h, true); v.setUint32(38, 2835, true); v.setUint32(42, 2835, true)
  for (let y = 0; y < h; y++) {
    let s = (h - 1 - y) * w * 4, o = 54 + y * row
    for (let x = 0; x < w; x++, s += 4, o += 3) { b[o] = d[s + 2]; b[o + 1] = d[s + 1]; b[o + 2] = d[s] }
  }
  return b
}

export function encTIFF(d, w, h) {
  const off = 180, data = w * h * 3, b = new Uint8Array(off + data), v = new DataView(b.buffer)
  b.set([0x49, 0x49, 42, 0]); v.setUint32(4, 8, true)
  const tags = [[256, 4, 1, w], [257, 4, 1, h], [258, 3, 3, 158], [259, 3, 1, 1], [262, 3, 1, 2], [273, 4, 1, off], [277, 3, 1, 3], [278, 4, 1, h], [279, 4, 1, data], [282, 5, 1, 164], [283, 5, 1, 172], [296, 3, 1, 2]]
  v.setUint16(8, tags.length, true)
  let p = 10
  for (const [tg, ty, cnt, val] of tags) {
    v.setUint16(p, tg, true); v.setUint16(p + 2, ty, true); v.setUint32(p + 4, cnt, true)
    if (ty === 3 && cnt === 1) v.setUint16(p + 8, val, true); else v.setUint32(p + 8, val, true)
    p += 12
  }
  v.setUint32(p, 0, true)
  v.setUint16(158, 8, true); v.setUint16(160, 8, true); v.setUint16(162, 8, true)
  v.setUint32(164, 72, true); v.setUint32(168, 1, true); v.setUint32(172, 72, true); v.setUint32(176, 1, true)
  for (let i = 0, j = off, n = w * h * 4; i < n; i += 4, j += 3) { b[j] = d[i]; b[j + 1] = d[i + 1]; b[j + 2] = d[i + 2] }
  return b
}

export function encICO(png, w, h) {
  const b = new Uint8Array(22 + png.length), v = new DataView(b.buffer)
  v.setUint16(2, 1, true); v.setUint16(4, 1, true)
  b[6] = w >= 256 ? 0 : w; b[7] = h >= 256 ? 0 : h
  v.setUint16(10, 1, true); v.setUint16(12, 32, true); v.setUint32(14, png.length, true); v.setUint32(18, 22, true)
  b.set(png, 22)
  return b
}

/* GIF：6×7×6 调色板 + 4×4 Bayer 抖动 + LZW */
const GIF_PAL = (() => {
  const p = new Uint8Array(768)
  let k = 0
  for (let r = 0; r < 6; r++) for (let g = 0; g < 7; g++) for (let b = 0; b < 6; b++) {
    p[k++] = Math.round(r * 51); p[k++] = Math.round(g * 42.5); p[k++] = Math.round(b * 51)
  }
  return p
})()
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(v => v / 16 - 0.47)

export function gifIndices(d, w, h) {
  const out = new Uint8Array(w * h)
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
    const t = BAYER[((y & 3) << 2) | (x & 3)], s = i * 4
    let r = Math.round(d[s] / 51 + t), g = Math.round(d[s + 1] / 42.5 + t), b = Math.round(d[s + 2] / 51 + t)
    r = r < 0 ? 0 : r > 5 ? 5 : r; g = g < 0 ? 0 : g > 6 ? 6 : g; b = b < 0 ? 0 : b > 5 ? 5 : b
    out[i] = r * 42 + g * 6 + b
  }
  return out
}

let LZW_CODES = null, LZW_STAMP = null, lzwGen = 0
function gifLZW(out, idx) {
  if (!LZW_CODES) { LZW_CODES = new Int32Array(4096 * 256); LZW_STAMP = new Int32Array(4096 * 256) }
  const blk = new Bytes(Math.max(1024, idx.length >> 1))
  let cur = 0, shift = 0, size = 9, next = 258
  const emit = c => { cur |= c << shift; shift += size; while (shift >= 8) { blk.u8(cur & 255); cur >>>= 8; shift -= 8 } }
  lzwGen++
  emit(256)
  let prefix = idx[0]
  for (let i = 1; i < idx.length; i++) {
    const k = idx[i], key = (prefix << 8) | k
    if (LZW_STAMP[key] === lzwGen) { prefix = LZW_CODES[key]; continue }
    emit(prefix)
    if (next === 4096) { emit(256); next = 258; size = 9; lzwGen++ }
    else { if (next >= (1 << size)) size++; LZW_CODES[key] = next++; LZW_STAMP[key] = lzwGen }
    prefix = k
  }
  emit(prefix); emit(257)
  if (shift > 0) blk.u8(cur & 255)
  const data = blk.out()
  out.u8(8)
  for (let i = 0; i < data.length; i += 255) {
    const n = Math.min(255, data.length - i)
    out.u8(n); out.arr(data.subarray(i, i + n))
  }
  out.u8(0)
}

export function gifStart(w, h, anim) {
  const o = new Bytes(1 << 20)
  o.str('GIF89a'); o.u16(w); o.u16(h); o.u8(0xF7); o.u8(0); o.u8(0); o.arr(GIF_PAL)
  if (anim) { o.u8(0x21); o.u8(0xFF); o.u8(11); o.str('NETSCAPE2.0'); o.u8(3); o.u8(1); o.u16(0); o.u8(0) }
  return o
}
export function gifFrame(o, idx, w, h, delayCs) {
  o.u8(0x21); o.u8(0xF9); o.u8(4); o.u8(0); o.u16(delayCs); o.u8(0); o.u8(0)
  o.u8(0x2C); o.u16(0); o.u16(0); o.u16(w); o.u16(h); o.u8(0)
  gifLZW(o, idx)
}

/* 精确填充 P 个字节：用各格式合法的元数据块，失败时退化为尾部追加 */
const be32 = n => new Uint8Array([n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255])
const zeros = n => new Uint8Array(n)

export function padTo(kind, b, P) {
  if (P <= 0) return [b]
  const tail = () => [b, zeros(P)]
  switch (kind) {
    case 'png': {
      if (P < 12) return tail()
      const type = enc.encode('fiLl')
      const c = (crcZeros(crcUpdate(0xFFFFFFFF, type), P - 12) ^ 0xFFFFFFFF) >>> 0
      const end = b.length - 12
      return [b.subarray(0, end), be32(P - 12), type, zeros(P - 12), be32(c), b.subarray(end)]
    }
    case 'jpeg': {
      const n = Math.ceil(P / 65537)
      if (P < 4 * n) return tail()
      const parts = [b.subarray(0, 2)]
      for (let i = 0; i < n; i++) {
        const seg = Math.floor(P / n) + (i < P % n ? 1 : 0), len = seg - 2
        const s = zeros(seg); s[0] = 0xFF; s[1] = 0xFE; s[2] = len >> 8; s[3] = len & 255
        parts.push(s)
      }
      parts.push(b.subarray(2))
      return parts
    }
    case 'webp': {
      if (P < 8) return tail()
      const even = P % 2 === 0, total = even ? P : P - 1, payload = total - 8
      const head = b.slice(0, 8)
      new DataView(head.buffer).setUint32(4, new DataView(b.buffer, b.byteOffset).getUint32(4, true) + total, true)
      const ch = zeros(8); ch.set(enc.encode('JUNK')); new DataView(ch.buffer).setUint32(4, payload, true)
      const parts = [head, b.subarray(8), ch, zeros(payload)]
      if (!even) parts.push(zeros(1))
      return parts
    }
    case 'gif': {
      // 注释扩展块：21 FE + 若干 (len, data) 子块 + 00
      let R = P - 3
      if (R < 2) return tail()
      const ext = new Bytes(P + 8)
      ext.u8(0x21); ext.u8(0xFE)
      while (R > 0) {
        const take = R === 257 ? 128 : R >= 256 ? 256 : R
        ext.u8(take - 1); ext.arr(zeros(take - 1)); R -= take
      }
      ext.u8(0)
      return [b.subarray(0, b.length - 1), ext.out(), b.subarray(b.length - 1)]
    }
    case 'bmp': {
      const h = b.slice(0, 6)
      new DataView(h.buffer).setUint32(2, b.length + P, true)
      return [h, b.subarray(6), zeros(P)]
    }
    case 'svg': return [b, new Uint8Array(P).fill(0x20)]
    case 'avif': case 'mp4': {
      if (P < 8) return tail()
      return [b, be32(P), enc.encode('free'), zeros(P - 8)]
    }
    case 'ebml': {
      if (P < 9) return tail()
      const h = zeros(9), n = P - 9
      h[0] = 0xEC; h[1] = 0x01
      for (let i = 0; i < 7; i++) h[8 - i] = Math.floor(n / 2 ** (8 * i)) & 255
      return [b, h, zeros(n)]
    }
    default: return tail()
  }
}
