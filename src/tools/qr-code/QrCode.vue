<script setup>
import { ref, reactive, computed, watch, onMounted, onBeforeUnmount, nextTick } from 'vue'
import PxIcon from '@/components/PxIcon.vue'
import PxChips from '@/components/PxChips.vue'
import PxToggle from '@/components/PxToggle.vue'
import QrView from './QrView.vue'
import { SYMBOLOGIES, ECC, DEFAULTS, symOf, encode, toPng, toSvg } from './lib/code.js'
import { makeZip, saveBlob, enc } from '@/shared/bytes.js'

const LS = 'pixelkit.qr.v1'
const MAX = 200
let saved = {}
try { saved = JSON.parse(localStorage.getItem(LS) || '{}') } catch { /* ignore */ }

const prefs = reactive({ ...DEFAULTS, ...(saved.prefs || {}) })
const list = ref((saved.list || []).map(r => ({ ...r, opts: reactive({ ...DEFAULTS, ...r.opts }) })))
const curId = ref(list.value[0]?.id ?? null)
const cur = computed(() => list.value.find(r => r.id === curId.value) || null)
// 右侧面板编辑的对象：有选中记录就改它，否则改默认样式
const o = computed(() => cur.value?.opts || prefs)

const note = ref('')
function flash(t) { note.value = t; setTimeout(() => { if (note.value === t) note.value = '' }, 2400) }

function persist() {
  try { localStorage.setItem(LS, JSON.stringify({ prefs, list: list.value })) }
  catch { flash('浏览器存储空间满了，记录可能没保存（Logo 图片比较占空间）') }
}
let pt = 0
watch([prefs, list], () => { clearTimeout(pt); pt = setTimeout(persist, 200) }, { deep: true })
// 改了当前码的样式，下一个码沿用
watch(() => cur.value && JSON.stringify(cur.value.opts), v => { if (v) Object.assign(prefs, JSON.parse(v)) })

/* ---------- 输入 ---------- */
const text = ref('')
const mode = ref(list.value.length ? 'view' : 'edit')
const ta = ref(null)
const bytes = computed(() => enc.encode(text.value).length)
const sym = computed(() => symOf(o.value.sym))

async function generate() {
  const t = text.value
  if (!t.trim()) { flash('先输入要生成的内容'); ta.value?.focus(); return }
  const opts = { ...prefs }
  try { await encode(t, opts) } catch (e) { flash(e.message); return }
  const r = { id: Date.now() + Math.random(), text: t, time: Date.now(), opts: reactive(opts) }
  list.value.unshift(r)
  if (list.value.length > MAX) list.value.length = MAX
  curId.value = r.id
  mode.value = 'view'
}
function again() { text.value = ''; curId.value = null; mode.value = 'edit'; nextTick(() => ta.value?.focus()) }
function editCur() { text.value = cur.value?.text || ''; mode.value = 'edit'; nextTick(() => ta.value?.focus()) }
function pick(r) { curId.value = r.id; mode.value = 'view' }
function onKey(e) { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); generate() } }

/* ---------- 属性 ---------- */
const info = ref(null), err = ref('')
watch(curId, () => { err.value = ''; info.value = null })
const SIZES = [128, 200, 256, 300, 400, 512, 800, 1024, 1500, 2048]
const VERSIONS = [{ v: 0, l: '自动' }, ...Array.from({ length: 40 }, (_, i) => ({ v: i + 1, l: `${i + 1}（${21 + i * 4}×${21 + i * 4}）` }))]
const dotOpts = [{ value: 'square', label: '方块' }, { value: 'round', label: '圆点' }, { value: 'rounded', label: '圆角' }]
const eyeOpts = [{ value: 'square', label: '直角' }, { value: 'rounded', label: '圆角' }, { value: 'circle', label: '圆形' }]
const isQr = computed(() => o.value.sym === 'qr')
const isMatrix = computed(() => !sym.value.linear)
const summary = computed(() => {
  const s = [sym.value.label]
  if (isQr.value) s.push(`容错 ${ECC.find(e => e.value === o.value.ecc).label}`)
  if (info.value?.version) s.push(`版本 ${info.value.version}（${info.value.w}×${info.value.h}）`)
  else if (info.value?.kind === 'matrix') s.push(`${info.value.w}×${info.value.h}`)
  s.push(`${o.value.size}px`)
  return s.join(' · ')
})

