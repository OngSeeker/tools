// 通用的字节 / 格式化 / 压缩包工具，所有小工具都可以复用

export const enc = new TextEncoder()
export const tick = () => new Promise(r => setTimeout(r, 0))

export function fmtBytes(n) {
  if (n < 1024) return n + ' B'
  if (n < 1048576) return (n / 1024).toFixed(1) + ' KB'
  if (n < 1073741824) return (n / 1048576).toFixed(2) + ' MB'
  return (n / 1073741824).toFixed(2) + ' GB'
}

export function concat(parts) {
  let len = 0
  for (const p of parts) len += p.length
  const out = new Uint8Array(len)
  let o = 0
  for (const p of parts) { out.set(p, o); o += p.length }
  return out
}

/* CRC32 */
const CRC_T = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()
export function crcUpdate(crc, buf) {
  for (let i = 0; i < buf.length; i++) crc = CRC_T[(crc ^ buf[i]) & 255] ^ (crc >>> 8)
  return crc
}
export function crcZeros(crc, n) {
  for (let i = 0; i < n; i++) crc = CRC_T[crc & 255] ^ (crc >>> 8)
  return crc
}
export const crc32 = buf => (crcUpdate(0xFFFFFFFF, buf) ^ 0xFFFFFFFF) >>> 0

/* 可增长字节缓冲 */
export class Bytes {
  constructor(n = 1 << 16) { this.b = new Uint8Array(n); this.n = 0 }
  grow(k) {
    if (this.n + k > this.b.length) {
      const nb = new Uint8Array(Math.max(this.b.length * 2, this.n + k))
      nb.set(this.b.subarray(0, this.n))
      this.b = nb
    }
  }
  u8(v) { this.grow(1); this.b[this.n++] = v }
  u16(v) { this.grow(2); this.b[this.n++] = v & 255; this.b[this.n++] = (v >> 8) & 255 }
  arr(a) { this.grow(a.length); this.b.set(a, this.n); this.n += a.length }
  str(s) { for (let i = 0; i < s.length; i++) this.u8(s.charCodeAt(i)) }
  out() { return this.b.slice(0, this.n) }
}

/* ZIP（仅存储，不压缩） files: [{ name, bytes: Uint8Array }] */
export function makeZip(files) {
  const parts = [], central = []
  let off = 0
  for (const f of files) {
    const name = enc.encode(f.name), data = f.bytes, crc = crc32(data)
    const lh = new Uint8Array(30), v = new DataView(lh.buffer)
    v.setUint32(0, 0x04034b50, true); v.setUint16(4, 20, true); v.setUint16(6, 0x0800, true); v.setUint16(12, 0x21, true)
    v.setUint32(14, crc, true); v.setUint32(18, data.length, true); v.setUint32(22, data.length, true); v.setUint16(26, name.length, true)
    const ch = new Uint8Array(46), cv = new DataView(ch.buffer)
    cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true); cv.setUint16(8, 0x0800, true); cv.setUint16(14, 0x21, true)
    cv.setUint32(16, crc, true); cv.setUint32(20, data.length, true); cv.setUint32(24, data.length, true); cv.setUint16(28, name.length, true); cv.setUint32(42, off, true)
    parts.push(lh, name, data)
    central.push(ch, name)
    off += 30 + name.length + data.length
  }
  const cdSize = central.reduce((a, c) => a + c.length, 0)
  const end = new Uint8Array(22), ev = new DataView(end.buffer)
  ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, files.length, true); ev.setUint16(10, files.length, true)
  ev.setUint32(12, cdSize, true); ev.setUint32(16, off, true)
  return new Blob([...parts, ...central, end], { type: 'application/zip' })
}

/* 触发浏览器下载 */
export function saveBlob(blob, name) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 60000)
}
