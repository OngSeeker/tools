<script setup>
import { ref, reactive, computed, watch, onMounted, onBeforeUnmount, nextTick } from 'vue'
import PxIcon from '@/components/PxIcon.vue'
import PxChips from '@/components/PxChips.vue'
import PxToggle from '@/components/PxToggle.vue'
import BarView from './BarView.vue'
import { SYMBOLOGIES, DEFAULTS, symOf, check, toCanvas, toPng, toSvg, serials, bwip } from './lib/barcode.js'
import { makeZip, saveBlob } from '@/shared/bytes.js'

const LS = 'pixelkit.barcode.v1'
const MAX = 500
let saved = {}
try { saved = JSON.parse(localStorage.getItem(LS) || '{}') } catch { /* ignore */ }

const prefs = reactive({ ...DEFAULTS, ...(saved.prefs || {}) })
const list = ref((saved.list || []).map(r => ({ ...r, opts: reactive({ ...DEFAULTS, ...r.opts }) })))
const curId = ref(list.value[0]?.id ?? null)
const cur = computed(() => list.value.find(r => r.id === curId.value) || null)
const o = computed(() => cur.value?.opts || prefs)
const sym = computed(() => symOf(o.value.sym))

const note = ref('')
function flash(t) { note.value = t; setTimeout(() => { if (note.value === t) note.value = '' }, 2600) }

function persist() {
  try { localStorage.setItem(LS, JSON.stringify({ prefs, list: list.value })) }
  catch { flash('浏览器存储空间满了，记录可能没保存') }
}
let pt = 0
watch([prefs, list], () => { clearTimeout(pt); pt = setTimeout(persist, 200) }, { deep: true })
watch(() => cur.value && JSON.stringify(cur.value.opts), v => { if (v) Object.assign(prefs, JSON.parse(v)) })

/* ---------- 输入：每行一个 ---------- */
const text = ref('')
const mode = ref(list.value.length ? 'view' : 'edit')
const ta = ref(null)
const lines = computed(() => text.value.split(/\r?\n/).map(s => s.trim()).filter(Boolean))
const badLines = ref([])
const lastBatch = ref(0)

async function generate() {
  if (!lines.value.length) { flash('先输入要生成的内容，每行一个'); ta.value?.focus(); return }
  if (lines.value.length > MAX) { flash(`一次最多 ${MAX} 个`); return }
  await bwip()
  const opts = { ...prefs }, ok = [], bad = []
  const probe = document.createElement('canvas')
  for (const t of lines.value) {
    try { check(t, opts); await toCanvas(t, opts, probe); ok.push(t) } catch (e) { bad.push({ t, msg: e.message }) }
  }
  badLines.value = bad
  if (!ok.length) { flash('没有能生成的内容，看下面的错误提示'); return }
  const now = Date.now()
  const recs = ok.map((t, i) => ({ id: now + i + Math.random(), text: t, time: now, opts: reactive({ ...opts }) }))
  list.value.unshift(...recs)
  if (list.value.length > MAX) list.value.length = MAX
  curId.value = recs[0].id
  lastBatch.value = recs.length
  if (bad.length) { text.value = bad.map(b => b.t).join('\n'); flash(`生成了 ${ok.length} 个，${bad.length} 个有错误留在输入框里`) }
  else mode.value = 'view'
}
function again() { text.value = ''; badLines.value = []; curId.value = null; mode.value = 'edit'; lastBatch.value = 0; nextTick(() => ta.value?.focus()) }
function editCur() { text.value = cur.value?.text || ''; badLines.value = []; mode.value = 'edit'; nextTick(() => ta.value?.focus()) }
function pick(r) { curId.value = r.id; mode.value = 'view'; lastBatch.value = 0 }
function onKey(e) { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); generate() } }
function sample() { text.value = sym.value.sample; ta.value?.focus() }

