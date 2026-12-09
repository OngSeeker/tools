// 生成流程：图片（多格式 + 目标大小）与视频（MediaRecorder / GIF 动图 / PNG 序列）

import { enc, tick, concat, fmtBytes, makeZip } from '@/shared/bytes.js'
import { scene, canvasPainter, svgPainter } from './scene.js'
import { IMG } from './formats.js'
import {
  MAX_AREA, MAX_SIDE, overCanvasLimit, canvasBytes, rgba,
  encBMP, encTIFF, encICO, gifIndices, gifStart, gifFrame, padTo,
} from './encoders.js'

function fullCanvas(s, W, H, fmtLabel) {
  if (overCanvasLimit(W, H))
    throw new Error(`尺寸 ${W}×${H} 超出浏览器画布上限（单边 ≤ ${MAX_SIDE}，总像素 ≤ ${(MAX_AREA / 1e8).toFixed(2)} 亿）；SVG 不受此限制`)
  const c = document.createElement('canvas'); c.width = W; c.height = H
  const ctx = c.getContext('2d')
  if (!ctx) throw new Error('无法创建画布（可能内存不足）')
  scene(canvasPainter(ctx, 1), W, H, s, fmtLabel)
  return c
}

async function encodeImage(s, f, W, H) {
  if (f.id === 'svg') {
    const p = svgPainter(W, H)
    scene(p, W, H, s, f.label)
    return { bytes: enc.encode(p.out()) }
  }
  const c = fullCanvas(s, W, H, f.label)
  switch (f.id) {
    case 'png': return { bytes: await canvasBytes(c, 'image/png'), c }
    case 'jpeg': case 'webp': case 'avif': return { bytes: await canvasBytes(c, f.mime, s.quality / 100), c }
    case 'bmp': return { bytes: encBMP(rgba(c), W, H) }
    case 'tiff': return { bytes: encTIFF(rgba(c), W, H) }
    case 'ico': return { bytes: encICO(await canvasBytes(c, 'image/png'), W, H) }
    case 'gif': {
      const o = gifStart(W, H, false)
      gifFrame(o, gifIndices(rgba(c), W, H), W, H, 0)
      o.u8(0x3B)
      return { bytes: o.out() }
    }
  }
}

const seqPart = s => (s.seqFile ? '_' + s.seqFile : '')

/**
 * s: { w, h, pattern, c1, c2, label, guides, formats: string[], quality, target, seq?, seqFile? }
 * ui: { status(text, frac), add(result) }   result = { name, blob, sub, tone }
 * 返回要下载的 { blob, name }
 */
export async function generateImages(s, ui) {
  const files = await imageFiles(s, ui)
  if (files.length === 1) return files[0]
  if (files.length > 1) {
    const name = `test_${s.w}x${s.h}_${s.pattern}${seqPart(s)}_${files.length}formats.zip`, blob = makeZip(files)
    ui.add({ name, blob, sub: `${files.length} 个文件打包 · ${fmtBytes(blob.size)}` })
    return { name, blob }
  }
  return null
}

