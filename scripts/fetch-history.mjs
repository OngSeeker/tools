// 拉取「历史上的今天」数据给时间戳工具用：npm run history
// 需要能访问维基百科的网络（国内一般要代理），跑一次后把 public/history/ 提交进仓库，
// 之后打开页面、打包构建都不需要再访问维基。
//
// 数据：中文维基百科「历史上的今天」接口（zh-cn 简体），每天约 30 条事件
// 配图：只用维基共享资源里的图片（都是自由授权，不含英文维基上的“合理使用”图片），
//      每天挑知名度最高（Wikidata 语言版本数最多）的几条配图，压成 330px webp，署名信息一起存下
// 输出：public/history/01.json … 12.json（按月）、public/history/img/*.webp
//
// 可调环境变量：
//   HISTORY_IMG_PER_DAY  每天最多配几张图，默认 3（全年约 1000 张，约 25 MB）
//   HISTORY_FORCE=1      忽略缓存重新拉取接口数据（已下载的图片仍会跳过）
//   HISTORY_CACHED=1     只用已经拉到缓存里的日子，不再请求新的日子（拉到一半想先出结果时用）
// 中途中断没关系：拉过的日子缓存在 node_modules/.cache/history/，再跑会接着拉
import { mkdir, readFile, writeFile, stat, readdir, unlink } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('../', import.meta.url))
const OUT = ROOT + 'public/history/'
const IMG = OUT + 'img/'
const CACHE = ROOT + 'node_modules/.cache/history/'
const PER_DAY = Math.max(0, +(process.env.HISTORY_IMG_PER_DAY ?? 3))
const FORCE = process.env.HISTORY_FORCE === '1'
const CACHED_ONLY = process.env.HISTORY_CACHED === '1'
const UA = { 'User-Agent': 'pixel-toolbox-history/0.1 (local build script)', 'Accept-Language': 'zh-cn' }
const THUMB_W = 330 // 维基的缩略图只允许固定的几档宽度，330 是其中之一

