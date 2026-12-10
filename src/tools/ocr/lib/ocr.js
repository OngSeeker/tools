// OCR 主线程封装：管理 Worker、模型下载进度、识别排队，以及把识别出的行拼成文本
import { reactive } from 'vue'
import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'
import mjsUrl from 'onnxruntime-web/ort-wasm-simd-threaded.mjs?url'

// 模型文件由 scripts/fetch-ocr-models.mjs 下载到 public/ocr-models/
// post 是各模型推荐的检测后处理参数（取自官方 inference.yml）
export const MODELS = [
  {
    key: 'v6-small', label: 'PP-OCRv6 small', size: '31MB', detSize: 9880512, recSize: 21159378,
    hint: '推荐。准确率高，支持简繁中文、英文、日文等 50 种语言',
    post: { thresh: 0.2, boxThresh: 0.45, unclip: 1.4 },
  },
  {
    key: 'v6-tiny', label: 'PP-OCRv6 tiny', size: '6MB', detSize: 1780590, recSize: 4462639,
    hint: '下载快、识别快，准确率低一些，适合清晰的中英文截图',
    post: { thresh: 0.2, boxThresh: 0.4, unclip: 1.4 },
  },
]
export const modelOf = k => MODELS.find(m => m.key === k) || MODELS[0]
const RUNTIME = '15MB' // onnxruntime 的 WASM，所有模型共用

// 识别精度 = 检测时图片最长边缩到多少像素；越大小字越准，也越慢
export const LEVELS = [
  { value: 960, label: '快速', hint: '适合大字、简单截图' },
  { value: 1600, label: '标准', hint: '适合大多数截图和照片' },
  { value: 2560, label: '精细', hint: '长截图、小字、密集表格，速度会慢一些' },
]
export const LAYOUTS = [
  { value: 'line', label: '保留换行' },
  { value: 'para', label: '合并段落' },
]
export const DEFAULTS = { model: 'v6-small', level: 1600, layout: 'line', boxes: true, minScore: 0.5 }
export const sizeNote = m => `${m.size} 模型 + ${RUNTIME} 运行时`

// 每个模型的状态：idle / loading / ready / error；busy 表示正在识别
export const state = reactive({ models: {}, busy: false, step: '' })
const ms = k => (state.models[k] ||= { phase: 'idle', loaded: 0, total: 0, error: '' })

let worker = null, seq = 0
const waits = new Map(), loads = new Map()
const abs = p => new URL(p, document.baseURI).href // Worker 里的相对路径会按 Worker 脚本位置解析，先转绝对
const urls = () => ({ wasm: abs(wasmUrl), mjs: abs(mjsUrl) })
const spec = m => ({ key: m.key, det: abs(`ocr-models/${m.key}-det.onnx`), rec: abs(`ocr-models/${m.key}-rec.onnx`), dict: abs(`ocr-models/${m.key}-dict.json`), detSize: m.detSize, recSize: m.recSize, post: m.post })

let wasmDone = 0, wasmTotal = 0
function w() {
  if (worker) return worker
  worker = new Worker(new URL('./ocr.worker.js', import.meta.url), { type: 'module' })
  worker.onmessage = ({ data: m }) => {
    if (m.type === 'progress') {
      if (m.tag === 'wasm') { wasmDone = m.loaded; wasmTotal = m.total }
      for (const [k, s] of Object.entries(state.models)) {
        if (s.phase !== 'loading') continue
        if (m.tag === k) { s.mLoaded = m.loaded; s.mTotal = m.total }
        s.loaded = (s.mLoaded || 0) + (wasmReadyOnce ? 0 : wasmDone)
        s.total = (s.mTotal || 0) + (wasmReadyOnce ? 0 : wasmTotal || 14.8e6)
      }
    } else if (m.type === 'ready') {
      wasmReadyOnce = true
      Object.assign(ms(m.key), { phase: 'ready', error: '' })
      loads.get(m.key)?.res(); loads.delete(m.key)
    } else if (m.type === 'step') state.step = m.total ? `识别文字 ${m.done} / ${m.total} 段` : '没检测到文字'
    else if (m.type === 'error' && !m.id) {
      Object.assign(ms(m.key), { phase: 'error', error: m.message })
      loads.get(m.key)?.rej(new Error(m.message)); loads.delete(m.key)
    } else if (m.type === 'result' || m.type === 'error') {
      const p = waits.get(m.id)
      waits.delete(m.id)
      if (m.type === 'result') p?.res(m); else p?.rej(new Error(m.message))
    }
  }
  worker.onerror = e => {
    const msg = e.message || '识别组件加载失败'
    for (const [k, l] of loads) { Object.assign(ms(k), { phase: 'error', error: msg }); l.rej(new Error(msg)) }
    loads.clear()
    for (const p of waits.values()) p.rej(new Error(msg))
    waits.clear()
    worker.terminate(); worker = null
  }
  return worker
}
let wasmReadyOnce = false

// 预加载某个模型（进页面、切换模型时调用）
export function prepare(key) {
  const m = modelOf(key), s = ms(m.key)
  if (s.phase === 'ready') return Promise.resolve()
  if (loads.has(m.key)) return loads.get(m.key).p
  Object.assign(s, { phase: 'loading', loaded: 0, total: 0, mLoaded: 0, mTotal: 0, error: '' })
  const l = {}
  l.p = new Promise((res, rej) => { l.res = res; l.rej = rej })
  l.p.catch(() => {})
  loads.set(m.key, l)
  w().postMessage({ type: 'load', model: spec(m), urls: urls() })
  return l.p
}

