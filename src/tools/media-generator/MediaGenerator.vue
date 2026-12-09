<script setup>
import { reactive, ref, computed, watch, onMounted, onBeforeUnmount, nextTick } from 'vue'
import PxChips from '@/components/PxChips.vue'
import PxToggle from '@/components/PxToggle.vue'
import PxIcon from '@/components/PxIcon.vue'
import { fmtBytes, saveBlob } from '@/shared/bytes.js'
import { scene, canvasPainter, ratioText } from './lib/scene.js'
import { overCanvasLimit } from './lib/encoders.js'
import { PRESETS, RATIOS, PATTERNS, IMG, detectFormats } from './lib/formats.js'
import { generateImages, generateVideo, generateBatch } from './lib/generate.js'
import { buildSeq, SEQ_MAX } from './lib/sequence.js'

/* ---------------- 状态 ---------------- */
const s = reactive({
  mode: 'image',
  w: 1920, h: 1080, ratio: '16:9',
  pattern: 'gradient', c1: '#5b3df5', c2: '#ff6fb5', label: true, guides: true,
  formats: ['png'], quality: 90, tSize: '', tUnit: 1024,
  vfmt: null, fps: 30, dur: 5, rateMode: 'auto', mbps: 8, vSize: '', vUnit: 1048576, audio: true,
  batch: false, seqKind: 'num', seqStart: '1', seqCount: 9, seqList: 'A1, A2, B1, B2',
})
const caps = reactive({ img: {}, video: [] })
const busy = ref(false)
const prog = reactive({ text: '', frac: 0, show: false, err: false })
const results = ref([])

/* ---------------- 选项 ---------------- */
const presetOptions = PRESETS
const ratioOpts = RATIOS.map(r => ({ value: r, label: r }))
const patternOpts = PATTERNS.map(p => ({ value: p.id, label: p.label }))
const imgOpts = computed(() => IMG.map(f => ({ value: f.id, label: f.label, disabled: caps.img[f.id] === false, title: caps.img[f.id] === false ? '当前浏览器不支持编码' : f.label })))
const vOpts = computed(() => caps.video.map(v => ({ value: v.id, label: v.label })))
const fpsOpts = [24, 25, 30, 50, 60].map(v => ({ value: v, label: String(v) }))
const durOpts = [1, 3, 5, 10, 30].map(v => ({ value: v, label: v + 's' }))
const rateOpts = [{ value: 'auto', label: '自动' }, { value: 'mbps', label: '码率' }, { value: 'target', label: '目标大小' }]

/* ---------------- 批量序号 ---------------- */
const seqKindOpts = [{ value: 'num', label: '数字' }, { value: 'alpha', label: '字母' }, { value: 'list', label: '自定义' }]
const seqs = computed(() => s.batch ? buildSeq({ kind: s.seqKind, start: s.seqStart, count: s.seqCount, list: s.seqList }) : [])
const seqPreview = computed(() => {
  const a = seqs.value.map(q => q.text)
  return a.length <= 6 ? a.join(', ') : `${a.slice(0, 4).join(', ')} … ${a[a.length - 1]}`
})
function setSeqKind(k) {
  if (k === s.seqKind) return
  s.seqKind = k
  if (k === 'num') s.seqStart = '1'
  if (k === 'alpha') s.seqStart = 'A'
}
const batchTime = computed(() => isRecorded.value && s.mode === 'video' && seqs.value.length ? Math.ceil(seqs.value.length * s.dur) : 0)
const sceneOpts = computed(() => ({ ...s, seq: seqs.value[0]?.text ?? null }))

const vf = computed(() => caps.video.find(v => v.id === s.vfmt))
const isRecorded = computed(() => !!vf.value?.mime)
const lossySelected = computed(() => s.formats.some(id => IMG.find(f => f.id === id).lossy))
const ratioNum = r => { if (r === '自由') return null; const [a, b] = r.split(':').map(Number); return a / b }
const clampDim = v => Math.min(65535, Math.max(1, Math.round(+v || 1)))
const fmtLabel = computed(() => s.mode === 'image'
  ? s.formats.map(id => IMG.find(f => f.id === id).label).join(' / ')
  : vf.value?.label || '')

