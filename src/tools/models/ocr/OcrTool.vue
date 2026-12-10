<script setup>
import { ref, reactive, computed, watch, onMounted, onBeforeUnmount, nextTick, toRaw } from 'vue'
import PxIcon from '@/components/PxIcon.vue'
import PxChips from '@/components/PxChips.vue'
import PxToggle from '@/components/PxToggle.vue'
import ImageDrop from '@/components/ImageDrop.vue'
import { load } from '@/shared/image/codec.js'
import { saveBlob, fmtBytes } from '@/shared/bytes.js'
import { MODELS, LEVELS, LAYOUTS, DEFAULTS, modelOf, sizeNote, state, prepare, recognize, compose, ordered } from './lib/ocr.js'
import * as store from './lib/store.js'

const LS = 'pixelkit.ocr.v1'
const MAX = 100
let saved = {}
try { saved = JSON.parse(localStorage.getItem(LS) || '{}') } catch { /* ignore */ }
const prefs = reactive({ ...DEFAULTS, ...saved })
if (!MODELS.some(m => m.key === prefs.model)) prefs.model = DEFAULTS.model
watch(prefs, () => localStorage.setItem(LS, JSON.stringify(prefs)), { deep: true })

const note = ref('')
function flash(t) { note.value = t; setTimeout(() => { if (note.value === t) note.value = '' }, 2400) }

/* ---------- 记录 ---------- */
// 记录：{ id, time, name, blob, w, h, lines, edited, model, level, ms }，运行时再加 status / err
const list = ref([])
const curId = ref(null)
const cur = computed(() => list.value.find(r => r.id === curId.value) || null)
const urls = new Map()
const urlOf = r => { if (!urls.has(r.id)) urls.set(r.id, URL.createObjectURL(r.blob)); return urls.get(r.id) }
const plain = r => ({ id: r.id, time: r.time, name: r.name, blob: r.blob, w: r.w, h: r.h, lines: structuredClone(toRaw(r.lines).map(l => toRaw(l))), edited: r.edited ?? null, model: r.model, level: r.level, ms: r.ms })
const save = r => store.put(plain(r)).catch(() => flash('浏览器存储空间不足，这条记录没能保存'))

onMounted(async () => {
  prepare(prefs.model) // 进页面就开始下模型，选图的工夫基本就下完了
  try {
    const rs = await store.all()
    list.value = [...list.value, ...rs.map(r => ({ ...r, status: 'done' }))]
    curId.value ??= list.value[0]?.id ?? null
  } catch { flash('读取历史记录失败') }
})

// 浏览器能直接解码的格式原样用；TIFF / HEIC / ICO 等先转成 PNG
async function decodable(file) {
  try { const b = await createImageBitmap(file); const s = [b.width, b.height]; b.close(); return { blob: file, w: s[0], h: s[1] } }
  catch {
    const it = await load(file)
    const blob = await (await fetch(it.url)).blob()
    URL.revokeObjectURL(it.url)
    return { blob, w: it.width, h: it.height }
  }
}

async function onFiles(files) {
  const fresh = []
  for (const f of files) {
    try {
      const { blob, w, h } = await decodable(f)
      const r = reactive({ id: Date.now() + Math.random(), time: Date.now(), name: f.name || 'image', blob, w, h, lines: [], edited: null, model: prefs.model, level: prefs.level, ms: 0, status: 'queued', err: '' })
      list.value.unshift(r); fresh.push(r)
    } catch (e) { flash(`${f.name}：${e.message || '读取失败'}`) }
  }
  if (!fresh.length) return
  curId.value = fresh[fresh.length - 1].id
  while (list.value.length > MAX) { const old = list.value.pop(); store.del(old.id).catch(() => {}); drop(old.id) }
  for (const r of fresh.reverse()) run(r)
}

async function run(r) {
  const { model, level } = prefs
  r.status = 'running'; r.err = ''
  try {
    const out = await recognize(r.blob, { model, level, minScore: prefs.minScore })
    Object.assign(r, { lines: ordered(out.lines), ms: out.ms, model, level, edited: null, status: 'done' })
    if (!out.lines.length) flash('没有识别到文字')
    if (list.value.includes(r)) save(r)
  } catch (e) { r.status = 'error'; r.err = e.message || '识别失败' }
}
const rerun = () => cur.value && run(cur.value)
const queued = computed(() => list.value.filter(r => r.status === 'queued' || r.status === 'running').length)

