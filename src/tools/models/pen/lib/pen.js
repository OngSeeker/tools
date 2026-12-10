// PenGPT 主线程封装：一个共用的 Worker、下载状态、笔迹点 → SVG 路径、书写动画、导出
import { reactive } from 'vue'
import { spans } from './engine.js'

// 模型文件由 scripts/fetch-models.mjs 下载到 public/pen-models/
const abs = p => new URL(p, document.baseURI).href
export const KINDS = {
  hand: { files: { model: 'pen-models/hand.npz' }, size: 5800624 },
  sketch: { files: { model: 'pen-models/sketch.npz', words: 'pen-models/words.npz' }, size: 49845522 + 25875536 },
}

// phase: idle | loading | ready | error
export const state = reactive({
  hand: { phase: 'idle', got: 0, total: 0, names: [], fast: false, error: '' },
  sketch: { phase: 'idle', got: 0, total: 0, names: [], fast: false, hint: false, guided: false, error: '' },
})

let worker = null, seq = 0
const jobs = new Map() // id → { onPoints, onNewline, resolve, reject }
const waits = { hand: [], sketch: [] }

function boot() {
  if (worker) return worker
  worker = new Worker(new URL('./pen.worker.js', import.meta.url), { type: 'module' })
  worker.onmessage = ({ data: m }) => {
    if (m.type === 'progress') Object.assign(state[m.kind], { got: m.got, total: Math.max(m.total, KINDS[m.kind].size) })
    else if (m.type === 'ready') {
      Object.assign(state[m.kind], { phase: 'ready', names: m.names, fast: m.fast, hint: m.hint, guided: m.guided, error: '' })
      waits[m.kind].splice(0).forEach(w => w.resolve())
    } else if (m.type === 'error' && m.kind) {
      Object.assign(state[m.kind], { phase: 'error', error: m.message })
      waits[m.kind].splice(0).forEach(w => w.reject(new Error(m.message)))
    } else {
      const j = jobs.get(m.id)
      if (!j) return
      if (m.type === 'points') j.onPoints?.(m.points, m.k)
      else if (m.type === 'newline') j.onNewline?.()
      else if (m.type === 'done') { jobs.delete(m.id); j.resolve(m.ms) }
      else if (m.type === 'error') { jobs.delete(m.id); j.reject(new Error(m.message)) }
    }
  }
  worker.onerror = e => {
    for (const k of Object.keys(state)) if (state[k].phase === 'loading') Object.assign(state[k], { phase: 'error', error: e.message || '浏览器无法运行模型' })
  }
  return worker
}

export function prepare(kind) {
  const s = state[kind]
  if (s.phase === 'ready') return Promise.resolve()
  const p = new Promise((resolve, reject) => waits[kind].push({ resolve, reject }))
  if (s.phase !== 'loading') {
    Object.assign(s, { phase: 'loading', got: 0, total: KINDS[kind].size, error: '' })
    const files = Object.fromEntries(Object.entries(KINDS[kind].files).map(([k, v]) => [k, abs(v)]))
    boot().postMessage({ type: 'load', kind, files })
  }
  return p
}

// 新任务会让 Worker 放弃上一个任务；被放弃的任务的 Promise 以 cancelled 结束
function start(msg, handlers) {
  for (const [id, j] of jobs) { jobs.delete(id); j.resolve(null) }
  const id = ++seq
  return new Promise((resolve, reject) => {
    jobs.set(id, { ...handlers, resolve, reject })
    boot().postMessage({ ...msg, id })
  })
}
export const write = (opts, handlers) => start({ type: 'write', ...opts }, handlers)
export const draw = (opts, handlers) => start({ type: 'draw', ...opts }, handlers)
export const tune = t => worker?.postMessage({ type: 'tune', tune: t })
export const pause = on => worker?.postMessage({ type: 'pause', on })
export function cancel() {
  for (const [id, j] of jobs) { jobs.delete(id); j.resolve(null) }
  worker?.postMessage({ type: 'cancel' })
}

/* ---------- 笔迹 → SVG ---------- */
// points: Float32Array [x, y, 落笔?]…，拆成一笔一笔的点列
export function strokesOf(p, dx = 0, dy = 0) {
  return spans(p).map(([a, b]) => Array.from({ length: b - a }, (_, i) => [p[3 * (a + i)] + dx, p[3 * (a + i) + 1] + dy]))
}
export function pathOf(pts) {
  if (!pts.length) return ''
  return 'M' + pts.map(([u, v]) => `${u.toFixed(3)} ${v.toFixed(3)}`).join(' L') + (pts.length === 1 ? ' l0.001 0' : '')
}
export function boundsOf(p) {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
  for (let i = 0; i < p.length; i += 3) {
    x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i])
    y0 = Math.min(y0, p[i + 1]); y1 = Math.max(y1, p[i + 1])
  }
  return { x0, x1, y0, y1 }
}

// 逐点画出笔画的动画：push 进来的笔画按时间预算一点点延长；排队越多画得越快
export function animator() {
  const queue = []
  let last = 0, raf = 0, paused = false, instant = false
  function frame(now) {
    const waiting = queue.reduce((n, s) => n + s.pts.length - s.n, 0), ms = Math.min(now - (last || now), 100)
    let budget = paused ? 0 : instant ? Infinity : Math.ceil(ms * Math.max(0.19, waiting / 1430))
    last = now
    while (budget > 0 && queue.length) {
      const s = queue[0], take = Math.min(budget, s.pts.length - s.n)
      s.n += take; budget -= take
      s.el.setAttribute('d', pathOf(s.pts.slice(0, s.n)))
      if (s.n === s.pts.length) queue.shift()
    }
    raf = queue.length ? requestAnimationFrame(frame) : 0
    if (!raf) last = 0
  }
  return {
    push(el, pts) { queue.push({ el, pts, n: 0 }); if (!raf) raf = requestAnimationFrame(frame) },
    clear() { queue.length = 0; cancelAnimationFrame(raf); raf = 0; last = 0 },
    finish() { for (const s of queue) s.el.setAttribute('d', pathOf(s.pts)); this.clear() },
    set paused(v) { paused = v },
    set instant(v) { instant = v },
    get busy() { return queue.length > 0 },
  }
}

/* ---------- 导出 ---------- */
export function svgText(svg, { width, height, css }) {
  const c = svg.cloneNode(true)
  c.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  c.setAttribute('width', width)
  c.setAttribute('height', height)
  c.removeAttribute('class')
  const st = document.createElementNS('http://www.w3.org/2000/svg', 'style')
  st.textContent = css
  c.insertBefore(st, c.firstChild)
  return '<?xml version="1.0" encoding="UTF-8"?>\n' + new XMLSerializer().serializeToString(c)
}
export async function svgToPng(text, width, height, bg) {
  const img = new Image()
  const url = URL.createObjectURL(new Blob([text], { type: 'image/svg+xml' }))
  try {
    img.src = url
    await img.decode()
    const cv = document.createElement('canvas')
    cv.width = width; cv.height = height
    const g = cv.getContext('2d')
    if (bg) { g.fillStyle = bg; g.fillRect(0, 0, width, height) }
    g.drawImage(img, 0, 0, width, height)
    return await new Promise(r => cv.toBlob(r, 'image/png'))
  } finally { URL.revokeObjectURL(url) }
}