// 同一时间只跑一张，后来的排队
let chain = Promise.resolve()
export function recognize(blob, o) {
  const job = chain.then(async () => {
    await prepare(o.model)
    state.busy = true; state.step = '检测文字位置…'
    try {
      const bitmap = await createImageBitmap(blob)
      const id = ++seq
      const p = new Promise((res, rej) => waits.set(id, { res, rej }))
      w().postMessage({ type: 'run', id, bitmap, model: spec(modelOf(o.model)), urls: urls(), limit: o.level, minScore: o.minScore }, [bitmap])
      return await p
    } finally { state.busy = false; state.step = '' }
  })
  chain = job.catch(() => {})
  return job
}

/* ---------------- 排版 ---------------- */
const cx = l => (l.pts[0][0] + l.pts[1][0] + l.pts[2][0] + l.pts[3][0]) / 4
const cy = l => (l.pts[0][1] + l.pts[1][1] + l.pts[2][1] + l.pts[3][1]) / 4
const lh = l => Math.hypot(l.pts[3][0] - l.pts[0][0], l.pts[3][1] - l.pts[0][1])
const x0 = l => Math.min(l.pts[0][0], l.pts[3][0])
const x1 = l => Math.max(l.pts[1][0], l.pts[2][0])
const CJK = /[⺀-鿿豈-﫿＀-￯　-〿]/

// 按阅读顺序排序，并把同一行（纵向重叠过半）的框归成一行
const lw = l => Math.hypot(l.pts[1][0] - l.pts[0][0], l.pts[1][1] - l.pts[0][1])
const vertical = l => lh(l) >= 1.5 * lw(l) && l.text.length > 1

export function rows(lines) {
  const all = lines.map((l, i) => ({ l, i }))
  // 竖排：每个竖框是一列；检测有时会把列尾一两个字切成单独的小方框，按位置并回所在的列
  const cols = all.filter(it => vertical(it.l)).map(it => ({ items: [it], x0: x0(it.l), x1: x1(it.l), y0: Math.min(it.l.pts[0][1], it.l.pts[1][1]), y1: Math.max(it.l.pts[2][1], it.l.pts[3][1]) }))
  const used = new Set(cols.map(c => c.items[0]))
  for (const it of all) {
    if (used.has(it) || lh(it.l) >= 1.5 * lw(it.l) || it.l.text.length > 2) continue
    const c = cols.find(c => {
      const ov = Math.min(c.x1, x1(it.l)) - Math.max(c.x0, x0(it.l)), w = c.x1 - c.x0
      const top = Math.min(it.l.pts[0][1], it.l.pts[1][1]), bot = Math.max(it.l.pts[2][1], it.l.pts[3][1])
      return ov > 0.5 * Math.min(w, lw(it.l)) && (top - c.y1 < w * 1.5 && bot - c.y0 > -w * 1.5)
    })
    if (c) { c.items.push(it); used.add(it); c.y0 = Math.min(c.y0, cy(it.l)); c.y1 = Math.max(c.y1, cy(it.l)) }
  }
  const s = all.filter(it => !used.has(it)).sort((a, b) => cy(a.l) - cy(b.l))
  const out = []
  for (const it of s) {
    const row = out[out.length - 1]
    if (row && Math.abs(cy(it.l) - row.y) < Math.min(lh(it.l), row.h) * 0.5) {
      row.items.push(it)
      row.y = (row.y * (row.items.length - 1) + cy(it.l)) / row.items.length
    } else out.push({ y: cy(it.l), h: lh(it.l), items: [it] })
  }
  for (const r of out) r.items.sort((a, b) => cx(a.l) - cx(b.l))
  // 竖排的列放在横排内容之后，按从右往左的阅读顺序
  cols.sort((a, b) => b.x0 - a.x0)
  for (const c of cols) out.push({ y: Infinity, h: c.x1 - c.x0, items: c.items.sort((a, b) => cy(a.l) - cy(b.l)), vertical: true })
  return out
}

// 同一行内：离得远的框用空格隔开（表格的列），中文挨着的直接拼
function joinRow(items, vert) {
  if (vert) return items.map(it => it.l.text).join('')
  let t = ''
  items.forEach(({ l }, k) => {
    if (k) {
      const p = items[k - 1].l, gap = x0(l) - x1(p), h = Math.min(lh(l), lh(p))
      if (gap > h * 1.5) t += '    '
      else if (gap > h * 0.3 || !(CJK.test(t.slice(-1)) && CJK.test(l.text[0]))) t += ' '
    }
    t += l.text
  })
  return t
}

export function compose(lines, layout) {
  const rs = rows(lines)
  if (layout !== 'para') return rs.map(r => joinRow(r.items, r.vertical)).join('\n')
  // 合并段落：行距明显变大，或上一行比较短（段尾）就另起一段
  const W = Math.max(0, ...lines.map(x1)) - Math.min(Infinity, ...lines.map(x0))
  let out = ''
  rs.forEach((r, k) => {
    const t = joinRow(r.items, r.vertical)
    if (k) {
      const p = rs[k - 1], gap = r.y - p.y
      const pEnd = Math.max(...p.items.map(i => x1(i.l))), pStart = Math.min(...p.items.map(i => x0(i.l)))
      const brk = gap > Math.max(r.h, p.h) * 2.2 || (pEnd - pStart) < W * 0.7 || /[。！？：.!?:]$/.test(out) && (pEnd - pStart) < W * 0.9
      if (brk) out += '\n'
      else if (!(CJK.test(out.slice(-1)) && CJK.test(t[0]))) out += ' '
    }
    out += t
  })
  return out
}

// 识别结果按阅读顺序排好（逐行列表、导出 JSON 都用这个顺序）
export const ordered = lines => rows(lines).flatMap(r => r.items.map(it => it.l))
