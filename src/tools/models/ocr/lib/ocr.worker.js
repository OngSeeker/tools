// OCR 推理 Worker：PaddleOCR PP-OCRv4（检测 DB + 识别 SVTR-CTC），用 onnxruntime-web 的 WASM 后端跑
// 流程：整图 → 检测模型出文字概率图 → 连通域 + 最小外接矩形 → 逐行裁剪拉正 → 识别模型 → CTC 解码
import * as ort from 'onnxruntime-web/wasm'

let wasmReady = null
const models = {} // key → Promise<{ det, rec, keys, post }>

const post = (m, t) => self.postMessage(m, t || [])

// 带进度的下载：几个文件合在一起算总进度
async function fetchAll(list, tag) {
  const got = list.map(() => 0), total = list.map(f => f.size || 0)
  const report = () => post({ type: 'progress', tag, loaded: got.reduce((a, b) => a + b, 0), total: total.reduce((a, b) => a + b, 0) })
  return Promise.all(list.map(async (f, i) => {
    const r = await fetch(f.url)
    if (!r.ok) throw new Error(`模型下载失败（HTTP ${r.status}），请确认已执行 npm run models`)
    const len = +r.headers.get('content-length')
    if (len && !r.headers.get('content-encoding')) total[i] = len
    const reader = r.body.getReader(), parts = []
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      parts.push(value); got[i] += value.length; report()
    }
    got[i] = total[i] = Math.max(got[i], total[i]); report()
    const out = new Uint8Array(got[i])
    let o = 0
    for (const p of parts) { out.set(p, o); o += p.length }
    return out
  }))
}

// WASM 运行时所有模型共用，只加载一次
function loadWasm(urls) {
  wasmReady ||= (async () => {
    ort.env.wasm.wasmPaths = { wasm: urls.wasm, mjs: urls.mjs }
    ort.env.wasm.numThreads = 1
    const [buf] = await fetchAll([{ url: urls.wasm, size: 14.8e6 }], 'wasm')
    ort.env.wasm.wasmBinary = buf
  })().catch(e => { wasmReady = null; throw e })
  return wasmReady
}

function loadModel(m, urls) {
  models[m.key] ||= (async () => {
    await loadWasm(urls)
    const [detBuf, recBuf, dictBuf] = await fetchAll([
      { url: m.det, size: m.detSize }, { url: m.rec, size: m.recSize }, { url: m.dict, size: 0 },
    ], m.key)
    const so = { executionProviders: ['wasm'], graphOptimizationLevel: 'all' }
    const det = await ort.InferenceSession.create(detBuf, so)
    const rec = await ort.InferenceSession.create(recBuf, so)
    const dict = JSON.parse(new TextDecoder().decode(dictBuf))
    // CTC：0 号是空白，最后补一个空格（Paddle 的 use_space_char）
    return { det, rec, keys: ['', ...dict, ' '], post: m.post }
  })().catch(e => { delete models[m.key]; throw e })
  return models[m.key]
}

/* ---------------- 检测 ---------------- */
const MIN_SIZE = 3

function canvas(w, h) {
  const c = new OffscreenCanvas(w, h)
  return [c, c.getContext('2d', { willReadFrequently: true })]
}

// 图像 → NCHW 浮点张量（BGR 通道顺序，与 Paddle 训练时 cv2 读图一致）
function toTensor(data, w, h, mean, std) {
  const n = w * h, f = new Float32Array(3 * n)
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    f[i] = (data[p + 2] / 255 - mean[0]) / std[0]
    f[n + i] = (data[p + 1] / 255 - mean[1]) / std[1]
    f[2 * n + i] = (data[p] / 255 - mean[2]) / std[2]
  }
  return f
}

async function detect(M, bmp, limit) {
  const { det } = M
  const W = bmp.width, H = bmp.height
  const r = Math.max(W, H) > limit ? limit / Math.max(W, H) : 1
  const rw = Math.max(32, Math.round(W * r / 32) * 32), rh = Math.max(32, Math.round(H * r / 32) * 32)
  const [, ctx] = canvas(rw, rh)
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, rw, rh) // 透明 PNG 按白底处理
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bmp, 0, 0, rw, rh)
  const t = toTensor(ctx.getImageData(0, 0, rw, rh).data, rw, rh, [0.485, 0.456, 0.406], [0.229, 0.224, 0.225])
  const out = await det.run({ [det.inputNames[0]]: new ort.Tensor('float32', t, [1, 3, rh, rw]) })
  const pred = out[det.outputNames[0]].data
  const boxes = boxesFrom(pred, rw, rh, M.post)
  const sx = W / rw, sy = H / rh
  return boxes.map(b => ({ ...b, pts: b.pts.map(([x, y]) => [Math.min(W, Math.max(0, x * sx)), Math.min(H, Math.max(0, y * sy))]) }))
}

