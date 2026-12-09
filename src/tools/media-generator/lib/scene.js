// 测试画面：同一个场景函数同时用于 Canvas（预览 / 位图 / 视频帧）和 SVG 输出

export const FONT = 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "PingFang SC", "Microsoft YaHei", sans-serif'
export const MONO = 'ui-monospace, "SF Mono", Menlo, Consolas, monospace'

const gcd = (a, b) => { while (b) [a, b] = [b, a % b]; return a }

export function ratioText(a, b) {
  const g = gcd(a, b), x = a / g, y = b / g
  if (x <= 64 && y <= 64) return `${x}:${y}`
  const r = a / b
  for (const [p, q] of [[1, 1], [4, 3], [3, 2], [16, 9], [16, 10], [21, 9], [2, 1], [5, 4], [4, 5], [3, 4], [2, 3], [9, 16], [9, 21]])
    if (Math.abs(r / (p / q) - 1) < 0.01) return `≈${p}:${q}`
  return r >= 1 ? r.toFixed(2) + ':1' : '1:' + (1 / r).toFixed(2)
}

function niceStep(v) {
  if (v <= 1) return 1
  const e = 10 ** Math.floor(Math.log10(v)), n = v / e
  return (n < 1.5 ? 1 : n < 3.5 ? 2 : n < 7.5 ? 5 : 10) * e
}

function luminance(hex) {
  const n = parseInt(hex.slice(1), 16)
  return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255
}

export function timecode(t, fps) {
  const f = Math.floor(t * fps + 1e-6), fr = f % Math.round(fps), s = Math.floor(f / fps)
  const z = n => String(n).padStart(2, '0')
  return `${z(Math.floor(s / 3600))}:${z(Math.floor(s / 60) % 60)}:${z(s % 60)}:${z(fr)}`
}

const measureCtx = document.createElement('canvas').getContext('2d')
const fontStr = (size, weight, mono) => `${weight} ${size}px ${mono ? MONO : FONT}`
function measure(str, size, weight, mono) {
  measureCtx.font = fontStr(size, weight, mono)
  return measureCtx.measureText(str).width
}

const noiseCache = { key: '', data: null }
function noiseData(ctx, W, H) {
  const key = W + 'x' + H
  if (noiseCache.key === key) return noiseCache.data
  const id = ctx.createImageData(W, H), u = new Uint32Array(id.data.buffer)
  let x = 0x9E3779B9 | 0
  for (let i = 0; i < u.length; i++) { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; u[i] = x | 0xFF000000 }
  noiseCache.key = key
  noiseCache.data = id
  return id
}

export function canvasPainter(ctx, s) {
  ctx.setTransform(s, 0, 0, s, 0, 0)
  return {
    s,
    rect(x, y, w, h, fill) { ctx.fillStyle = fill; ctx.fillRect(x, y, w, h) },
    rects(list, fill) { ctx.fillStyle = fill; ctx.beginPath(); for (const r of list) ctx.rect(r[0], r[1], r[2], r[3]); ctx.fill() },
    grad(x1, y1, x2, y2, stops) { const g = ctx.createLinearGradient(x1, y1, x2, y2); for (const [o, c] of stops) g.addColorStop(o, c); return g },
    lines(segs, c, lw) { ctx.strokeStyle = c; ctx.lineWidth = lw; ctx.beginPath(); for (const [a, b, d, e] of segs) { ctx.moveTo(a, b); ctx.lineTo(d, e) } ctx.stroke() },
    strokeRect(x, y, w, h, c, lw) { ctx.strokeStyle = c; ctx.lineWidth = lw; ctx.strokeRect(x, y, w, h) },
    circle(cx, cy, r, c, lw) { ctx.strokeStyle = c; ctx.lineWidth = lw; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke() },
    arc(cx, cy, r, a0, a1, c, lw) { ctx.strokeStyle = c; ctx.lineWidth = lw; ctx.lineCap = 'round'; ctx.beginPath(); ctx.arc(cx, cy, r, a0, a1); ctx.stroke(); ctx.lineCap = 'butt' },
    rrect(x, y, w, h, r, fill) { ctx.fillStyle = fill; ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y, w, h, r) : ctx.rect(x, y, w, h); ctx.fill() },
    text(str, x, y, size, weight, c, align = 'center', base = 'middle', mono = false) {
      ctx.font = fontStr(size, weight, mono); ctx.fillStyle = c; ctx.textAlign = align; ctx.textBaseline = base; ctx.fillText(str, x, y)
    },
    noise() { ctx.putImageData(noiseData(ctx, ctx.canvas.width, ctx.canvas.height), 0, 0) },
  }
}