function drop(id) { const u = urls.get(id); if (u) { URL.revokeObjectURL(u); urls.delete(id) } }
function remove(r) {
  const k = list.value.indexOf(r)
  list.value.splice(k, 1)
  store.del(r.id).catch(() => {}); drop(r.id)
  if (curId.value === r.id) curId.value = list.value[Math.min(k, list.value.length - 1)]?.id ?? null
}
const confirmClear = ref(false)
function clearAll() {
  if (!confirmClear.value) { confirmClear.value = true; setTimeout(() => { confirmClear.value = false }, 3000); return }
  list.value.forEach(r => drop(r.id)); list.value = []; curId.value = null; confirmClear.value = false
  store.clear().catch(() => {})
}

/* ---------- 文本 ---------- */
const tab = ref('text')
const composed = computed(() => (cur.value ? compose(cur.value.lines, prefs.layout) : ''))
const text = computed({
  get: () => cur.value?.edited ?? composed.value,
  set: v => { if (!cur.value) return; cur.value.edited = v === composed.value ? null : v; clearTimeout(st); st = setTimeout(() => save(cur.value), 400) },
})
let st = 0
function restore() { if (cur.value) { cur.value.edited = null; save(cur.value) } }
const chars = computed(() => text.value.replace(/\s/g, '').length)

async function copy(t, msg = '已复制') {
  try { await navigator.clipboard.writeText(t); flash(msg) } catch { flash('浏览器不允许访问剪贴板') }
}
const base = r => (r.name.replace(/\.[^.]+$/, '') || 'ocr').slice(0, 40)
function downloadTxt() { saveBlob(new Blob([text.value], { type: 'text/plain;charset=utf-8' }), `${base(cur.value)}_ocr.txt`) }
function downloadJson() {
  const r = cur.value
  const j = { image: { name: r.name, width: r.w, height: r.h }, text: text.value, lines: r.lines.map(l => ({ text: l.text, score: l.score, box: l.pts })) }
  saveBlob(new Blob([JSON.stringify(j, null, 2)], { type: 'application/json' }), `${base(r)}_ocr.json`)
}

/* ---------- 图片查看 ---------- */
const fit = ref(true)
const hot = ref(-1) // 悬停 / 选中的行
const lineList = ref(null)
watch(curId, () => { hot.value = -1 })
function pickBox(i) {
  hot.value = i
  copy(cur.value.lines[i].text, `已复制：${cur.value.lines[i].text.slice(0, 20)}`)
  if (tab.value === 'lines') nextTick(() => lineList.value?.children[i]?.scrollIntoView({ block: 'nearest' }))
}
const poly = l => l.pts.map(p => p.join(',')).join(' ')

const model = computed(() => modelOf(prefs.model))
const ld = computed(() => state.models[prefs.model] || { phase: 'idle', loaded: 0, total: 0 })
const pct = computed(() => (ld.value.total ? Math.min(100, Math.round(ld.value.loaded / ld.value.total * 100)) : 0))
watch(() => prefs.model, k => prepare(k))
// 当前记录和右侧设置不一致时，提示可以重新识别
const stale = computed(() => {
  const r = cur.value
  if (!r || r.status !== 'done') return ''
  const d = []
  if ((r.model || 'v6-small') !== prefs.model) d.push(model.value.label)
  if (r.level !== prefs.level) d.push(`「${LEVELS.find(l => l.value === prefs.level).label}」精度`)
  return d.join(' + ')
})
const levelHint = computed(() => LEVELS.find(l => l.value === prefs.level)?.hint)
const fmtTime = t => {
  const d = new Date(t), p = n => String(n).padStart(2, '0')
  const hm = `${p(d.getHours())}:${p(d.getMinutes())}`
  return d.toDateString() === new Date().toDateString() ? hm : `${d.getMonth() + 1}-${p(d.getDate())} ${hm}`
}
const avg = computed(() => {
  const ls = cur.value?.lines || []
  return ls.length ? Math.round(ls.reduce((a, l) => a + l.score, 0) / ls.length * 100) : 0
})

