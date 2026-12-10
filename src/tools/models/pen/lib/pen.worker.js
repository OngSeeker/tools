// PenGPT Worker：下载并缓存模型，在后台逐笔生成，边生成边把笔迹点发回页面
// 收：{ type:'load', kind:'hand'|'sketch', files:{ model, words? } }
//     { type:'write', id, text, writer, temperature, topK, seed }
//     { type:'draw', id, text, n, source, temperature, topK, seed, tune:{ guidance, ink, strokes } }
//     { type:'tune', tune }  生成中途调整，后面的笔画按新参数画
//     { type:'pause', on } / { type:'cancel' }
// 发：{ type:'progress', kind, got, total } / { type:'ready', kind, names, fast, hint, guided }
//     { type:'points', id, k, points } / { type:'newline', id } / { type:'done', id, ms } / { type:'error', id?, kind?, message }
import { Pen, Words, npz, accelerate, mulberry } from './engine.js'

const CACHE = 'pixelkit-pen-v1'
const held = {} // kind → Promise<pen>
const said = new Map() // 文字 → 向量，同一句不重复编码
const live = {}
let job = 0, paused = false, wake = () => {}

// 整个文件下载（带进度），存进 Cache Storage，下次打开不再下载
async function bytesOf(url, report) {
  const store = await caches.open(CACHE).catch(() => null)
  const hit = store && await store.match(url)
  if (hit) return new Uint8Array(await hit.arrayBuffer())
  const r = await fetch(url)
  if (!r.ok) throw new Error(`模型文件 ${url.split('/').pop()} 不存在（HTTP ${r.status}），请先运行 npm run models`)
  const total = +r.headers.get('content-length') || 0, chunks = []
  let got = 0
  for (const reader = r.body.getReader(); ;) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    report(got += value.length, total)
  }
  const bytes = new Uint8Array(await new Blob(chunks).arrayBuffer())
  if (store) store.put(url, new Response(bytes)).catch(() => {})
  return bytes
}

function load(kind, files) {
  if (held[kind]) return held[kind]
  const urls = Object.values(files), got = {}
  const report = url => (n, total) => {
    got[url] = [n, total]
    const [a, b] = Object.values(got).reduce(([x, y], [c, d]) => [x + c, y + d], [0, 0])
    postMessage({ type: 'progress', kind, got: a, total: b, files: urls.length })
  }
  held[kind] = (async () => {
    const [m, w] = await Promise.all([bytesOf(files.model, report(files.model)), files.words && bytesOf(files.words, report(files.words))])
    const pen = await accelerate(new Pen(await npz(m.buffer))).catch(e => { throw e })
    if (w) {
      const words = new Words(await npz(w.buffer))
      pen.encoder = text => said.get(text) || said.set(text, words.encode(text)).get(text)
    }
    return pen
  })()
  held[kind].catch(() => { delete held[kind] })
  return held[kind]
}

self.onmessage = async ({ data: m }) => {
  try {
    if (m.type === 'pause') { paused = m.on; if (!paused) wake(); return }
    if (m.type === 'tune') { Object.assign(live, m.tune); return }
    if (m.type === 'cancel') { job++; paused = false; wake(); return }
    if (m.type === 'load') {
      const pen = await load(m.kind, m.files)
      postMessage({ type: 'ready', kind: m.kind, names: pen.writers.slice(1), fast: typeof WebAssembly === 'object' && !!pen.w && Object.values(pen.w).some(W => W && W.p !== undefined), hint: !!pen.hint, guided: !!pen.label_drop })
      return
    }
    const id = ++job
    paused = false; wake()
    const pen = await held[m.type === 'write' ? 'hand' : 'sketch']
    if (!pen) throw new Error('模型还没加载')
    const t0 = performance.now()
    const n = m.n || 1
    const rng = mulberry(m.seed || 0)
    if (m.type === 'draw') { for (const k of Object.keys(live)) delete live[k]; Object.assign(live, m.tune) }
    // 手写按换行分段，每段之间发一个 newline
    const parts = m.type === 'draw' ? Array.from({ length: n }, () => m.text) : m.text.split('\n')
    for (let k = 0; k < parts.length; k++) {
      if (m.type === 'write' && k) postMessage({ type: 'newline', id: m.id })
      const made = m.type === 'draw'
        ? pen.draw(m.text, m.source || '', m.temperature, m.topK || null, rng, null, null, null, live)
        : pen.write(parts[k], m.writer || '', m.temperature, m.topK || null, m.seed || 0)
      for await (const points of made) {
        if (paused) await new Promise(go => { wake = go })
        if (id !== job) return
        postMessage({ type: 'points', id: m.id, k, points }, [points.buffer])
      }
    }
    if (id === job) postMessage({ type: 'done', id: m.id, ms: performance.now() - t0 })
  } catch (e) {
    postMessage({ type: 'error', id: m.id, kind: m.kind, message: e.message || String(e) })
  }
}