/* ---------------- 尺寸联动 ---------------- */
const presetValue = computed({
  get: () => {
    for (const [, list] of PRESETS) for (const p of list) if (p[0] === s.w && p[1] === s.h) return `${p[0]}x${p[1]}`
    return ''
  },
  set: v => {
    if (!v) return
    const [w, h] = v.split('x').map(Number)
    s.w = w; s.h = h
    s.ratio = RATIOS.find(r => { const n = ratioNum(r); return n && Math.abs(n - w / h) < 1e-3 }) || '自由'
  },
})
function setW(v) { s.w = clampDim(v); const r = ratioNum(s.ratio); if (r) s.h = clampDim(s.w / r) }
function setH(v) { s.h = clampDim(v); const r = ratioNum(s.ratio); if (r) s.w = clampDim(s.h * r) }
function setRatio(r) { s.ratio = r; const n = ratioNum(r); if (n) s.h = clampDim(s.w / n) }
function swap() {
  [s.w, s.h] = [s.h, s.w]
  if (s.ratio !== '自由') { const [a, b] = s.ratio.split(':'); s.ratio = RATIOS.includes(`${b}:${a}`) ? `${b}:${a}` : '自由' }
}
function dice() {
  const hsl = (h, sat, l) => {
    const a = sat * Math.min(l, 1 - l)
    const f = n => { const k = (n + h / 30) % 12; return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0') }
    return '#' + f(0) + f(8) + f(4)
  }
  const h = Math.random() * 360
  s.c1 = hsl(h, 0.75, 0.5); s.c2 = hsl((h + 80 + Math.random() * 120) % 360, 0.8, 0.62)
}

/* ---------------- 码率 / 信息 ---------------- */
const imgTarget = computed(() => Math.round((+s.tSize || 0) * s.tUnit))
const vTarget = computed(() => s.rateMode === 'target' ? Math.round((+s.vSize || 0) * s.vUnit) : 0)
const bps = computed(() => {
  if (s.rateMode === 'mbps') return Math.max(100e3, s.mbps * 1e6)
  if (s.rateMode === 'target' && vTarget.value > 0) return Math.max(100e3, (vTarget.value * 8 / s.dur - (s.audio ? 128e3 : 0)) * 0.96)
  return Math.min(80e6, Math.max(500e3, s.w * s.h * s.fps * 0.1))
})
const meta = computed(() => {
  const px = s.w * s.h
  const items = [
    { k: '尺寸', v: `${s.w}×${s.h}` },
    { k: '比例', v: ratioText(s.w, s.h) },
    { k: '像素', v: (px / 1e6).toFixed(px < 1e5 ? 4 : 2) + 'MP' },
    { k: 'RGBA', v: fmtBytes(px * 4) },
  ]
  if (s.mode === 'video') {
    items.push({ k: '帧数', v: Math.max(1, Math.round(s.dur * s.fps)) })
    if (isRecorded.value) items.push({ k: '码率', v: (bps.value / 1e6).toFixed(2) + 'Mbps' }, { k: '预计', v: '≈' + fmtBytes(Math.round((bps.value + (s.audio ? 128e3 : 0)) * s.dur / 8)) })
  }
  return items
})
const overLimit = computed(() => overCanvasLimit(s.w, s.h))
const vHint = computed(() => {
  if (!vf.value) return ''
  if (isRecorded.value) return `实时录制：${s.dur} 秒约需 ${s.dur} 秒，请保持页面在前台`
  return vf.value.id === 'gif' ? 'GIF 逐帧编码，256 色抖动，最高约 50fps' : '每帧导出无损 PNG 并打包 ZIP'
})

/* ---------------- 预览 ---------------- */
const pv = ref(null), wrap = ref(null)
let raf = 0, t0 = performance.now(), ro = null
function drawPreview(t = null) {
  const c = pv.value, box = wrap.value
  if (!c || !box) return
  const { width, height } = box.getBoundingClientRect()
  const bw = Math.max(40, width - 36), bh = Math.max(40, height - 36), dpr = window.devicePixelRatio || 1
  const fit = Math.min(bw / s.w, bh / s.h)
  const cssW = Math.max(1, s.w * fit), cssH = Math.max(1, s.h * fit)
  const cw = Math.max(1, Math.min(s.w, Math.round(cssW * dpr))), ch = Math.max(1, Math.round(cw * s.h / s.w))
  if (c.width !== cw || c.height !== ch) { c.width = cw; c.height = ch }
  c.style.width = cssW + 'px'; c.style.height = cssH + 'px'
  c.style.imageRendering = cw < cssW * dpr * 0.98 ? 'pixelated' : 'auto'
  const ctx = c.getContext('2d')
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cw, ch)
  scene(canvasPainter(ctx, cw / s.w), s.w, s.h, sceneOpts.value, fmtLabel.value, t, s.fps)
}
function loop() {
  if (s.mode !== 'video' || busy.value) { raf = 0; return }
  drawPreview(((performance.now() - t0) / 1000) % s.dur)
  raf = requestAnimationFrame(loop)
}
function startLoop() { if (!raf && s.mode === 'video') { t0 = performance.now(); raf = requestAnimationFrame(loop) } }

