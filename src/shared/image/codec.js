// 主线程：Worker 池 + 任务队列。可按条件取消（排队的直接丢掉，正在跑的连 Worker 一起结束再重开）
import { sniff } from './formats.js'

const N = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 4) - 1))
const slots = Array(N).fill(null)
const queue = []
let seq = 0

export class Cancelled extends Error { constructor() { super('cancelled'); this.cancelled = true } }

function spawn(i) {
  const w = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' })
  const slot = { w, job: null }
  w.onmessage = e => {
    const j = slot.job
    slot.job = null
    if (j && e.data.id === j.id) e.data.error ? j.rej(new Error(e.data.error)) : j.res(e.data)
    pump()
  }
  w.onerror = e => {
    e.preventDefault?.()
    const j = slot.job
    w.terminate()
    slots[i] = null
    j?.rej(new Error('图片处理线程出错：' + (e.message || '内存不足或浏览器不支持')))
    pump()
  }
  slots[i] = slot
  return slot
}

function pump() {
  for (let i = 0; i < N && queue.length; i++) {
    const s = slots[i] || spawn(i)
    if (s.job) continue
    const j = queue.shift()
    s.job = j
    s.w.postMessage({ id: j.id, op: j.op, ...j.data })
  }
}

// tag 用来取消；priority 的任务插到队首（如读取尺寸）
export function run(op, data, tag, priority = false) {
  return new Promise((res, rej) => {
    const j = { id: ++seq, op, data, tag, res, rej }
    priority ? queue.unshift(j) : queue.push(j)
    pump()
  })
}

export function cancel(pred) {
  for (let k = queue.length - 1; k >= 0; k--) if (pred(queue[k].tag)) queue.splice(k, 1)[0].rej(new Cancelled())
  slots.forEach((s, i) => {
    if (s?.job && pred(s.job.tag)) {
      s.w.terminate()
      slots[i] = null
      s.job.rej(new Cancelled())
    }
  })
  pump()
}

// SVG 在 Worker 里解不了：先在主线程画成 PNG
function rasterSvg(blob) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(new Blob([blob], { type: 'image/svg+xml' }))
    const im = new Image()
    im.onload = () => {
      let w = im.naturalWidth, h = im.naturalHeight
      if (!w || !h) { w = 512; h = 512 }
      const c = document.createElement('canvas')
      c.width = w; c.height = h
      c.getContext('2d').drawImage(im, 0, 0, w, h)
      URL.revokeObjectURL(url)
      c.toBlob(b => (b ? res(b) : rej(new Error('SVG 转位图失败'))), 'image/png')
    }
    im.onerror = () => { URL.revokeObjectURL(url); rej(new Error('SVG 解析失败')) }
    im.src = url
  })
}

// 读文件：识别格式、拿到宽高、准备预览地址
export async function load(file, name = file.name || 'image') {
  const head = new Uint8Array(await file.slice(0, 512).arrayBuffer())
  const fmt = sniff(head, name)
  if (!fmt) throw new Error('不是可识别的图片文件')
  let src = file, srcFmt = fmt
  if (fmt === 'svg') { src = await rasterSvg(file); srcFmt = 'png' }
  const r = await run('probe', { blob: src, fmt: srcFmt }, null, true)
  const view = r.preview || src
  return { name, size: file.size, fmt, file, src, srcFmt, width: r.width, height: r.height, url: URL.createObjectURL(view) }
}

export const encode = (item, o, tag) => run('encode', { blob: item.src, fmt: item.srcFmt, o }, tag)