export function svgPainter(W, H) {
  const defs = [], body = []
  let gid = 0
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  const n = v => +v.toFixed(2)
  const col = (c, attr) => {
    if (c.startsWith('url(')) return `${attr}="${c}"`
    const m = c.match(/^rgba\(([^,]+),([^,]+),([^,]+),([^)]+)\)$/)
    return m ? `${attr}="rgb(${m[1]},${m[2]},${m[3]})" ${attr}-opacity="${m[4].trim()}"` : `${attr}="${c}"`
  }
  return {
    s: 1,
    rect(x, y, w, h, fill) { body.push(`<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" ${col(fill, 'fill')}/>`) },
    rects(list, fill) { body.push(`<path ${col(fill, 'fill')} d="${list.map(r => `M${n(r[0])} ${n(r[1])}h${n(r[2])}v${n(r[3])}h${n(-r[2])}z`).join('')}"/>`) },
    grad(x1, y1, x2, y2, stops) {
      const id = 'g' + (gid++)
      defs.push(`<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${n(x1)}" y1="${n(y1)}" x2="${n(x2)}" y2="${n(y2)}">${stops.map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join('')}</linearGradient>`)
      return `url(#${id})`
    },
    lines(segs, c, lw) { body.push(`<path fill="none" ${col(c, 'stroke')} stroke-width="${n(lw)}" d="${segs.map(([a, b, d, e]) => `M${n(a)} ${n(b)}L${n(d)} ${n(e)}`).join('')}"/>`) },
    strokeRect(x, y, w, h, c, lw) { body.push(`<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" fill="none" ${col(c, 'stroke')} stroke-width="${n(lw)}"/>`) },
    circle(cx, cy, r, c, lw) { body.push(`<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r)}" fill="none" ${col(c, 'stroke')} stroke-width="${n(lw)}"/>`) },
    arc() {},
    rrect(x, y, w, h, r, fill) { body.push(`<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" rx="${n(r)}" ${col(fill, 'fill')}/>`) },
    text(str, x, y, size, weight, c, align = 'center', base = 'middle', mono = false) {
      const anchor = { center: 'middle', left: 'start', right: 'end' }[align]
      const bl = { middle: 'central', top: 'hanging', alphabetic: 'alphabetic' }[base]
      body.push(`<text x="${n(x)}" y="${n(y)}" font-family="${esc(mono ? MONO : FONT)}" font-size="${n(size)}" font-weight="${weight}" text-anchor="${anchor}" dominant-baseline="${bl}" ${col(c, 'fill')}>${esc(str)}</text>`)
    },
    noise() {
      const c = document.createElement('canvas'); c.width = W; c.height = H
      const ctx = c.getContext('2d'); ctx.putImageData(noiseData(ctx, W, H), 0, 0)
      body.push(`<image width="${W}" height="${H}" href="${c.toDataURL('image/png')}"/>`)
    },
    out() {
      return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">\n` +
        (defs.length ? `<defs>${defs.join('')}</defs>\n` : '') + body.join('\n') + '\n</svg>\n'
    },
  }
}

const BAR_TOP = ['#c0c0c0', '#c0c000', '#00c0c0', '#00c000', '#c000c0', '#c00000', '#0000c0']
const BAR_MID = ['#0000c0', '#131313', '#c000c0', '#131313', '#00c0c0', '#131313', '#c0c0c0']

/**
 * 绘制场景。所有坐标使用真实像素 (W×H)，由绘制器负责缩放。
 * o: { pattern, c1, c2, label, guides }；t 为秒（视频帧）或 null（静态图）
 */