async function imageFiles(s, ui) {
  const W = s.w, H = s.h, target = s.target
  const fmts = IMG.filter(f => s.formats.includes(f.id))
  const files = []
  for (let i = 0; i < fmts.length; i++) {
    const f = fmts[i]
    ui.status(`正在生成 ${f.label}（${i + 1}/${fmts.length}）`, i / fmts.length)
    await tick()
    const name = `test_${W}x${H}_${s.pattern}${seqPart(s)}${target ? '_' + fmtBytes(target).replace(/\s|\./g, '') : ''}.${f.ext}`
    try {
      let { bytes, c } = await encodeImage(s, f, W, H)
      let note = '', tone = ''
      if (f.id === 'ico' && (W > 256 || H > 256)) { note = 'ICO 标准最大 256×256 · '; tone = 'warn' }
      if (target) {
        if (bytes.length > target && f.lossy && c) {
          let lo = 0, hi = s.quality / 100, best = null, bestQ = 0
          for (let k = 0; k < 9; k++) {
            const mid = (lo + hi) / 2, b = await canvasBytes(c, f.mime, mid)
            if (b.length <= target) { best = b; bestQ = mid; lo = mid } else hi = mid
            ui.status(`${f.label}：搜索满足目标大小的质量（${k + 1}/9）`, (i + (k + 1) / 10) / fmts.length)
          }
          if (best) { bytes = best; note += `质量自动降至 ${Math.round(bestQ * 100)}% · ` }
        }
        if (bytes.length > target) { note += `最小只能到 ${fmtBytes(bytes.length)}，大于目标`; tone = 'warn' }
        else {
          const natural = bytes.length
          bytes = concat(padTo(f.id === 'ico' || f.id === 'tiff' ? 'raw' : f.id, bytes, target - natural))
          note += `${fmtBytes(natural)} → 精确填充 ${bytes.length.toLocaleString()} B`
          tone = tone || 'good'
        }
      }
      const blob = new Blob([bytes], { type: f.mime })
      files.push({ name, bytes, blob })
      ui.add({ name, blob, sub: `${W}×${H} · ${fmtBytes(bytes.length)}${note ? ' · ' + note : ''}`, tone })
    } catch (e) {
      ui.add({ name: name.replace(/\.\w+$/, '') + '（失败）.' + f.ext, blob: null, sub: String(e.message || e), tone: 'warn' })
    }
  }
  return files
}

/**
 * 批量：每个序号生成一份（图片可多格式），全部打包成一个 ZIP。
 * seqs: buildSeq() 的结果 [{ text, file }]
 */
export async function generateBatch(s, ui, seqs) {
  const n = seqs.length, files = []
  let total = 0, failed = 0
  for (let i = 0; i < n; i++) {
    const q = seqs[i]
    const sub = {
      status: (t, f) => ui.status(`[${i + 1}/${n}] 序号 ${q.text} · ${t}`, (i + Math.min(1, f)) / n),
      add: r => { if (!r.blob) { failed++; ui.add(r) } }, // 批量时只记录失败项，成功的统一进 ZIP
    }
    const one = { ...s, seq: q.text, seqFile: q.file }
    const got = s.mode === 'image' ? await imageFiles(one, sub) : [await generateVideo(one, sub)]
    if (s.mode !== 'image' && i < n - 1) await new Promise(r => setTimeout(r, 300)) // 让录制器 / 音频上下文完全释放
    for (const f of got) {
      const bytes = f.bytes || new Uint8Array(await f.blob.arrayBuffer())
      total += bytes.length
      if (total > 0xFFFFFFF0) throw new Error('打包内容超过 4GB，请减少数量或降低尺寸 / 码率')
      files.push({ name: f.name, bytes })
    }
    await tick()
  }
  if (!files.length) return null
  const tag = s.mode === 'image' ? `${s.w}x${s.h}_${s.pattern}` : `${s.w}x${s.h}_${s.fps}fps_${s.dur}s`
  const name = `test_${tag}_batch_${seqs[0].file}-${seqs[n - 1].file}.zip`, blob = makeZip(files)
  ui.add({ name, blob, sub: `批量 ${n} 个序号 · ${files.length} 个文件${failed ? ` · ${failed} 个失败` : ''} · ${fmtBytes(blob.size)}`, tone: failed ? 'warn' : 'good' })
  return { name, blob }
}

/**
 * s: 画面参数 + { fps, dur, bps, audio, target, vf }
 * vf: detectFormats() 给出的视频格式对象
 */