// Logo：缩到 256px 以内再存，免得撑爆 localStorage
const logoInp = ref(null)
function pickLogo() { logoInp.value.click() }
function onLogo(e) {
  const f = e.target.files[0]
  e.target.value = ''
  if (!f) return
  const url = URL.createObjectURL(f)
  const img = new Image()
  img.onload = () => {
    const k = Math.min(1, 256 / Math.max(img.naturalWidth, img.naturalHeight))
    const c = document.createElement('canvas')
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k)
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height)
    o.value.logo = c.toDataURL('image/png')
    if (isQr.value && (o.value.ecc === 'L' || o.value.ecc === 'M')) { o.value.ecc = 'H'; flash('加了 Logo，容错率已调到 30%，保证能扫出来') }
    URL.revokeObjectURL(url)
  }
  img.onerror = () => { flash('图片读取失败'); URL.revokeObjectURL(url) }
  img.src = url
}

/* ---------- 下载 / 复制 ---------- */
const safe = s => s.replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 24) || 'code'
const fname = (r, ext) => `${symOf(r.opts.sym).value === 'qr' ? 'qrcode' : r.opts.sym}_${safe(r.text)}.${ext}`
async function downloadPng(r) {
  try { saveBlob(await toPng(await encode(r.text, r.opts), r.opts), fname(r, 'png')) } catch (e) { flash(e.message) }
}
async function downloadSvg(r) {
  try { saveBlob(new Blob([toSvg(await encode(r.text, r.opts), r.opts)], { type: 'image/svg+xml' }), fname(r, 'svg')) } catch (e) { flash(e.message) }
}
async function copyImg(r) {
  try {
    const b = await toPng(await encode(r.text, r.opts), r.opts)
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': b })])
    flash('图片已复制，可以直接粘贴到聊天或文档里')
  } catch { flash('浏览器不允许复制图片，请用下载') }
}
const zipping = ref(false)
async function downloadAll() {
  zipping.value = true
  try {
    const used = new Set(), files = []
    for (const r of list.value) {
      try {
        const b = await toPng(await encode(r.text, r.opts), r.opts)
        let n = fname(r, 'png'), i = 2
        while (used.has(n)) n = fname(r, `${i++}.png`).replace(/\.png\.png$/, '.png')
        used.add(n)
        files.push({ name: n, bytes: new Uint8Array(await b.arrayBuffer()) })
      } catch { /* 出错的跳过 */ }
    }
    saveBlob(makeZip(files), `qrcodes_${files.length}.zip`)
  } finally { zipping.value = false }
}
function remove(r) {
  const k = list.value.indexOf(r)
  list.value.splice(k, 1)
  if (curId.value === r.id) curId.value = list.value[Math.min(k, list.value.length - 1)]?.id ?? null
  if (!list.value.length) again()
}
const confirmClear = ref(false)
function clearAll() {
  if (!confirmClear.value) { confirmClear.value = true; setTimeout(() => { confirmClear.value = false }, 3000); return }
  list.value = []; confirmClear.value = false; again()
}