// 概率图 → 旋转矩形框（相当于 Paddle 的 DBPostProcess：findContours + minAreaRect + unclip）
function boxesFrom(pred, w, h, DET) {
  const n = w * h, lab = new Int32Array(n), stack = new Int32Array(n)
  const res = []
  let id = 0
  for (let s = 0; s < n; s++) {
    if (lab[s] || pred[s] <= DET.thresh) continue
    id++
    // 4 邻域泛洪，顺便记下每一行的最左 / 最右像素
    const rows = new Map()
    let sp = 0, cnt = 0
    stack[sp++] = s; lab[s] = id
    while (sp) {
      const p = stack[--sp], x = p % w, y = (p - x) / w
      cnt++
      const r = rows.get(y)
      if (!r) rows.set(y, [x, x]); else { if (x < r[0]) r[0] = x; if (x > r[1]) r[1] = x }
      if (x > 0 && !lab[p - 1] && pred[p - 1] > DET.thresh) { lab[p - 1] = id; stack[sp++] = p - 1 }
      if (x < w - 1 && !lab[p + 1] && pred[p + 1] > DET.thresh) { lab[p + 1] = id; stack[sp++] = p + 1 }
      if (y > 0 && !lab[p - w] && pred[p - w] > DET.thresh) { lab[p - w] = id; stack[sp++] = p - w }
      if (y < h - 1 && !lab[p + w] && pred[p + w] > DET.thresh) { lab[p + w] = id; stack[sp++] = p + w }
    }
    if (cnt < 4) continue
    const pts = []
    for (const [y, [a, b]] of rows) pts.push([a, y], [b + 1, y], [a, y + 1], [b + 1, y + 1])
    let rect = minRect(hull(pts))
    if (Math.min(rect.a, rect.b) * 2 < MIN_SIZE) continue
    if (score(pred, w, h, rect) < DET.boxThresh) continue
    // unclip：DB 的概率图是缩进过的文字区域，按 面积×比例/周长 往外扩
    const A = 2 * rect.a, B = 2 * rect.b
    const d = A * B * DET.unclip / (2 * (A + B))
    rect = { ...rect, a: rect.a + d, b: rect.b + d }
    if (Math.min(rect.a, rect.b) * 2 < MIN_SIZE + 2) continue
    res.push(toBox(rect))
  }
  return res
}

function hull(p) {
  p.sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
  const lo = [], up = []
  for (const q of p) { while (lo.length > 1 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q) }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (up.length > 1 && cross(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q) }
  return lo.slice(0, -1).concat(up.slice(0, -1))
}

// 旋转卡壳求最小面积外接矩形：c 中心，u 单位方向，a / b 沿 u / 垂直方向的半长
function minRect(h) {
  let best = null
  for (let i = 0; i < h.length; i++) {
    const p = h[i], q = h[(i + 1) % h.length]
    const L = Math.hypot(q[0] - p[0], q[1] - p[1])
    if (!L) continue
    const ux = (q[0] - p[0]) / L, uy = (q[1] - p[1]) / L
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity
    for (const [x, y] of h) {
      const s = x * ux + y * uy, t = -x * uy + y * ux
      if (s < a0) a0 = s; if (s > a1) a1 = s; if (t < b0) b0 = t; if (t > b1) b1 = t
    }
    const area = (a1 - a0) * (b1 - b0)
    if (!best || area < best.area) {
      const sc = (a0 + a1) / 2, tc = (b0 + b1) / 2
      best = { area, cx: sc * ux - tc * uy, cy: sc * uy + tc * ux, ux, uy, a: (a1 - a0) / 2, b: (b1 - b0) / 2 }
    }
  }
  return best || { area: 0, cx: 0, cy: 0, ux: 1, uy: 0, a: 0, b: 0 }
}

// 框内概率均值（Paddle 的 box_score_fast）
function score(pred, w, h, r) {
  const ext = Math.abs(r.a * r.ux) + Math.abs(r.b * r.uy), eyt = Math.abs(r.a * r.uy) + Math.abs(r.b * r.ux)
  const x0 = Math.max(0, Math.floor(r.cx - ext)), x1 = Math.min(w - 1, Math.ceil(r.cx + ext))
  const y0 = Math.max(0, Math.floor(r.cy - eyt)), y1 = Math.min(h - 1, Math.ceil(r.cy + eyt))
  let s = 0, c = 0
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dx = x + 0.5 - r.cx, dy = y + 0.5 - r.cy
      if (Math.abs(dx * r.ux + dy * r.uy) > r.a || Math.abs(-dx * r.uy + dy * r.ux) > r.b) continue
      s += pred[y * w + x]; c++
    }
  }
  return c ? s / c : 0
}

// 规整成 左上 / 右上 / 右下 / 左下：u 取更接近水平的那条边，朝右；v 朝下
function toBox(r) {
  let { ux, uy, a, b } = r
  if (Math.abs(ux) < Math.abs(uy)) { [ux, uy] = [-uy, ux]; [a, b] = [b, a] }
  if (ux < 0) { ux = -ux; uy = -uy }
  const vx = -uy, vy = ux
  const P = (su, sv) => [r.cx + su * a * ux + sv * b * vx, r.cy + su * a * uy + sv * b * vy]
  return { pts: [P(-1, -1), P(1, -1), P(1, 1), P(-1, 1)] }
}