// 批量序号
const ser = reactive({ open: false, prefix: 'SN', start: 1, count: 20, pad: 5, suffix: '' })
const serPreview = computed(() => { const a = serials(ser); return a.length > 2 ? `${a[0]}、${a[1]} … ${a[a.length - 1]}` : a.join('、') })
function fillSerials() {
  const a = serials(ser)
  text.value = (text.value.trim() ? text.value.trimEnd() + '\n' : '') + a.join('\n')
  ser.open = false
}

/* ---------- 属性 ---------- */
const info = ref(null), err = ref('')
watch(curId, () => { err.value = ''; info.value = null })
const scaleOpts = [1, 2, 3, 4, 5, 6].map(v => ({ value: v, label: `${v}px` }))
const rotOpts = [{ value: 'N', label: '0°' }, { value: 'R', label: '90°' }, { value: 'I', label: '180°' }, { value: 'L', label: '270°' }]
const padOpts = [0, 5, 10, 20].map(v => ({ value: v, label: String(v) }))
const summary = computed(() => [sym.value.label, info.value ? `${info.value.w}×${info.value.h} px` : '', `条宽 ${o.value.scale}px`].filter(Boolean).join(' · '))

/* ---------- 下载 ---------- */
const safe = s => s.replace(/[\\/:*?"<>|\s()]+/g, '_').slice(0, 32) || 'barcode'
const fname = (r, ext) => `${r.opts.sym}_${safe(r.text)}.${ext}`
async function downloadPng(r) { try { saveBlob(await toPng(r.text, r.opts), fname(r, 'png')) } catch (e) { flash(e.message) } }
async function downloadSvg(r) { try { saveBlob(new Blob([await toSvg(r.text, r.opts)], { type: 'image/svg+xml' }), fname(r, 'svg')) } catch (e) { flash(e.message) } }
async function copyImg(r) {
  try {
    const b = await toPng(r.text, r.opts)
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': b })])
    flash('图片已复制')
  } catch { flash('浏览器不允许复制图片，请用下载') }
}
const zipping = ref(false)
async function downloadAll(fmt) {
  zipping.value = true
  try {
    const used = new Set(), files = []
    for (const r of list.value) {
      try {
        const bytes = fmt === 'svg' ? new TextEncoder().encode(await toSvg(r.text, r.opts)) : new Uint8Array(await (await toPng(r.text, r.opts)).arrayBuffer())
        let n = fname(r, fmt), i = 2
        while (used.has(n)) n = fname(r, `${i++}.${fmt}`).replace(new RegExp(`\\.${fmt}\\.${fmt}$`), '.' + fmt)
        used.add(n)
        files.push({ name: n, bytes })
      } catch { /* 出错的跳过 */ }
    }
    saveBlob(makeZip(files), `barcodes_${files.length}.zip`)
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
// 把当前样式应用到所有记录
function applyAll() {
  const v = JSON.stringify(o.value)
  list.value.forEach(r => Object.assign(r.opts, JSON.parse(v)))
  flash(`已把当前样式应用到全部 ${list.value.length} 个条码`)
}

const fmtTime = t => {
  const d = new Date(t), p = n => String(n).padStart(2, '0')
  const hm = `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
  return d.toDateString() === new Date().toDateString() ? hm : `${d.getMonth() + 1}-${p(d.getDate())} ${hm}`
}

const zoom = ref(null)
function onEsc(e) { if (e.key === 'Escape') zoom.value = null }
onMounted(() => { window.addEventListener('keydown', onEsc); if (mode.value === 'edit') ta.value?.focus() })
onBeforeUnmount(() => { window.removeEventListener('keydown', onEsc); clearTimeout(pt); persist() })
</script>

<template>
  <main class="bc">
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
              :placeholder="`每行一个，可以一次生成多个\n例：${sym.sample}`"
              @keydown="onKey"
            />
            <span class="cnt">{{ lines.length }} 行</span>
          </div>
          <div v-if="ser.open" class="ser">
            <label>前缀<input v-model="ser.prefix" class="field"></label>
            <label>起始<input v-model.number="ser.start" type="number" class="field" min="0"></label>
            <label>数量<input v-model.number="ser.count" type="number" class="field" min="1" max="500"></label>
            <label>位数<input v-model.number="ser.pad" type="number" class="field" min="0" max="20"></label>
            <label>后缀<input v-model="ser.suffix" class="field"></label>
            <span class="sp-prev">{{ serPreview }}</span>
            <button type="button" class="btn mini" @click="fillSerials">填入</button>
          </div>
          <div v-if="badLines.length" class="bad">
            <div v-for="b in badLines.slice(0, 3)" :key="b.t"><b>{{ b.t }}</b>：{{ b.msg }}</div>
            <div v-if="badLines.length > 3">…还有 {{ badLines.length - 3 }} 行有错误</div>
          </div>
          <div class="act">
            <button type="button" class="btn mini" @click="sample">示例</button>
            <button type="button" class="btn mini" :class="{ on: ser.open }" @click="ser.open = !ser.open">批量序号</button>
            <span class="sp" />
            <button type="button" class="btn go" @click="generate">
              <PxIcon name="plus" :size="12" />{{ lines.length > 1 ? `生成 ${lines.length} 个条码` : '生成条码' }}
            </button>
            <span class="kbd">Ctrl + Enter</span>
          </div>
        </div>
        <div v-else class="view">
          <div class="content">
            <span>{{ cur?.text }}</span>
            <small v-if="lastBatch > 1">本次批量生成了 {{ lastBatch }} 个，见下方记录</small>
          </div>
          <button type="button" class="btn go" @click="again"><PxIcon name="plus" :size="12" />再建一个</button>
        </div>
      </section>

      <!-- 记录 -->
      <section class="box hist">
        <div class="box-h" style="background: var(--blue)">
          <span class="title"><span class="en">HISTORY</span>共 {{ list.length }} 个</span>
          <span class="sp" />
          <template v-if="list.length">
            <button type="button" class="btn mini" :disabled="zipping" @click="downloadAll('png')"><PxIcon name="download" :size="10" />{{ zipping ? '打包中…' : '下载全部' }}</button>
            <button type="button" class="btn mini" :disabled="zipping" @click="downloadAll('svg')">全部 SVG</button>
            <button type="button" class="btn mini" :class="{ warn: confirmClear }" @click="clearAll"><PxIcon name="trash" :size="10" />{{ confirmClear ? '再点一次确认' : '清空' }}</button>
          </template>
        </div>
        <ul v-if="list.length" class="rows">
          <li v-for="r in list" :key="r.id" :class="{ on: r.id === curId }" @click="pick(r)">
            <button type="button" class="thumb" title="点击放大" @click.stop="zoom = r">
              <BarView :text="r.text" :opts="r.opts" />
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
        <p v-else class="none">生成的条码会保存在这里（只存在你的浏览器里），点缩略图可以放大</p>
      </section>
    </div>

    <!-- 右：预览 + 属性 -->
    <section class="box col-r">
      <div class="box-h" style="background: var(--green)">
        <span class="title"><span class="en">STYLE</span>{{ cur ? '条码属性' : '默认样式' }}</span>
        <span v-if="note" class="note">{{ note }}</span>
      </div>
      <div class="scroll">
        <div class="pv" :class="{ chk: o.transparent }">
          <BarView v-if="cur" :text="cur.text" :opts="cur.opts" @info="v => { info = v; err = '' }" @error="v => (err = v)" />
          <div v-else class="ph"><PxIcon name="barcode" :size="96" /><span>输入内容后点「生成」</span></div>
        </div>
        <p v-if="cur && !err" class="sum">{{ summary }}</p>
        <button v-if="list.length > 1" type="button" class="link all" @click="applyAll">把当前样式应用到全部记录</button>

        <div class="form">
          <label>码制</label>
          <select v-model="o.sym" class="field"><option v-for="s in SYMBOLOGIES" :key="s.value" :value="s.value">{{ s.label }}</option></select>
          <p class="hint full">{{ sym.hint }}</p>
        </div>

        <div class="lbl">条宽（最细一条的像素）</div>
        <PxChips v-model="o.scale" :options="scaleOpts" :cols="6" />

        <div class="lbl">条高 <small class="en">{{ o.height }} mm</small></div>
        <input v-model.number="o.height" type="range" min="5" max="50">

        <PxToggle v-model="o.text">显示条码文字</PxToggle>
        <template v-if="o.text">
          <div class="lbl">文字大小 <small class="en">{{ o.textsize }}</small></div>
          <input v-model.number="o.textsize" type="range" min="6" max="20">
        </template>
        <PxToggle v-if="sym.check" v-model="o.check">附加校验位</PxToggle>

        <div class="lbl">四周留白</div>
        <PxChips v-model="o.pad" :options="padOpts" :cols="4" />

        <div class="lbl">旋转</div>
        <PxChips v-model="o.rotate" :options="rotOpts" :cols="4" />

        <div class="lbl">颜色</div>
        <div class="colors">
          <label class="cl"><input v-model="o.fg" type="color">条 <span class="en">{{ o.fg }}</span></label>
          <label class="cl" :class="{ off: o.transparent }"><input v-model="o.bg" type="color" :disabled="o.transparent">底 <span class="en">{{ o.bg }}</span></label>
        </div>
        <PxToggle v-model="o.transparent">透明背景（PNG / SVG）</PxToggle>
        <p class="hint">扫码枪需要深色条、浅色底，对比度太低会扫不出来。</p>

        <div class="lbl">说明文字 <small>可选，支持中文</small></div>
        <input v-model="o.caption" class="field" placeholder="如：商品名称 / 资产编号" maxlength="40">
        <template v-if="o.caption">
          <div class="lbl">说明文字大小 <small class="en">{{ o.capsize }}</small></div>
          <input v-model.number="o.capsize" type="range" min="8" max="24">
        </template>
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
        <div class="lb-img" :class="{ chk: zoom.opts.transparent }"><BarView :text="zoom.text" :opts="zoom.opts" /></div>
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
.bc {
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
.btn.mini.on { background: var(--ink); color: var(--yellow) }
.btn:disabled { opacity: .4; cursor: default }
.btn.warn { background: var(--orange) }
.go { background: var(--green); min-width: 150px }
.go:hover { background: var(--yellow) }

/* 输入 */
.in { flex: none; height: 270px }
.edit, .view { flex: 1; min-height: 0; display: flex; flex-direction: column; padding: 12px 14px; gap: 10px }
.ta-w { flex: 1; min-height: 60px; position: relative; border: var(--bd2); background: #fffdf5 }
.ta { width: 100%; height: 100%; border: 0; outline: none; resize: none; background: none; padding: 8px 12px 20px; font: 13px/1.6 ui-monospace, Menlo, Consolas, monospace }
.ta-w:focus-within { background: #fffbe0 }
.cnt { position: absolute; right: 8px; bottom: 4px; font-size: 12px; color: var(--muted) }
.ser { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; padding: 8px; border: var(--bd2); background: #fff7d6; flex: none }
.ser label { display: flex; align-items: center; gap: 4px; font-size: 12px }
.ser .field { height: 26px; width: 64px; padding: 0 6px }
.sp-prev { flex: 1; min-width: 120px; font-size: 12px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis }
.bad { background: var(--orange); padding: 6px 10px; font-size: 12px; flex: none; max-height: 70px; overflow: auto }
.bad b { font-weight: 400; background: var(--white); padding: 0 4px }
.act { display: flex; align-items: center; gap: 8px; flex: none }
.kbd { font-size: 12px; color: var(--muted) }
.view { align-items: center }
.content { flex: 1; min-height: 0; width: 100%; border: var(--bd2); background: #fffdf5; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; padding: 12px; text-align: center; overflow: auto; word-break: break-all; font-family: ui-monospace, Menlo, Consolas, monospace }
.content small { font-family: var(--px); color: var(--muted) }

/* 记录 */
.hist { flex: 1 }
.hist .box-h { gap: 8px }
.rows { list-style: none; margin: 0; padding: 0; overflow: auto; flex: 1; min-height: 0; scrollbar-width: thin }
.rows li { display: flex; align-items: center; gap: 12px; padding: 8px 12px; border-bottom: var(--bd2); cursor: pointer }
.rows li:hover { background: #fffbe8 }
.rows li.on { background: #fff3b0; box-shadow: inset 4px 0 0 var(--ink) }
.thumb { width: 112px; height: 56px; flex: none; border: var(--bd2); background: var(--white); padding: 3px; cursor: zoom-in; box-shadow: 2px 2px 0 var(--ink); display: grid; grid-template: minmax(0, 1fr) / minmax(0, 1fr) }
.thumb:hover { background: var(--yellow) }
.meta { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px }
.meta .t { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: ui-monospace, Menlo, Consolas, monospace }
.meta .s { font-size: 12px; color: var(--muted); display: flex; align-items: center; gap: 8px }
.ops { display: flex; gap: 6px; flex: none }
.none { color: var(--muted); font-size: 12px; text-align: center; padding: 24px; margin: 0 }

/* 右侧 */
.col-r .box-h { gap: 8px }
.note { margin-left: auto; background: var(--ink); color: var(--yellow); padding: 2px 8px; font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0 }
.scroll { flex: 1; min-height: 0; overflow: auto; padding: 12px 14px; scrollbar-width: thin }
.pv { height: 170px; border: var(--bd2); display: grid; grid-template: minmax(0, 1fr) / minmax(0, 1fr); place-items: center; padding: 10px; background: #f6f3e8 }
.chk { background: conic-gradient(#e8e4d6 25%, #fff 0 50%, #e8e4d6 0 75%, #fff 0) 0 0 / 14px 14px }
.ph { display: flex; flex-direction: column; align-items: center; gap: 10px; color: #c9c3b0; font-size: 12px }
.sum { margin: 6px 0 0; font-size: 12px; color: var(--muted); text-align: center }
.all { display: block; margin: 4px auto 0 }
.form { display: grid; grid-template-columns: 40px 1fr; gap: 8px 10px; align-items: center; margin-top: 12px }
.form label { font-size: 12px }
.form .field { height: 30px }
.hint.full { grid-column: 1 / -1; margin: -2px 0 2px }
.colors { display: grid; grid-template-columns: 1fr 1fr; gap: 8px }
.cl { display: flex; align-items: center; gap: 6px; font-size: 12px; cursor: pointer }
.cl.off { opacity: .4 }
.cl input { width: 32px; height: 26px; border: var(--bd2); padding: 0; background: none; cursor: pointer; flex: none }
.cl .en { font-size: 8px; color: var(--muted) }
.dl { border-top: var(--bd); padding: 12px 14px 14px; flex: none; display: flex; flex-direction: column; gap: 10px; background: #fffdf5 }
.dl .btn-big { height: 46px; background: var(--green) }
.dl .btn-big:hover:not(:disabled) { background: var(--yellow) }
.dl .btn-big:disabled { cursor: not-allowed; opacity: .5 }
.dl2 { display: grid; grid-template-columns: 1fr 1fr; gap: 8px }

/* 放大 */
.lb { position: fixed; inset: 0; z-index: 50; background: rgba(17, 17, 17, .55); display: grid; place-items: center; padding: 24px }
.lb-box { width: min(760px, 100%); max-height: 100%; background: var(--white) }
.lb-box .x { margin-left: auto }
.lb-img { padding: 24px; display: grid; grid-template: minmax(0, 1fr) / minmax(0, 1fr); place-items: center; height: min(50vh, 380px) }
.lb-t { border-top: var(--bd2); padding: 10px 14px; word-break: break-all; font-family: ui-monospace, Menlo, Consolas, monospace }
.lb-a { display: flex; align-items: center; gap: 8px; padding: 10px 14px; border-top: var(--bd2) }
.lb-a .time { flex: 1; font-size: 12px; color: var(--muted) }
.dlp { background: var(--green) }

@media (max-width: 900px) {
  .bc { height: auto; grid-template-columns: minmax(0, 1fr); padding: 14px }
  .hist { height: 60vh }
  .col-r { order: -1 }
}
</style>