watch(s, () => { if (s.mode === 'image') drawPreview(); else startLoop() }, { deep: true })

onMounted(async () => {
  ro = new ResizeObserver(() => s.mode === 'image' ? drawPreview() : null)
  ro.observe(wrap.value)
  drawPreview()
  const d = await detectFormats()
  caps.img = d.img; caps.video = d.video
  s.vfmt = d.video[0].id
  s.formats = s.formats.filter(id => d.img[id])
  if (!s.formats.length) s.formats = ['png']
})
onBeforeUnmount(() => {
  cancelAnimationFrame(raf); raf = 0; ro?.disconnect()
  results.value.forEach(r => r.url && URL.revokeObjectURL(r.url))
})

/* ---------------- 生成 ---------------- */
const ui = {
  status(text, frac) { prog.show = true; prog.err = false; prog.text = text; prog.frac = frac },
  add(r) {
    results.value.unshift({ ...r, id: Math.random(), url: r.blob ? URL.createObjectURL(r.blob) : null, ext: r.name.split('.').pop().toUpperCase() })
    if (results.value.length > 40) { const old = results.value.pop(); old.url && URL.revokeObjectURL(old.url) }
  },
}
async function generate() {
  if (busy.value) return
  busy.value = true
  await nextTick()
  const opts = { ...s, formats: [...s.formats] }
  try {
    const cfg = s.mode === 'image'
      ? { ...opts, target: imgTarget.value }
      : { ...opts, vf: vf.value, bps: bps.value, target: vTarget.value }
    const list = seqs.value
    if (s.batch && !list.length) throw new Error('自定义序号列表为空')
    const out = s.batch
      ? await generateBatch(cfg, ui, list)
      : s.mode === 'image'
      ? await generateImages({ ...opts, target: imgTarget.value }, ui)
      : await generateVideo({ ...opts, vf: vf.value, bps: bps.value, target: vTarget.value }, ui)
    if (out) saveBlob(out.blob, out.name)
    prog.show = false
  } catch (e) {
    console.error(e)
    prog.show = true; prog.err = true; prog.text = '出错：' + (e.message || e); prog.frac = 0
  } finally {
    busy.value = false
    startLoop()
  }
}
function clearResults() {
  results.value.forEach(r => r.url && URL.revokeObjectURL(r.url))
  results.value = []
}
const EXT_COLOR = { PNG: 'var(--green)', JPG: 'var(--orange)', WEBP: 'var(--blue)', AVIF: 'var(--purple)', GIF: 'var(--pink)', SVG: 'var(--yellow)', MP4: 'var(--blue)', WEBM: 'var(--green)', ZIP: 'var(--yellow)' }
</script>