onBeforeUnmount(() => { clearTimeout(st); urls.forEach(u => URL.revokeObjectURL(u)); urls.clear() })
</script>

<template>
  <main class="ocr">
    <div class="col-l">
      <!-- 图片 -->
      <section class="box img">
        <div class="box-h">
          <span class="title"><span class="en">IMAGE</span>{{ cur ? cur.name : '图片' }}</span>
          <span v-if="cur" class="dim en">{{ cur.w }}×{{ cur.h }}</span>
          <span class="sp" />
          <template v-if="cur">
            <button type="button" class="btn mini" @click="fit = !fit">{{ fit ? '原始尺寸' : '适应窗口' }}</button>
          </template>
          <span class="dots"><i /><i /><i /></span>
        </div>
        <div v-if="cur" class="stage" :class="{ fit }">
          <svg
            :viewBox="`0 0 ${cur.w} ${cur.h}`" :width="fit ? '100%' : cur.w" :height="fit ? '100%' : cur.h"
            preserveAspectRatio="xMidYMid meet" @mouseleave="hot = -1"
          >
            <image :href="urlOf(cur)" :width="cur.w" :height="cur.h" />
            <g v-if="prefs.boxes && cur.status === 'done'">
              <polygon
                v-for="(l, i) in cur.lines" :key="i" :points="poly(l)" :class="{ hot: hot === i, low: l.score < 0.8 }"
                @mouseenter="hot = i" @click="pickBox(i)"
              ><title>{{ l.text }}（点击复制）</title></polygon>
            </g>
          </svg>
          <div v-if="cur.status !== 'done'" class="mask">
            <div class="mask-b">
              <template v-if="cur.status === 'error'">
                <b>识别失败</b><span>{{ cur.err }}</span>
                <button type="button" class="btn mini" @click="rerun">重试</button>
              </template>
              <template v-else-if="ld.phase === 'loading'">
                <b>正在下载 {{ model.label }} 模型 {{ pct }}%</b>
                <div class="bar"><i :style="{ width: pct + '%' }" /></div>
                <span>{{ fmtBytes(ld.loaded) }} / {{ fmtBytes(ld.total) }} · 只需下载一次</span>
              </template>
              <template v-else>
                <b>{{ cur.status === 'queued' ? '排队中…' : state.step || '识别中…' }}</b>
                <div class="bar run"><i /></div>
              </template>
            </div>
          </div>
        </div>
        <div v-else class="empty">
          <ImageDrop @files="onFiles" />
          <div class="model">
            <template v-if="ld.phase === 'loading'">
              <span>{{ model.label }} 模型下载中 {{ pct }}%（{{ fmtBytes(ld.loaded) }} / {{ fmtBytes(ld.total) }}）</span>
              <div class="bar"><i :style="{ width: pct + '%' }" /></div>
            </template>
            <span v-else-if="ld.phase === 'ready'" class="ok">{{ model.label }} 模型已就绪</span>
            <span v-else-if="ld.phase === 'error'" class="bad">模型加载失败：{{ ld.error }} <button type="button" class="link" @click="prepare(prefs.model)">重试</button></span>
            <p class="hint">用 PaddleOCR 在你的浏览器里识别，图片不会上传。首次使用要下载模型（{{ sizeNote(model) }}），之后走浏览器缓存。支持中英文、数字、竖排文字，可在右侧切换模型。</p>
          </div>
        </div>
      </section>

      <!-- 记录 -->
      <section class="box hist">
        <div class="box-h" style="background: var(--blue)">
          <span class="title"><span class="en">HISTORY</span>共 {{ list.length }} 张<template v-if="queued">，{{ queued }} 张识别中</template></span>
          <span class="sp" />
          <button v-if="list.length" type="button" class="btn mini" :class="{ warn: confirmClear }" @click="clearAll"><PxIcon name="trash" :size="10" />{{ confirmClear ? '再点一次确认' : '清空' }}</button>
        </div>
        <div class="strip">
          <ImageDrop v-if="list.length" class="add" compact @files="onFiles" />
          <div v-for="r in list" :key="r.id" class="th" :class="{ on: r.id === curId }" :title="r.name" @click="curId = r.id">
            <img :src="urlOf(r)" alt="">
            <span class="badge" :class="r.status">{{ r.status === 'done' ? `${r.lines.length} 行` : r.status === 'error' ? '失败' : r.status === 'queued' ? '排队' : '识别中' }}</span>
            <span class="tm">{{ fmtTime(r.time) }}</span>
            <button type="button" class="x" title="删除" @click.stop="remove(r)">✕</button>
          </div>
          <p v-if="!list.length" class="none">识别过的图片会保存在这里（只存在你的浏览器里）</p>
        </div>
      </section>
    </div>

    <!-- 右：文本 -->
    <section class="box col-r">
      <div class="box-h" style="background: var(--green)">
        <span class="title"><span class="en">TEXT</span>识别结果</span>
        <span v-if="note" class="note">{{ note }}</span>
      </div>
      <div class="tabs">
        <button type="button" :class="{ on: tab === 'text' }" @click="tab = 'text'">全文</button>
        <button type="button" :class="{ on: tab === 'lines' }" @click="tab = 'lines'">逐行 <span class="en">{{ cur?.lines.length || 0 }}</span></button>
        <span class="sp" />
        <span v-if="cur?.status === 'done' && cur.lines.length" class="stat">{{ modelOf(cur.model).label.replace('PP-OCR', '') }} · {{ chars }} 字 · 置信度 {{ avg }}% · {{ (cur.ms / 1000).toFixed(1) }}s</span>
      </div>
      <div class="res">
        <template v-if="tab === 'text'">
          <textarea v-model="text" class="ta" spellcheck="false" :placeholder="cur ? (cur.status === 'done' ? '没有识别到文字' : '识别中…') : '拖入、选择或 Ctrl+V 粘贴图片，识别结果会显示在这里，可以直接修改'" :disabled="!cur || cur.status !== 'done'" />
          <p v-if="cur?.edited != null" class="edited">已手动修改 · <button type="button" class="link" @click="restore">恢复识别结果</button></p>
        </template>
        <ol v-else ref="lineList" class="lines">
          <li v-for="(l, i) in cur?.lines || []" :key="i" :class="{ hot: hot === i }" title="点击复制这一行" @mouseenter="hot = i" @mouseleave="hot = -1" @click="copy(l.text)">
            <span class="no en">{{ i + 1 }}</span>
            <span class="t">{{ l.text }}</span>
            <span class="sc en" :class="{ low: l.score < 0.8 }">{{ Math.round(l.score * 100) }}%</span>
          </li>
          <li v-if="!cur?.lines.length" class="nil">{{ cur ? '暂无' : '还没有图片' }}</li>
        </ol>
      </div>

      <div class="set">
        <div class="lbl">识别模型 <small v-if="ld.phase === 'loading'">下载中 {{ pct }}%</small><small v-else-if="ld.phase === 'ready'">已就绪</small></div>
        <PxChips v-model="prefs.model" :options="MODELS.map(m => ({ value: m.key, label: `${m.label.replace('PP-OCR', '')} · ${m.size}` }))" :cols="2" />
        <p class="hint mh">{{ model.hint }}</p>
        <div class="lbl">识别精度 <small>{{ levelHint }}</small></div>
        <PxChips v-model="prefs.level" :options="LEVELS" :cols="3" />
        <button v-if="stale" type="button" class="btn mini re" @click="rerun">用 {{ stale }} 重新识别这张</button>
        <div class="lbl">排版</div>
        <PxChips v-model="prefs.layout" :options="LAYOUTS" :cols="2" />
        <PxToggle v-model="prefs.boxes">在图上标出文字框（点框可复制）</PxToggle>
      </div>

      <div class="dl">
        <button type="button" class="btn-big" :disabled="!cur || cur.status !== 'done' || !text" @click="copy(text, '全文已复制')">
          <PxIcon name="copy" :size="16" /><span class="zh">复制全文</span>
        </button>
        <div class="dl2">
          <button type="button" class="btn mini" :disabled="!cur || cur.status !== 'done'" @click="downloadTxt">下载 TXT</button>
          <button type="button" class="btn mini" :disabled="!cur || cur.status !== 'done'" title="包含每行文字的坐标和置信度" @click="downloadJson">导出 JSON</button>
        </div>
      </div>
    </section>
  </main>