const sleep = ms => new Promise(r => setTimeout(r, ms))
// 维基对每个 IP 限流：请求之间留间隔，被限流（429）时按 Retry-After 等一会儿再试
const GAP = 400
let last = 0
async function get(url, type = 'json') {
  for (let i = 0; ; i++) {
    const wait = last + GAP - Date.now()
    last = Math.max(Date.now(), last + GAP)
    if (wait > 0) await sleep(wait)
    let retry = 0
    try {
      const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(60e3) })
      if (r.status === 404) return null
      if (r.status === 429 || r.status >= 500) {
        retry = Math.max(+r.headers.get('retry-after') || 0, 2) * 1000
        throw new Error('HTTP ' + r.status)
      }
      if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + url)
      return type === 'json' ? await r.json() : new Uint8Array(await r.arrayBuffer())
    } catch (e) {
      if (i >= 12) throw e
      const ms = Math.min(retry || 3e3 * 2 ** Math.min(i, 4), 120e3) * (1 + i / 4)
      if (i >= 2) console.warn(`  ${e.message}，${Math.round(ms / 1000)}s 后重试`)
      await sleep(ms)
    }
  }
}
// 并发跑一批任务
async function pool(items, n, fn) {
  let i = 0
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; await fn(items[k], k) } }))
}
const pad = n => String(n).padStart(2, '0')
const strip = h => String(h || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()

/* ---------- 1. 每天的事件 ---------- */
await mkdir(CACHE, { recursive: true })
await mkdir(IMG, { recursive: true })
const days = []
for (let m = 1; m <= 12; m++) for (let d = 1; d <= new Date(Date.UTC(2024, m, 0)).getUTCDate(); d++) days.push([m, d])

const feed = {}
let done = 0
await pool(days, 1, async ([m, d]) => {
  const key = `${pad(m)}-${pad(d)}`, file = CACHE + key + '.json'
  let data = null
  if (!FORCE) data = await readFile(file, 'utf8').then(JSON.parse, () => null)
  if (!data && CACHED_ONLY) return
  if (!data) {
    data = await get(`https://zh.wikipedia.org/api/rest_v1/feed/onthisday/events/${pad(m)}/${pad(d)}`)
    await writeFile(file, JSON.stringify(data || {}))
  }
  feed[key] = data?.events || []
  if (++done % 30 === 0) console.log(`事件 ${done}/${days.length}`)
})
if (CACHED_ONLY) console.log(`只用缓存：${Object.keys(feed).length}/${days.length} 天`)

/* ---------- 2. 整理成精简结构，找出每条的主题页面和配图 ---------- */
const isYearPage = p => /^(公元前)?\d+年(代)?$/.test(p.titles?.normalized || '') || /年份|日期|^\d+年$/.test(p.description || '')
const all = {} // key -> [{ y, t, p, q, file }]
for (const [key, list] of Object.entries(feed)) {
  all[key] = list.filter(e => e.text && Number.isFinite(e.year)).map(e => {
    const pages = (e.pages || []).filter(p => !isYearPage(p))
    const main = pages[0]
    const withImg = pages.find(p => (p.thumbnail || p.originalimage)?.source?.includes('/wikipedia/commons/'))
    const src = withImg && (withImg.thumbnail || withImg.originalimage).source
    // 从缩略图地址里还原维基共享资源的文件名
    const fm = src && /\/commons\/(?:thumb\/)?[0-9a-f]\/[0-9a-f]{2}\/([^/]+)/.exec(src)
    return {
      y: e.year, t: strip(e.text),
      p: main?.titles?.normalized, q: (withImg || main)?.wikibase_item,
      file: fm ? decodeURIComponent(fm[1]) : null,
    }
  }).sort((a, b) => b.y - a.y)
}

/* ---------- 3. 知名度：Wikidata 上有多少种语言的条目 ---------- */
const qids = [...new Set(Object.values(all).flat().filter(e => e.file && e.q).map(e => e.q))]
const fame = {}
const famePath = CACHE + 'fame.json'
Object.assign(fame, await readFile(famePath, 'utf8').then(JSON.parse, () => ({})))
const needFame = qids.filter(q => !(q in fame))
const batches = []
for (let i = 0; i < needFame.length; i += 50) batches.push(needFame.slice(i, i + 50))
done = 0
await pool(batches, 1, async ids => {
  const r = await get(`https://www.wikidata.org/w/api.php?action=wbgetentities&props=sitelinks&format=json&ids=${ids.join('|')}`)
  for (const id of ids) fame[id] = Object.keys(r?.entities?.[id]?.sitelinks || {}).length
  if (++done % 20 === 0) { console.log(`知名度 ${done}/${batches.length}`); await writeFile(famePath, JSON.stringify(fame)) }
})
await writeFile(famePath, JSON.stringify(fame))

/* ---------- 4. 每天挑几张图 ---------- */
const chosen = new Map() // 文件名 -> 输出名
for (const list of Object.values(all)) {
  list.filter(e => e.file && /\.(jpe?g|png)$/i.test(e.file))
    .sort((a, b) => (fame[b.q] || 0) - (fame[a.q] || 0))
    .slice(0, PER_DAY)
    .forEach(e => { e.pick = true; if (!chosen.has(e.file)) chosen.set(e.file, createHash('md5').update(e.file).digest('hex').slice(0, 12) + '.webp') })
}

/* ---------- 5. 授权和作者 ---------- */
const metaPath = CACHE + 'imgmeta.json'
const meta = await readFile(metaPath, 'utf8').then(JSON.parse, () => ({}))
const files = [...chosen.keys()].filter(f => !(f in meta))
const fb = []
for (let i = 0; i < files.length; i += 50) fb.push(files.slice(i, i + 50))
await pool(fb, 1, async list => {
  const qs = new URLSearchParams({ action: 'query', format: 'json', prop: 'imageinfo', iiprop: 'url|extmetadata', iiurlwidth: THUMB_W, titles: list.map(f => 'File:' + f).join('|') })
  const r = await get('https://commons.wikimedia.org/w/api.php?' + qs)
  const norm = Object.fromEntries((r?.query?.normalized || []).map(n => [n.to, n.from]))
  for (const p of Object.values(r?.query?.pages || {})) {
    const name = (norm[p.title] || p.title).replace(/^File:/, '')
    const ii = p.imageinfo?.[0], m = ii?.extmetadata || {}
    meta[name] = ii ? {
      thumb: ii.thumburl, license: m.LicenseShortName?.value || '', author: strip(m.Artist?.value).slice(0, 80) || '佚名',
      // 维基共享资源上偶尔有标为非自由的文件，按授权名再过滤一遍
      free: !/non-free|fair use|合理使用/i.test(m.LicenseShortName?.value || '') && m.NonFree?.value !== 'true',
    } : null
  }
})
await writeFile(metaPath, JSON.stringify(meta))

/* ---------- 6. 下载并压成 webp ---------- */
const require = createRequire(import.meta.url)
const jq = p => import(new URL(`../node_modules/@jsquash/${p}`, import.meta.url))
const [jpegDec, webpEnc] = await Promise.all([jq('jpeg/decode.js'), jq('webp/encode.js')])
const wasm = p => readFile(new URL(`../node_modules/@jsquash/${p}`, import.meta.url)).then(b => WebAssembly.compile(b))
await jpegDec.init(await wasm('jpeg/codec/dec/mozjpeg_dec.wasm'))
await webpEnc.init(await wasm('webp/codec/enc/webp_enc.wasm'))
const UPNG = require('upng-js')

const exists = p => stat(p).then(() => true, () => false)
const ok = new Set()
let n = 0, failed = 0
await pool([...chosen], 2, async ([file, out]) => {
  const m = meta[file]
  if (!m?.free || !m.thumb) return
  if (await exists(IMG + out)) { ok.add(file); return }
  try {
    const buf = await get(m.thumb, 'bin')
    let img
    if (buf[0] === 0xff && buf[1] === 0xd8) img = await jpegDec.default(buf.buffer)
    else if (buf[0] === 0x89 && buf[1] === 0x50) {
      const p = UPNG.decode(buf.buffer)
      img = { data: new Uint8ClampedArray(UPNG.toRGBA8(p)[0]), width: p.width, height: p.height }
    } else throw new Error('不是 JPEG / PNG')
    await writeFile(IMG + out, new Uint8Array(await webpEnc.default(img, { quality: 62 })))
    ok.add(file)
  } catch (e) { failed++; console.warn(`  跳过 ${file}：${e.message}`) }
  if (++n % 50 === 0) console.log(`图片 ${n}/${chosen.size}`)
})

// 清掉不再用到的旧图
const keep = new Set([...ok].map(f => chosen.get(f)))
for (const f of await readdir(IMG)) if (!keep.has(f)) await unlink(IMG + f)

/* ---------- 7. 按月写出 ---------- */
let total = 0, withImg = 0
for (let m = 1; m <= 12; m++) {
  const month = {}
  for (const [key, list] of Object.entries(all)) {
    if (!key.startsWith(pad(m) + '-')) continue
    month[key] = list.map(e => {
      const o = { y: e.y, t: e.t }
      if (e.p) o.p = e.p
      if (e.pick && ok.has(e.file)) {
        const im = meta[e.file]
        o.img = { f: chosen.get(e.file), n: e.file, a: im.author, l: im.license }
        withImg++
      }
      total++
      return o
    })
  }
  await writeFile(`${OUT}${pad(m)}.json`, JSON.stringify(month))
}
await writeFile(OUT + 'README.md', `# 历史上的今天\n\n由 \`npm run history\`（scripts/fetch-history.mjs）生成，不要手改。\n\n- 文字：中文维基百科「历史上的今天」，CC BY-SA 4.0\n- 图片：维基共享资源，作者和授权见各月 JSON 里每条事件的 img 字段（a 作者，l 授权，n 原文件名：https://commons.wikimedia.org/wiki/File:原文件名）\n`)
console.log(`完成：${total} 条事件，${withImg} 条配图${failed ? `，${failed} 张下载失败` : ''}，输出到 public/history/`)