/* ---------------- 识别 ---------------- */
const REC_H = 48, REC_MAX_W = 3200, BATCH = 6

// 把一个框拉正裁出来，高度缩放到 48；竖排（高 ≥ 1.5 倍宽）的逆时针转 90° 再识别
function crop(bmp, pts) {
  const [tl, tr, , bl] = pts
  const sub = (p, q) => [p[0] - q[0], p[1] - q[1]]
  let O = tl, X = sub(tr, tl), Y = sub(bl, tl)
  let W = Math.hypot(...X), H = Math.hypot(...Y)
  if (H >= 1.5 * W) { O = tr; X = sub(bl, tl); Y = sub(tl, tr);[W, H] = [H, W] }
  const ow = Math.max(8, Math.min(REC_MAX_W, Math.round(W * REC_H / Math.max(1, H))))
  // 目标像素 d 对应源图 O + A·d，A = [X/ow, Y/48]；画布要的是源 → 目标，即 A 的逆
  const a = X[0] / ow, b = X[1] / ow, c = Y[0] / REC_H, d = Y[1] / REC_H
  const det_ = a * d - b * c
  const ia = d / det_, ib = -b / det_, ic = -c / det_, id = a / det_
  const [, ctx] = canvas(ow, REC_H)
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, ow, REC_H)
  ctx.imageSmoothingQuality = 'high'
  ctx.setTransform(ia, ib, ic, id, -(ia * O[0] + ic * O[1]), -(ib * O[0] + id * O[1]))
  ctx.drawImage(bmp, 0, 0)
  return { w: ow, data: ctx.getImageData(0, 0, ow, REC_H).data }
}

function decode(keys, probs, T, C, off) {
  // 识别模型输出可能已经过 softmax，也可能是 logits；看第一帧之和判断
  let sum0 = 0
  for (let k = 0; k < C; k++) sum0 += probs[off + k]
  const isProb = Math.abs(sum0 - 1) < 0.05
  let text = '', conf = 0, n = 0, prev = -1
  for (let t = 0; t < T; t++) {
    const o = off + t * C
    let bi = 0, bv = probs[o]
    for (let k = 1; k < C; k++) if (probs[o + k] > bv) { bv = probs[o + k]; bi = k }
    if (bi && bi !== prev) {
      let p = bv
      if (!isProb) { let s = 0; for (let k = 0; k < C; k++) s += Math.exp(probs[o + k] - bv); p = 1 / s }
      text += keys[bi] ?? ''; conf += p; n++
    }
    prev = bi
  }
  return { text, score: n ? conf / n : 0 }
}

async function recognize(M, bmp, boxes) {
  const { rec, keys } = M
  const crops = boxes.map((b, i) => ({ i, ...crop(bmp, b.pts) }))
  crops.sort((x, y) => x.w - y.w) // 宽度相近的放一批，少补白
  const res = new Array(boxes.length)
  for (let s = 0; s < crops.length; s += BATCH) {
    const g = crops.slice(s, s + BATCH), mw = g[g.length - 1].w, n = REC_H * mw
    const t = new Float32Array(g.length * 3 * n) // 补白部分为 0（归一化后的中灰），与 Paddle 一致
    g.forEach((c, j) => {
      for (let y = 0; y < REC_H; y++) {
        for (let x = 0; x < c.w; x++) {
          const p = (y * c.w + x) * 4, q = j * 3 * n + y * mw + x
          t[q] = c.data[p + 2] / 127.5 - 1
          t[q + n] = c.data[p + 1] / 127.5 - 1
          t[q + 2 * n] = c.data[p] / 127.5 - 1
        }
      }
    })
    const out = (await rec.run({ [rec.inputNames[0]]: new ort.Tensor('float32', t, [g.length, 3, REC_H, mw]) }))[rec.outputNames[0]]
    const [, T, C] = out.dims
    g.forEach((c, j) => { res[c.i] = decode(keys, out.data, T, C, j * T * C) })
    post({ type: 'step', done: Math.min(s + BATCH, crops.length), total: crops.length })
  }
  return res
}

self.onmessage = async ({ data: m }) => {
  try {
    if (m.type === 'load') {
      await loadModel(m.model, m.urls)
      post({ type: 'ready', key: m.model.key })
    } else if (m.type === 'run') {
      const M = await loadModel(m.model, m.urls)
      const t0 = performance.now()
      const bmp = m.bitmap
      const boxes = await detect(M, bmp, m.limit)
      post({ type: 'step', done: 0, total: boxes.length })
      const texts = boxes.length ? await recognize(M, bmp, boxes) : []
      const lines = boxes.map((b, i) => ({ pts: b.pts.map(p => p.map(v => Math.round(v * 10) / 10)), text: texts[i].text, score: Math.round(texts[i].score * 1000) / 1000 }))
        .filter(l => l.text.trim() && l.score >= m.minScore)
      bmp.close()
      post({ type: 'result', id: m.id, lines, ms: Math.round(performance.now() - t0) })
    }
  } catch (e) {
    post({ type: 'error', id: m.id, key: m.model?.key, message: String(e?.message || e) })
  }
}