</template>

<style scoped>
.ocr {
  height: calc(100dvh - var(--hdr));
  display: grid;
  grid-template-columns: minmax(0, 1fr) 380px;
  gap: 20px;
  padding: 18px 24px 24px 18px;
}
.col-l { display: flex; flex-direction: column; gap: 20px; min-height: 0 }
.sp { flex: 1 }
.link { border: 0; background: none; text-decoration: underline; cursor: pointer; font: inherit; font-size: 12px; padding: 0 }
.btn.mini { height: 26px; padding: 0 8px; box-shadow: 2px 2px 0 var(--ink); gap: 6px; font-size: 12px }
.btn:disabled { opacity: .4; cursor: default }
.btn.warn { background: var(--orange) }
.box-h { gap: 8px }
.box-h .title { overflow: hidden; text-overflow: ellipsis }
.dim { font-size: 8px; color: var(--ink); opacity: .7; flex: none }

/* 图片 */
.img { flex: 1; min-height: 0 }
.stage { flex: 1; min-height: 0; position: relative; overflow: auto; background: conic-gradient(#e8e4d6 25%, #fff 0 50%, #e8e4d6 0 75%, #fff 0) 0 0 / 14px 14px; scrollbar-width: thin }
.stage.fit { overflow: hidden; padding: 10px }
.stage svg { display: block }
polygon { fill: rgba(91, 140, 255, .12); stroke: var(--blue); stroke-width: 1.5; vector-effect: non-scaling-stroke; cursor: copy }
polygon.low { stroke: var(--orange); fill: rgba(255, 140, 66, .12) }
polygon.hot { fill: rgba(255, 210, 63, .45); stroke: var(--ink); stroke-width: 2 }
.mask { position: absolute; inset: 0; background: rgba(255, 253, 245, .7); display: grid; place-items: center }
.mask-b { border: var(--bd); background: var(--white); box-shadow: var(--sh-s); padding: 14px 18px; display: flex; flex-direction: column; align-items: center; gap: 8px; min-width: 260px; text-align: center }
.mask-b b { font-weight: 400 }
.mask-b span { font-size: 12px; color: var(--muted) }
.bar { width: 100%; height: 14px; border: var(--bd2); background: var(--white); overflow: hidden }
.bar i { display: block; height: 100%; background: repeating-linear-gradient(90deg, var(--green) 0 8px, transparent 8px 10px); transition: width .2s }
.bar.run i { width: 40%; animation: slide 1s linear infinite }
@keyframes slide { from { transform: translateX(-100%) } to { transform: translateX(250%) } }
.empty { flex: 1; min-height: 0; padding: 16px; display: flex; flex-direction: column; gap: 14px; overflow: auto }
.empty > .drop { flex: 1; min-height: 160px }
.model { display: flex; flex-direction: column; gap: 6px; font-size: 12px }
.model .bar { max-width: 360px }
.model .hint { margin: 0 }
.ok { color: #138a5a }
.bad { color: #c2410c }

/* 记录 */
.hist { flex: none; height: 150px }
.strip { flex: 1; min-height: 0; display: flex; gap: 10px; padding: 10px 12px; overflow-x: auto; overflow-y: hidden; scrollbar-width: thin; align-items: stretch }
.strip .add { flex: none; width: 150px; flex-direction: column; text-align: center; justify-content: center; padding: 6px }
.strip .add :deep(.t) { flex-direction: column; align-items: center; gap: 2px }
.strip .add :deep(small) { display: none }
.th { position: relative; flex: none; width: 110px; border: var(--bd2); background: var(--white); cursor: pointer; box-shadow: 2px 2px 0 var(--ink); overflow: hidden }
.th img { width: 100%; height: 100%; object-fit: cover; display: block }
.th.on { outline: 3px solid var(--yellow); outline-offset: -5px; box-shadow: 3px 3px 0 var(--ink) }
.th:hover .x { display: grid }
.badge { position: absolute; left: 0; top: 0; background: var(--ink); color: var(--white); font-size: 12px; padding: 0 6px }
.badge.running, .badge.queued { background: var(--yellow); color: var(--ink) }
.badge.error { background: var(--orange); color: var(--ink) }
.tm { position: absolute; left: 0; bottom: 0; right: 0; background: rgba(255, 255, 255, .85); font-size: 12px; padding: 0 6px; border-top: var(--bd2) }
.x { display: none; position: absolute; right: 2px; top: 2px; width: 20px; height: 20px; place-items: center; border: var(--bd2); background: var(--white); cursor: pointer; font-size: 10px; padding: 0 }
.x:hover { background: var(--orange) }
.none { color: var(--muted); font-size: 12px; margin: auto }

/* 右侧 */
.note { margin-left: auto; background: var(--ink); color: var(--yellow); padding: 2px 8px; font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0 }
.tabs { display: flex; align-items: stretch; border-bottom: var(--bd2); flex: none }
.tabs button { border: 0; border-right: var(--bd2); background: #f6f3e8; font: inherit; padding: 6px 14px; cursor: pointer; display: flex; align-items: center; gap: 6px }
.tabs button.on { background: var(--white); box-shadow: inset 0 -4px 0 var(--yellow) }
.tabs .en { font-size: 8px }
.stat { align-self: center; padding: 0 10px; font-size: 12px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis }
.res { flex: 1; min-height: 0; display: flex; flex-direction: column; position: relative }
.ta { flex: 1; min-height: 0; width: 100%; border: 0; outline: none; resize: none; background: #fffdf5; padding: 12px 14px; font: 14px/1.7 "PingFang SC", "Microsoft YaHei", sans-serif; -webkit-font-smoothing: auto; scrollbar-width: thin }
.ta:focus { background: #fffbe0 }
.ta:disabled { color: var(--muted) }
.edited { margin: 0; padding: 4px 14px; font-size: 12px; color: var(--muted); border-top: 1px dashed #c9c3b0; background: #fffdf5 }
.lines { list-style: none; margin: 0; padding: 0; overflow: auto; flex: 1; min-height: 0; scrollbar-width: thin }
.lines li { display: flex; gap: 10px; align-items: baseline; padding: 6px 12px; border-bottom: 1px solid #e8e4d6; cursor: copy }
.lines li.hot { background: #fff3b0 }
.lines li.nil { color: var(--muted); justify-content: center; cursor: default }
.lines .no { font-size: 8px; color: var(--muted); width: 22px; flex: none; text-align: right }
.lines .t { flex: 1; font: 14px/1.6 "PingFang SC", "Microsoft YaHei", sans-serif; -webkit-font-smoothing: auto; word-break: break-all }
.lines .sc { font-size: 8px; color: #138a5a; flex: none }
.lines .sc.low { color: #c2410c }
.set { border-top: var(--bd2); padding: 10px 14px; display: flex; flex-direction: column; gap: 8px; flex: none }
.set .lbl { margin-top: 2px }
.set .re { align-self: flex-start; background: var(--yellow) }
.set .mh { margin: -2px 0 0 }
.dl { border-top: var(--bd); padding: 12px 14px 14px; flex: none; display: flex; flex-direction: column; gap: 10px; background: #fffdf5 }
.dl .btn-big { height: 46px; background: var(--green) }
.dl .btn-big:hover:not(:disabled) { background: var(--yellow) }
.dl .btn-big:disabled { cursor: not-allowed; opacity: .5 }
.dl2 { display: grid; grid-template-columns: 1fr 1fr; gap: 8px }

@media (max-width: 900px) {
  .ocr { height: auto; grid-template-columns: minmax(0, 1fr); padding: 14px }
  .img { height: 60vh }
  .col-r { height: 80vh }
}
</style>