<template>
  <main class="mg">
    <!-- 左：画布 -->
    <section class="box col-l">
      <div class="box-h"><span class="title"><span class="en">CANVAS</span>画布</span><span class="dots"><i /><i /><i /></span></div>
      <div class="box-b scroll">
        <div class="lbl">常用预设</div>
        <select v-model="presetValue" class="field">
          <option value="">— 自定义 —</option>
          <optgroup v-for="[g, list] in presetOptions" :key="g" :label="g">
            <option v-for="p in list" :key="p[0] + 'x' + p[1]" :value="`${p[0]}x${p[1]}`">{{ p[0] }} × {{ p[1] }}{{ p[2] ? '　' + p[2] : '' }}</option>
          </optgroup>
        </select>

        <div class="lbl">宽 × 高 <small>像素</small></div>
        <div class="dims">
          <label class="dim"><span class="en">W</span><input class="field" type="number" min="1" max="65535" :value="s.w" @input="e => e.target.value && setW(e.target.value)"></label>
          <button class="btn icon" type="button" title="交换宽高" @click="swap"><PxIcon name="swap" :size="14" /></button>
          <label class="dim"><span class="en">H</span><input class="field" type="number" min="1" max="65535" :value="s.h" @input="e => e.target.value && setH(e.target.value)"></label>
        </div>

        <div class="lbl">宽高比 <small>锁定后改宽自动算高</small></div>
        <PxChips :model-value="s.ratio" :options="ratioOpts" :cols="6" @update:model-value="setRatio" />

        <div class="lbl">画面图案</div>
        <PxChips v-model="s.pattern" :options="patternOpts" :cols="3" />

        <div class="lbl">颜色</div>
        <div class="colors">
          <label class="sw"><input v-model="s.c1" type="color"><span>主色</span></label>
          <label class="sw"><input v-model="s.c2" type="color"><span>副色</span></label>
          <button class="btn icon" type="button" title="随机配色" @click="dice"><PxIcon name="dice" :size="14" /></button>
        </div>

        <PxToggle v-model="s.label">显示尺寸 / 比例文字</PxToggle>
        <PxToggle v-model="s.guides">辅助线：边框 · 中心 · 正圆</PxToggle>
      </div>
    </section>

    <!-- 中：预览 + 记录 -->
    <section class="col-c">
      <div class="box preview">
        <div class="box-h" style="background: var(--blue)">
          <span class="title"><span class="en">PREVIEW</span>预览</span>
          <span class="dots"><i /><i /><i /></span>
        </div>
        <div ref="wrap" class="stage"><canvas ref="pv" /></div>
        <div class="meta">
          <div v-for="m in meta" :key="m.k"><span>{{ m.k }}</span><b class="en">{{ m.v }}</b></div>
          <div v-if="overLimit" class="warn"><span>注意</span><b>{{ s.mode === 'image' ? '超出画布上限，仅 SVG 可生成' : '超出画布上限，无法生成' }}</b></div>
        </div>
      </div>

      <div class="box batch" :class="{ on: s.batch }">
        <div class="box-h" style="background: var(--orange)">
          <span class="title"><span class="en">BATCH</span>批量序号</span>
          <span class="bh-hint">{{ s.batch ? `共 ${seqs.length} 份 → 打包 ZIP` : '每份画面印上 1、2、3… 或 A、B、C…' }}</span>
          <PxToggle v-model="s.batch" class="bt" />
        </div>
        <div v-if="s.batch" class="batch-b">
          <PxChips :model-value="s.seqKind" :options="seqKindOpts" :cols="3" class="kind" @update:model-value="setSeqKind" />
          <template v-if="s.seqKind !== 'list'">
            <label class="tagged"><span>起始</span><input v-model="s.seqStart" class="field" :type="s.seqKind === 'num' ? 'number' : 'text'" :placeholder="s.seqKind === 'num' ? '1' : 'A'" maxlength="4"></label>
            <label class="tagged"><span>数量</span><input v-model.number="s.seqCount" class="field" type="number" min="1" :max="SEQ_MAX"></label>
          </template>
          <label v-else class="tagged wide"><span>列表</span><input v-model="s.seqList" class="field" type="text" placeholder="逗号或空格分隔，如 A1, A2, 封面"></label>
          <p class="seq-p">{{ seqPreview || '—' }}<template v-if="batchTime"> · 录制约 {{ batchTime }} 秒</template></p>
        </div>
      </div>

      <div class="box log">
        <div class="box-h" style="background: var(--green)">
          <span class="title"><span class="en">OUTPUT</span>生成记录</span>
          <button v-if="results.length" class="btn clear" type="button" @click="clearResults"><PxIcon name="trash" :size="12" />清空</button>
        </div>
        <div v-if="prog.show" class="prog" :class="{ err: prog.err }">
          <span>{{ prog.text }}</span>
          <div v-if="!prog.err" class="pbar"><i :style="{ width: Math.round(prog.frac * 100) + '%' }" /></div>
        </div>
        <ul v-if="results.length" class="list">
          <li v-for="r in results" :key="r.id">
            <span class="badge en" :style="{ background: EXT_COLOR[r.ext] || 'var(--white)' }">{{ r.ext }}</span>
            <div class="info">
              <b>{{ r.name }}</b>
              <small :class="r.tone">{{ r.sub }}</small>
            </div>
            <a v-if="r.url" class="btn" :href="r.url" :download="r.name"><PxIcon name="download" :size="12" />下载</a>
          </li>
        </ul>
        <p v-else-if="!prog.show" class="empty">还没有文件 —— 设置好参数后点右下角「生成」</p>
      </div>
    </section>

    <!-- 右：输出设置 + 生成按钮 -->
    <section class="box col-r">
      <div class="tabs">
        <button type="button" :class="{ on: s.mode === 'image' }" @click="s.mode = 'image'"><PxIcon name="image" :size="14" />图片</button>
        <button type="button" :class="{ on: s.mode === 'video' }" @click="s.mode = 'video'"><PxIcon name="film" :size="14" />视频</button>
      </div>

      <div class="box-b scroll grow">
        <template v-if="s.mode === 'image'">
          <div class="lbl">图片格式 <small>多选打包 ZIP</small></div>
          <PxChips v-model="s.formats" :options="imgOpts" :cols="3" multiple />

          <template v-if="lossySelected">
            <div class="lbl">有损质量 <small class="en">{{ s.quality }}%</small></div>
            <input v-model.number="s.quality" type="range" min="1" max="100">
          </template>

          <div class="lbl">目标文件大小 <small>留空 = 自然大小</small></div>
          <div class="row">
            <input v-model="s.tSize" class="field" type="number" min="0" step="any" placeholder="500">
            <select v-model.number="s.tUnit" class="field unit">
              <option :value="1">B</option><option :value="1024">KB</option><option :value="1048576">MB</option>
            </select>
          </div>
          <p class="hint">偏大用元数据块精确补齐到字节；偏小则自动降低有损质量。</p>
        </template>

        <template v-else>
          <div class="lbl">容器 · 编码 <small>按浏览器支持筛选</small></div>
          <PxChips v-model="s.vfmt" :options="vOpts" :cols="3" />

          <div class="lbl">帧率 <small>fps</small></div>
          <div class="row">
            <PxChips v-model="s.fps" :options="fpsOpts" class="flex1" />
            <input class="field num" type="number" min="1" max="120" :value="s.fps" @change="e => s.fps = Math.min(120, Math.max(1, +e.target.value || 30))">
          </div>

          <div class="lbl">时长 <small>秒</small></div>
          <div class="row">
            <PxChips v-model="s.dur" :options="durOpts" class="flex1" />
            <input class="field num" type="number" min="0.5" max="600" step="0.5" :value="s.dur" @change="e => s.dur = Math.min(600, Math.max(0.5, +e.target.value || 5))">
          </div>

          <template v-if="isRecorded">
            <div class="lbl">码率控制</div>
            <PxChips v-model="s.rateMode" :options="rateOpts" :cols="3" />
            <div v-if="s.rateMode === 'mbps'" class="row mt">
              <input v-model.number="s.mbps" class="field" type="number" min="0.1" step="0.1"><span class="en unit-t">Mbps</span>
            </div>
            <div v-if="s.rateMode === 'target'" class="row mt">
              <input v-model="s.vSize" class="field" type="number" min="0" step="any" placeholder="10">
              <select v-model.number="s.vUnit" class="field unit"><option :value="1024">KB</option><option :value="1048576">MB</option></select>
            </div>
            <PxToggle v-model="s.audio">音轨：每秒 1kHz 提示音</PxToggle>
          </template>
          <p class="hint">{{ vHint }}</p>
        </template>
      </div>

      <div class="go">
        <button class="btn-big" type="button" :disabled="busy" @click="generate">
          <PxIcon :name="busy ? 'download' : 'play'" :size="16" />
          <span v-if="busy" class="zh">生成中…</span>
          <span v-else-if="s.batch" class="zh">批量生成 {{ seqs.length }} 份 ZIP</span>
          <span v-else-if="s.mode === 'image'" class="zh">{{ s.formats.length > 1 ? `生成 ${s.formats.length} 种格式 ZIP` : '生成并下载' }}</span>
          <span v-else class="zh">开始生成视频</span>
        </button>
      </div>
    </section>
  </main>