export function scene(p, W, H, o, fmtLabel, t = null, fps = 30) {
  const m = Math.min(W, H), px = 1 / p.s
  switch (o.pattern) {
    case 'solid': p.rect(0, 0, W, H, o.c1); break
    case 'gradient': p.rect(0, 0, W, H, p.grad(0, 0, W, H, [[0, o.c1], [1, o.c2]])); break
    case 'bars': {
      const h1 = H * 0.67, h2 = H * 0.08
      for (let i = 0; i < 7; i++) {
        const x0 = Math.round(i * W / 7), x1 = Math.round((i + 1) * W / 7)
        p.rect(x0, 0, x1 - x0, h1, BAR_TOP[i]); p.rect(x0, h1, x1 - x0, h2, BAR_MID[i])
      }
      p.rect(0, h1 + h2, W, H - h1 - h2, p.grad(0, 0, W, 0, [[0, '#000000'], [1, '#ffffff']]))
      break
    }
    case 'checker': {
      p.rect(0, 0, W, H, o.c1)
      const c = Math.max(1, Math.round(m / 12)), list = []
      for (let j = 0; j * c < H; j++) for (let i = (j & 1); i * c < W; i += 2) list.push([i * c, j * c, c, c])
      p.rects(list, o.c2)
      break
    }
    case 'grid': {
      p.rect(0, 0, W, H, o.c1)
      const ink = luminance(o.c1) > 0.55 ? '0,0,0' : '255,255,255'
      const step = niceStep(m / 6), minor = step / 5, lw = Math.max(px, m / 900)
      if (minor * p.s >= 4) {
        const segs = []
        for (let x = minor; x < W; x += minor) segs.push([x, 0, x, H])
        for (let y = minor; y < H; y += minor) segs.push([0, y, W, y])
        p.lines(segs, `rgba(${ink},0.14)`, lw * 0.7)
      }
      const major = []
      for (let x = step; x < W; x += step) major.push([x, 0, x, H])
      for (let y = step; y < H; y += step) major.push([0, y, W, y])
      p.lines(major, `rgba(${ink},0.45)`, lw * 1.4)
      const fs = Math.max(m * 0.024, 9 * px)
      for (let x = step; x < W - fs * 2; x += step) p.text(String(x), x + fs * 0.3, fs * 0.35, fs, 600, `rgba(${ink},0.75)`, 'left', 'top')
      for (let y = step; y < H - fs; y += step) p.text(String(y), fs * 0.35, y + fs * 0.3, fs, 600, `rgba(${ink},0.75)`, 'left', 'top')
      break
    }
    case 'noise': p.noise(); break
  }

  if (o.guides) {
    const lw = Math.max(px, m / 320), cr = m * 0.07
    const pass = (c, w) => {
      p.strokeRect(w / 2, w / 2, W - w, H - w, c, w)
      p.lines([[W / 2 - cr, H / 2, W / 2 + cr, H / 2], [W / 2, H / 2 - cr, W / 2, H / 2 + cr]], c, w)
      p.circle(W / 2, H / 2, m * 0.42, c, w)
    }
    pass('rgba(0,0,0,0.35)', lw * 2.6)
    pass('rgba(255,255,255,0.92)', lw)
  }

  let tc = null
  if (t != null) {
    const f = Math.floor(t * fps + 1e-6), sec = t - Math.floor(t)
    const bw = Math.max(2 * px, W * 0.006), x = ((t % 2) / 2) * W
    p.rect(x - bw / 2, 0, bw, H, 'rgba(255,255,255,0.85)')
    const bs = m * 0.11, mg = m * 0.045
    p.rect(mg, H - mg - bs, bs, bs, sec < 0.1 ? '#ffffff' : 'rgba(0,0,0,0.45)')
    const r = m * 0.055, cx = W - mg - r, cy = mg + r
    p.circle(cx, cy, r, 'rgba(0,0,0,0.4)', r * 0.28)
    if (sec > 0.001) p.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + sec * Math.PI * 2, '#ffffff', r * 0.28)
    tc = timecode(t, fps) + '  #' + f
  }

  // 中央信息框：批量序号（最大）+ 尺寸 / 比例 / 时间码
  const lines = []
  if (o.seq != null && o.seq !== '') lines.push([String(o.seq), o.label ? 1.6 : 2.4, 800, false])
  if (o.label) {
    lines.push([`${W} × ${H}`, 1, 700, false], [`${ratioText(W, H)} · ${fmtLabel}`, 0.36, 500, false])
    if (tc) lines.push([tc, 0.34, 600, true])
  }
  if (lines.length) {
    let fs = m * 0.12
    let wmax = Math.max(...lines.map(l => measure(l[0], fs * l[1], l[2], l[3])))
    if (wmax > W * 0.8) { const k = W * 0.8 / wmax; fs *= k; wmax *= k }
    const tall = fs * (lines.reduce((a, l) => a + l[1], 0) * 1.28 + 0.6)
    if (tall > H * 0.9) { const k = H * 0.9 / tall; fs *= k; wmax *= k }
    if (fs * Math.min(...lines.map(l => l[1])) * p.s >= 4) {
      const pad = fs * 0.42, hs = lines.map(l => fs * l[1] * 1.28), th = hs.reduce((a, b) => a + b, 0)
      const bw2 = wmax + pad * 2, bh = th + pad * 1.4
      p.rrect((W - bw2) / 2, (H - bh) / 2, bw2, bh, fs * 0.28, 'rgba(15,18,30,0.62)')
      let y = (H - th) / 2
      lines.forEach((l, i) => {
        p.text(l[0], W / 2, y + hs[i] / 2, fs * l[1], l[2], i && l[1] < 1 ? 'rgba(255,255,255,0.86)' : '#ffffff', 'center', 'middle', l[3])
        y += hs[i]
      })
    }
  }
}