export async function generateVideo(s, ui) {
  const W = s.w, H = s.h, vf = s.vf
  if (!vf) throw new Error('当前浏览器没有可用的视频格式')
  if (overCanvasLimit(W, H)) throw new Error('尺寸超出浏览器画布上限')
  const base = `test_${W}x${H}_${s.fps}fps_${s.dur}s_${s.pattern}${seqPart(s)}`

  if (vf.id === 'gif' || vf.id === 'pngseq') {
    const c = document.createElement('canvas'); c.width = W; c.height = H
    const ctx = c.getContext('2d', { willReadFrequently: true })
    const gfps = vf.id === 'gif' ? Math.min(s.fps, 50) : s.fps
    const n = Math.max(1, Math.round(s.dur * gfps)), delay = Math.max(2, Math.round(100 / gfps))
    const o = vf.id === 'gif' ? gifStart(W, H, true) : null, pngs = []
    for (let i = 0; i < n; i++) {
      scene(canvasPainter(ctx, 1), W, H, s, vf.label, i / gfps, gfps)
      if (o) gifFrame(o, gifIndices(ctx.getImageData(0, 0, W, H).data, W, H), W, H, delay)
      else pngs.push({ name: `frame_${String(i + 1).padStart(5, '0')}.png`, bytes: await canvasBytes(c, 'image/png') })
      ui.status(`正在编码第 ${i + 1}/${n} 帧`, (i + 1) / n)
      await tick()
    }
    let blob, name
    if (o) { o.u8(0x3B); blob = new Blob([o.out()], { type: 'image/gif' }); name = base + '.gif' }
    else { blob = makeZip(pngs); name = base + '_png.zip' }
    ui.add({ name, blob, sub: `${W}×${H} · ${n} 帧 @ ${gfps} fps · ${fmtBytes(blob.size)}` })
    return { name, blob }
  }

  // MediaRecorder 实时录制
  const frames = Math.max(1, Math.round(s.dur * s.fps))
  const c = document.createElement('canvas'); c.width = W; c.height = H
  c.style.cssText = 'position:fixed;left:0;top:0;width:2px;height:2px;opacity:0.01;pointer-events:none'
  document.body.appendChild(c)
  const ctx = c.getContext('2d')
  const draw = t => scene(canvasPainter(ctx, 1), W, H, s, vf.label, t, s.fps)
  draw(0)
  const stream = c.captureStream(s.fps)
  let actx = null, gain = null, mime = vf.mime
  if (s.audio && vf.amime) {
    actx = new AudioContext()
    await actx.resume()
    const dest = actx.createMediaStreamDestination(), osc = actx.createOscillator()
    gain = actx.createGain(); gain.gain.value = 0; osc.frequency.value = 1000
    osc.connect(gain).connect(dest); osc.start()
    stream.addTrack(dest.stream.getAudioTracks()[0])
    mime = vf.amime
  }
  const bps = Math.round(s.bps)
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: bps, audioBitsPerSecond: 128000 })
  const chunks = []
  rec.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data) }
  const stopped = new Promise(r => { rec.onstop = r })
  rec.start(500)
  const t0 = performance.now()
  if (gain) {
    const a0 = actx.currentTime
    for (let k = 0; k <= s.dur; k++) { gain.gain.setValueAtTime(0.5, a0 + k); gain.gain.setValueAtTime(0, a0 + k + 0.1) }
  }
  await new Promise(res => {
    let last = -1
    const step = () => {
      const el = (performance.now() - t0) / 1000
      if (el >= s.dur) return res()
      const f = Math.min(frames - 1, Math.floor(el * s.fps))
      if (f !== last) { last = f; draw(f / s.fps) }
      ui.status(`正在录制 ${vf.label}  ${el.toFixed(1)} / ${s.dur} 秒`, el / s.dur)
      setTimeout(step, 4)
    }
    step()
  })
  rec.stop()
  await stopped
  stream.getTracks().forEach(t => t.stop())
  if (actx) await actx.close()
  c.remove()
  if (!chunks.length) throw new Error(`${vf.label} 编码器没有输出数据，请换一种格式试试`)

  let bytes = new Uint8Array(await new Blob(chunks).arrayBuffer()), note = '', tone = ''
  if (s.target) {
    if (bytes.length > s.target) { note = ` · 编码器输出 ${fmtBytes(bytes.length)}，超出目标`; tone = 'warn' }
    else {
      const nat = bytes.length
      bytes = concat(padTo(vf.box, bytes, s.target - nat))
      note = ` · ${fmtBytes(nat)} → 精确填充 ${bytes.length.toLocaleString()} B`; tone = 'good'
    }
  }
  const blob = new Blob([bytes], { type: mime.split(';')[0] }), name = base + '.' + vf.ext
  ui.add({ name, blob, sub: `${W}×${H} · ${s.fps}fps · ${s.dur}s · ${(bps / 1e6).toFixed(2)}Mbps${actx ? ' · 含音轨' : ''} · ${fmtBytes(bytes.length)}${note}`, tone })
  return { name, blob }
}