</template>

<style scoped>
/* 一屏布局：三栏都在视口内，生成按钮永远可见 */
.mg {
  height: calc(100dvh - var(--hdr));
  display: grid;
  grid-template-columns: 300px minmax(0, 1fr) 312px;
  gap: 20px;
  padding: 18px 24px 24px 18px;
}
.scroll { overflow: auto; scrollbar-width: thin }
.grow { flex: 1 }

/* 左栏 */
.dims { display: grid; grid-template-columns: 1fr auto 1fr; gap: 8px; align-items: center }
.dim { position: relative }
.dim span { position: absolute; right: 8px; top: 11px; font-size: 8px; color: var(--muted); pointer-events: none }
.colors { display: flex; gap: 8px; align-items: center }
.sw { flex: 1; display: flex; align-items: center; gap: 8px; height: 32px; border: var(--bd2); padding: 0 8px 0 3px; background: var(--white); cursor: pointer }
.sw input { width: 24px; height: 24px; border: var(--bd2); padding: 0; background: none; cursor: pointer }
.sw input::-webkit-color-swatch-wrapper { padding: 0 }
.sw input::-webkit-color-swatch { border: 0 }

/* 中栏 */
.col-c { display: flex; flex-direction: column; gap: 20px; min-height: 0 }
.preview { flex: 1 1 62%; min-height: 0 }
.stage {
  flex: 1;
  min-height: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  background-color: #eee;
  background-image: conic-gradient(#d8d8d8 25%, transparent 0 50%, #d8d8d8 0 75%, transparent 0);
  background-size: 16px 16px;
}
.stage canvas { display: block; border: var(--bd2); box-shadow: var(--sh-s) }
.meta { display: flex; flex-wrap: wrap; border-top: var(--bd); flex: none }
.meta div { display: flex; flex-direction: column; gap: 4px; padding: 8px 14px; border-right: var(--bd2) }
.meta span { font-size: 12px; color: var(--muted) }
.meta b { font-size: 10px; font-weight: 400; white-space: nowrap }
.meta .warn { background: var(--orange) }
.meta .warn span { color: var(--ink) }
.meta .warn b { font-family: var(--px); font-size: 12px }

.log { flex: 1 1 38%; min-height: 150px; max-height: 300px }
.clear { margin-left: auto; height: 24px; padding: 0 8px }
.prog { padding: 10px 14px; border-bottom: var(--bd2); display: flex; flex-direction: column; gap: 8px; flex: none }
.prog.err { background: var(--orange) }
.list { list-style: none; margin: 0; padding: 10px 14px; display: flex; flex-direction: column; gap: 8px; overflow: auto; flex: 1; min-height: 0 }
.list li { display: flex; align-items: center; gap: 10px; border: var(--bd2); padding: 6px 8px; background: var(--white); animation: drop .2s steps(3) }
@keyframes drop { from { transform: translateY(-6px); opacity: 0 } }
.badge { flex: none; width: 52px; text-align: center; font-size: 8px; padding: 6px 0; border: var(--bd2) }
.info { flex: 1; display: flex; flex-direction: column }
.info b { font-weight: 400; overflow: hidden; text-overflow: ellipsis; white-space: nowrap }
.info small { font-size: 12px; color: var(--muted) }
.info small.good { color: #0b7a4b }
.info small.warn { color: #b44a00 }
.list .btn { height: 28px; padding: 0 10px }
.empty { margin: auto; padding: 16px; color: var(--muted); text-align: center }

/* 右栏 */
.tabs { display: grid; grid-template-columns: 1fr 1fr; border-bottom: var(--bd); flex: none }
.tabs button { height: 40px; border: 0; background: var(--white); display: flex; align-items: center; justify-content: center; gap: 8px; cursor: pointer; font-size: 12px }
.tabs button + button { border-left: var(--bd) }
.tabs button:hover { background: #fff7cf }
.tabs button.on { background: var(--pink) }
.row { display: flex; gap: 8px; align-items: center }
.row.mt { margin-top: 8px }
.flex1 { flex: 1; flex-wrap: nowrap }
.flex1 :deep(.chip) { padding: 0 5px; flex: 1 }
.num { flex: 0 0 52px; padding: 0 4px }
.unit { flex: 0 0 66px }
.unit-t { font-size: 8px }
.batch { flex: none }
.batch .box-h { gap: 10px }
.bh-hint { flex: 1; font-size: 12px; text-align: right; overflow: hidden; white-space: nowrap; text-overflow: ellipsis }
.bt { margin: 0 }
.batch-b { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 10px 14px; background: #fff3e6 }
.kind { flex: 0 0 168px }
.tagged { position: relative; flex: 0 0 110px }
.tagged.wide { flex: 1 1 220px }
.tagged span { position: absolute; right: 8px; top: 50%; transform: translateY(-50%); font-size: 12px; color: var(--muted); pointer-events: none }
.tagged input { padding-right: 40px }
.seq-p { flex: 1 1 120px; margin: 0; font-size: 12px; color: var(--muted); overflow: hidden; white-space: nowrap; text-overflow: ellipsis }
.go { padding: 14px 20px 20px 14px; border-top: var(--bd); background: var(--paper); flex: none }

/* 窄屏：单列自然滚动，生成按钮吸底 */
@media (max-width: 1180px) {
  .mg { height: auto; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); padding: 14px 18px 18px 14px }
  .col-c { grid-column: 1 / -1; order: -1 }
  .preview { height: 52vh; flex: none }
  .log { max-height: 340px }
  .mg { padding-bottom: 110px }
  .go { position: fixed; left: 0; right: 0; bottom: 0; z-index: 5; padding: 12px 22px 18px 16px }
}
@media (max-width: 720px) {
  .mg { grid-template-columns: minmax(0, 1fr) }
  .preview { height: 42vh }
}
</style>