const fmtTime = t => {
  const d = new Date(t), p = n => String(n).padStart(2, '0')
  const hm = `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
  return d.toDateString() === new Date().toDateString() ? hm : `${d.getMonth() + 1}-${p(d.getDate())} ${hm}`
}

/* ---------- 放大查看 ---------- */
const zoom = ref(null)
function onEsc(e) { if (e.key === 'Escape') zoom.value = null }
onMounted(() => { window.addEventListener('keydown', onEsc); if (mode.value === 'edit') ta.value?.focus() })
onBeforeUnmount(() => { window.removeEventListener('keydown', onEsc); clearTimeout(pt); persist() })
</script>

<template>
  <main class="qr">
    <div class="col-l">
      <!-- 输入 -->
      <section class="box in">
        <div class="box-h">
          <span class="title"><span class="en">INPUT</span>输入内容</span>
          <span class="sp" />
          <button v-if="mode === 'view' && cur" type="button" class="link" @click="editCur">修改内容</button>
          <span class="dots"><i /><i /><i /></span>
        </div>
        <div v-if="mode === 'edit'" class="edit">
          <div class="ta-w">
            <textarea
              ref="ta" v-model="text" class="ta" spellcheck="false"
              :placeholder="sym.linear ? (o.sym === 'ean13' ? '输入 12 或 13 位数字' : '输入英文字母或数字') : '输入文字、网址、电话、WiFi 等任意内容，生成后用手机扫一扫'"
              @keydown="onKey"
            />
            <span class="bytes en">{{ bytes }} 字节</span>
          </div>
          <div class="act">
            <button type="button" class="btn go" @click="generate"><PxIcon name="plus" :size="12" />生成{{ sym.linear ? '条形码' : '二维码' }}</button>
            <span class="kbd">Ctrl + Enter</span>
          </div>
        </div>
        <div v-else class="view">
          <div class="content" :title="cur?.text">{{ cur?.text }}</div>
          <button type="button" class="btn go" @click="again"><PxIcon name="plus" :size="12" />再建一个</button>
        </div>
      </section>

      <!-- 记录 -->
      <section class="box hist">
        <div class="box-h" style="background: var(--blue)">
          <span class="title"><span class="en">HISTORY</span>共 {{ list.length }} 个</span>
          <span class="sp" />
          <template v-if="list.length">
            <button type="button" class="btn mini" :disabled="zipping" @click="downloadAll"><PxIcon name="download" :size="10" />{{ zipping ? '打包中…' : '下载全部' }}</button>
            <button type="button" class="btn mini" :class="{ warn: confirmClear }" @click="clearAll"><PxIcon name="trash" :size="10" />{{ confirmClear ? '再点一次确认' : '清空' }}</button>
          </template>
        </div>
        <ul v-if="list.length" class="rows">
          <li v-for="r in list" :key="r.id" :class="{ on: r.id === curId }" @click="pick(r)">
            <button type="button" class="thumb" title="点击放大" @click.stop="zoom = r">
              <QrView :text="r.text" :opts="r.opts" :px="160" />
            </button>
            <div class="meta">
              <div class="t">{{ r.text }}</div>
              <div class="s"><span class="tag">{{ symOf(r.opts.sym).label }}</span>{{ fmtTime(r.time) }}</div>
            </div>
            <div class="ops">
              <button type="button" class="btn mini icon" title="下载 PNG" @click.stop="downloadPng(r)"><PxIcon name="download" :size="12" /></button>
              <button type="button" class="btn mini icon" title="删除" @click.stop="remove(r)"><PxIcon name="trash" :size="12" /></button>
            </div>
          </li>
        </ul>
        <p v-else class="none">生成的码会保存在这里（只存在你的浏览器里），点缩略图可以放大</p>
      </section>
    </div>

    <!-- 右：预览 + 属性 -->
    <section class="box col-r">
      <div class="box-h" style="background: var(--green)">
        <span class="title"><span class="en">STYLE</span>{{ cur ? '码属性' : '默认样式' }}</span>
        <span v-if="note" class="note">{{ note }}</span>
      </div>
      <div class="scroll">
        <div class="pv" :class="{ chk: o.transparent }">
          <QrView v-if="cur" :text="cur.text" :opts="cur.opts" @info="v => { info = v; err = '' }" @error="v => (err = v)" />
          <div v-else class="ph"><PxIcon name="qr" :size="96" /><span>输入内容后点「生成」</span></div>
        </div>
        <p v-if="cur && !err" class="sum">{{ summary }}</p>

        <div class="form">
          <label>码制</label>
          <select v-model="o.sym" class="field"><option v-for="s in SYMBOLOGIES" :key="s.value" :value="s.value">{{ s.label }}</option></select>
          <p class="hint full">{{ sym.hint }}</p>

          <template v-if="isQr">
            <label>容错率</label>
            <select v-model="o.ecc" class="field"><option v-for="e in ECC" :key="e.value" :value="e.value">{{ e.label }}（{{ e.value }}）</option></select>
          </template>

          <label>尺寸</label>
          <select v-model.number="o.size" class="field"><option v-for="s in SIZES" :key="s" :value="s">{{ s }} px</option></select>

          <template v-if="isQr">
            <label>码版本</label>
            <select v-model.number="o.version" class="field"><option v-for="v in VERSIONS" :key="v.v" :value="v.v">{{ v.l }}</option></select>
            <label>掩码</label>
            <select v-model.number="o.mask" class="field"><option :value="-1">自动</option><option v-for="i in 8" :key="i" :value="i - 1">{{ i - 1 }}</option></select>
          </template>

          <template v-if="isMatrix">
            <label>码边距</label>
            <select v-model.number="o.margin" class="field"><option v-for="i in 7" :key="i" :value="i - 1">{{ i - 1 }} 个色块</option></select>
          </template>
        </div>

        <div class="lbl">颜色</div>
        <div class="colors">
          <label class="cl"><input v-model="o.fg" type="color">前景 <span class="en">{{ o.fg }}</span></label>
          <label class="cl" :class="{ off: o.transparent }"><input v-model="o.bg" type="color" :disabled="o.transparent">背景 <span class="en">{{ o.bg }}</span></label>
        </div>
        <PxToggle v-model="o.transparent">透明背景（PNG / SVG）</PxToggle>

        <template v-if="isMatrix">
          <div class="lbl">码点</div>
          <PxChips v-model="o.dot" :options="dotOpts" :cols="3" />
        </template>
        <template v-if="isQr">
          <div class="lbl">码眼（三个定位角）</div>
          <PxChips v-model="o.eye" :options="eyeOpts" :cols="3" />
        </template>

        <template v-if="isMatrix">
          <div class="lbl">Logo <small v-if="o.logo">大小 {{ o.logoSize }}%</small></div>
          <div class="logo">
            <img v-if="o.logo" :src="o.logo" alt="logo">
            <button type="button" class="btn mini" @click="pickLogo">{{ o.logo ? '更换' : '上传 Logo' }}</button>
            <button v-if="o.logo" type="button" class="btn mini" @click="o.logo = ''">移除</button>
            <input ref="logoInp" type="file" accept="image/*" hidden @change="onLogo">
          </div>
          <input v-if="o.logo" v-model.number="o.logoSize" type="range" min="10" max="30">
          <p v-if="o.logo && isQr && o.ecc !== 'H'" class="hint">Logo 会盖住部分码点，建议容错率选 30%，并用手机实际扫一下。</p>
        </template>

        <div class="lbl">底部文字 <small>可选</small></div>
        <input v-model="o.caption" class="field" placeholder="如：扫码关注 / 设备编号 A-001" maxlength="40">
      </div>

      <div class="dl">
        <button type="button" class="btn-big" :disabled="!cur || !!err" @click="downloadPng(cur)">
          <PxIcon name="download" :size="16" /><span class="zh">下载 PNG</span>
        </button>
        <div class="dl2">
          <button type="button" class="btn mini" :disabled="!cur || !!err" @click="downloadSvg(cur)">下载 SVG</button>
          <button type="button" class="btn mini" :disabled="!cur || !!err" @click="copyImg(cur)"><PxIcon name="copy" :size="10" />复制图片</button>
        </div>
      </div>
    </section>

    <!-- 放大 -->
    <div v-if="zoom" class="lb" @click.self="zoom = null">
      <div class="lb-box box">
        <div class="box-h">
          <span class="title"><span class="en">ZOOM</span>{{ symOf(zoom.opts.sym).label }}</span>
          <button type="button" class="btn mini icon x" title="关闭（Esc）" @click="zoom = null">✕</button>
        </div>
        <div class="lb-img" :class="{ chk: zoom.opts.transparent }"><QrView :text="zoom.text" :opts="zoom.opts" :px="800" /></div>
        <div class="lb-t">{{ zoom.text }}</div>
        <div class="lb-a">
          <span class="time">{{ fmtTime(zoom.time) }}</span>
          <button type="button" class="btn mini" @click="downloadSvg(zoom)">下载 SVG</button>
          <button type="button" class="btn mini dlp" @click="downloadPng(zoom)"><PxIcon name="download" :size="10" />下载 PNG</button>
        </div>
      </div>
    </div>
  </main>
</template>

<style scoped>
.qr {
  height: calc(100dvh - var(--hdr));
  display: grid;
  grid-template-columns: minmax(0, 1fr) 360px;
  gap: 20px;
  padding: 18px 24px 24px 18px;
}
.col-l { display: flex; flex-direction: column; gap: 20px; min-height: 0 }
.sp { flex: 1 }
.link { border: 0; background: none; text-decoration: underline; cursor: pointer; font-size: 12px; padding: 0 }
.btn.mini { height: 26px; padding: 0 8px; box-shadow: 2px 2px 0 var(--ink); gap: 6px; font-size: 12px }
.btn.mini.icon { width: 26px; padding: 0 }
.btn:disabled { opacity: .4; cursor: default }
.btn.warn { background: var(--orange) }
.go { background: var(--green); min-width: 150px }
.go:hover { background: var(--yellow) }

/* 输入 */
.in { flex: none; height: 250px }
.edit, .view { flex: 1; min-height: 0; display: flex; flex-direction: column; padding: 12px 14px; gap: 12px }
.ta-w { flex: 1; min-height: 0; position: relative; border: var(--bd2); background: #fffdf5 }
.ta { width: 100%; height: 100%; border: 0; outline: none; resize: none; background: none; padding: 10px 12px 22px; font: inherit; line-height: 1.6 }
.ta-w:focus-within { background: #fffbe0 }
.bytes { position: absolute; right: 8px; bottom: 6px; font-size: 8px; color: var(--muted) }
.act { display: flex; align-items: center; justify-content: center; gap: 12px }
.kbd { font-size: 12px; color: var(--muted) }
.view { align-items: center }
.content { flex: 1; min-height: 0; width: 100%; border: var(--bd2); background: #fffdf5; display: flex; align-items: center; justify-content: center; padding: 12px; text-align: center; overflow: auto; white-space: pre-wrap; word-break: break-all }

/* 记录 */
.hist { flex: 1 }
.hist .box-h { gap: 8px }
.rows { list-style: none; margin: 0; padding: 0; overflow: auto; flex: 1; min-height: 0; scrollbar-width: thin }
.rows li { display: flex; align-items: center; gap: 12px; padding: 8px 12px; border-bottom: var(--bd2); cursor: pointer }
.rows li:hover { background: #fffbe8 }
.rows li.on { background: #fff3b0; box-shadow: inset 4px 0 0 var(--ink) }
.thumb { width: 56px; height: 56px; flex: none; display: grid; grid-template: minmax(0, 1fr) / minmax(0, 1fr); border: var(--bd2); background: var(--white); padding: 3px; cursor: zoom-in; box-shadow: 2px 2px 0 var(--ink) }
.thumb:hover { background: var(--yellow) }
.meta { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px }
.meta .t { overflow: hidden; text-overflow: ellipsis; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; word-break: break-all }
.meta .s { font-size: 12px; color: var(--muted); display: flex; align-items: center; gap: 8px }
.ops { display: flex; gap: 6px; flex: none }
.none { color: var(--muted); font-size: 12px; text-align: center; padding: 24px; margin: 0 }

/* 右侧 */
.col-r .box-h { gap: 8px }
.note { margin-left: auto; background: var(--ink); color: var(--yellow); padding: 2px 8px; font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0 }
.scroll { flex: 1; min-height: 0; overflow: auto; padding: 12px 14px; scrollbar-width: thin }
.pv { height: 210px; border: var(--bd2); display: grid; grid-template: minmax(0, 1fr) / minmax(0, 1fr); place-items: center; padding: 10px; background: #f6f3e8 }
.chk { background: conic-gradient(#e8e4d6 25%, #fff 0 50%, #e8e4d6 0 75%, #fff 0) 0 0 / 14px 14px }
.ph { display: flex; flex-direction: column; align-items: center; gap: 10px; color: #c9c3b0; font-size: 12px }
.sum { margin: 6px 0 0; font-size: 12px; color: var(--muted); text-align: center }
.form { display: grid; grid-template-columns: 64px 1fr; gap: 8px 10px; align-items: center; margin-top: 12px }
.form label { font-size: 12px }
.form .field { height: 30px }
.hint.full { grid-column: 1 / -1; margin: -2px 0 2px }
.colors { display: grid; grid-template-columns: 1fr 1fr; gap: 8px }
.cl { display: flex; align-items: center; gap: 6px; font-size: 12px; cursor: pointer }
.cl.off { opacity: .4 }
.cl input { width: 32px; height: 26px; border: var(--bd2); padding: 0; background: none; cursor: pointer; flex: none }
.cl .en { font-size: 8px; color: var(--muted) }
.logo { display: flex; align-items: center; gap: 8px }
.logo img { width: 36px; height: 36px; object-fit: contain; border: var(--bd2); background: var(--white) }
.dl { border-top: var(--bd); padding: 12px 14px 14px; flex: none; display: flex; flex-direction: column; gap: 10px; background: #fffdf5 }
.dl .btn-big { height: 46px; background: var(--green) }
.dl .btn-big:hover:not(:disabled) { background: var(--yellow) }
.dl .btn-big:disabled { cursor: not-allowed; opacity: .5 }
.dl2 { display: grid; grid-template-columns: 1fr 1fr; gap: 8px }

/* 放大 */
.lb { position: fixed; inset: 0; z-index: 50; background: rgba(17, 17, 17, .55); display: grid; place-items: center; padding: 24px }
.lb-box { width: min(560px, 100%); max-height: 100%; background: var(--white) }
.lb-box .x { margin-left: auto }
.lb-img { padding: 20px; display: grid; grid-template: minmax(0, 1fr) / minmax(0, 1fr); place-items: center; height: min(60vh, 480px) }
.lb-t { border-top: var(--bd2); padding: 10px 14px; max-height: 90px; overflow: auto; white-space: pre-wrap; word-break: break-all }
.lb-a { display: flex; align-items: center; gap: 8px; padding: 10px 14px; border-top: var(--bd2) }
.lb-a .time { flex: 1; font-size: 12px; color: var(--muted) }
.dlp { background: var(--green) }

@media (max-width: 900px) {
  .qr { height: auto; grid-template-columns: minmax(0, 1fr); padding: 14px }
  .hist { height: 60vh }
  .col-r { order: -1 }
}
</style>
