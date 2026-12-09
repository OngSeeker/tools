// 图片批处理：文件列表 + 自动处理 + 设置变动后重跑 + 打包下载（图片转换 / 图片压缩共用）
import { ref, reactive, computed, watch, onBeforeUnmount } from 'vue'
import { load, encode, cancel } from './codec.js'
import { FORMATS, outName } from './formats.js'
import { makeZip, saveBlob } from '@/shared/bytes.js'

let uid = 0

// optsFor(item) 返回该图片的编码参数；key() 变了就全部重跑
export function useImageBatch(optsFor, key) {
  const items = ref([])
  const selId = ref(null)
  const selected = computed(() => items.value.find(i => i.id === selId.value) || null)
  const mine = new Set()

  function add(files) {
    for (const f of files) {
      if (!f || !f.size) continue
      const it = reactive({ id: ++uid, name: f.name || `pasted-${uid}.png`, size: f.size, status: 'load', fmt: null, out: null, err: '', ver: 0 })
      mine.add(it.id)
      items.value.push(it)
      if (!selected.value) selId.value = it.id
      load(f, it.name)
        .then(info => { Object.assign(it, info, { status: 'ready' }); process(it) })
        .catch(e => { it.status = 'err'; it.err = e.message })
    }
  }

  async function process(it) {
    if (!it.width) return
    const ver = ++it.ver
    cancel(t => t === it.id)
    const o = JSON.parse(JSON.stringify(optsFor(it)))
    it.status = 'busy'
    it.err = ''
    const t0 = performance.now()
    try {
      const r = await encode(it, o, it.id)
      if (ver !== it.ver) return
      if (it.out?.own) URL.revokeObjectURL(it.out.url)
      const sameDims = !o.size || (o.size.w === it.width && o.size.h === it.height)
      if (o.keepSmaller && o.fmt === it.fmt && sameDims && r.blob.size >= it.size) {
        it.out = { blob: it.file, size: it.size, url: it.url, own: false, fmt: it.fmt, width: it.width, height: it.height, kept: true }
      } else {
        it.out = { blob: r.blob, size: r.blob.size, url: URL.createObjectURL(r.blob), own: true, fmt: o.fmt, width: r.width, height: r.height, quality: r.quality, over: r.over }
      }
      it.out.ms = Math.round(performance.now() - t0)
      it.status = 'done'
    } catch (e) {
      if (e.cancelled || ver !== it.ver) return
      it.status = 'err'
      it.err = e.message
    }
  }

  let timer = 0
  watch(key, () => {
    clearTimeout(timer)
    timer = setTimeout(() => items.value.forEach(process), 300)
  })

  function free(it) {
    if (it.out?.own) URL.revokeObjectURL(it.out.url)
    if (it.url) URL.revokeObjectURL(it.url)
  }
  function remove(it) {
    it.ver++
    cancel(t => t === it.id)
    free(it)
    mine.delete(it.id)
    const k = items.value.indexOf(it)
    items.value.splice(k, 1)
    if (selId.value === it.id) selId.value = items.value[Math.min(k, items.value.length - 1)]?.id ?? null
  }
  function clear() { [...items.value].forEach(remove) }

  const done = computed(() => items.value.filter(i => i.status === 'done'))
  const busy = computed(() => items.value.filter(i => i.status === 'busy' || i.status === 'load' || i.status === 'ready').length)
  const total = computed(() => {
    const d = done.value
    const a = d.reduce((s, i) => s + i.size, 0), b = d.reduce((s, i) => s + i.out.size, 0)
    return { before: a, after: b, pct: a ? (b - a) / a * 100 : 0 }
  })

  const fileName = it => outName(it.name, FORMATS[it.out.fmt].ext)
  function download(it) { if (it.out) saveBlob(it.out.blob, fileName(it)) }
  async function downloadAll(zipName) {
    const list = done.value
    if (list.length === 1) return download(list[0])
    const used = new Set()
    const files = await Promise.all(list.map(async it => ({ name: outName(it.name, FORMATS[it.out.fmt].ext, used), bytes: new Uint8Array(await it.out.blob.arrayBuffer()) })))
    saveBlob(makeZip(files), zipName)
  }

  onBeforeUnmount(() => {
    clearTimeout(timer)
    cancel(t => mine.has(t))
    items.value.forEach(free)
  })

  return { items, selId, selected, add, remove, clear, process, done, busy, total, download, downloadAll, fileName }
}

// 体积变化文字，如 -85.3%
export const pctText = (a, b) => {
  if (!a) return ''
  const p = (b - a) / a * 100
  return (p > 0 ? '+' : '') + (Math.abs(p) < 10 ? p.toFixed(1) : Math.round(p)) + '%'
}
