<script setup>
import { ref, reactive, computed, watch, onMounted, onBeforeUnmount, nextTick } from 'vue'
import PxIcon from '@/components/PxIcon.vue'
import PxChips from '@/components/PxChips.vue'
import PxToggle from '@/components/PxToggle.vue'
import PxSelect from '@/components/PxSelect.vue'
import { fmtBytes, saveBlob } from '@/shared/bytes.js'
import { state, prepare, write, pause, cancel, strokesOf, pathOf, boundsOf, animator, svgText, svgToPng } from './lib/pen.js'

const LS = 'pixelkit.handwriting.v1'
const SAMPLE = 'The quick brown fox jumps over the lazy dog.\nWritten by a tiny model, right here in your browser.'
const INKS = ['#1a237e', '#0f4c5c', '#1b4332', '#5f0f40', '#6b2d0f', '#2b2a27', '#111111', '#c1121f']
const WIDTHS = [{ value: 0, label: '自动' }, { value: 3.5, label: '窄' }, { value: 5.5, label: '中' }, { value: 8, label: '宽' }, { value: 11, label: '很宽' }]
const BGS = [{ value: '', label: '透明' }, { value: '#ffffff', label: '白色' }]
const DEF = { text: SAMPLE, writer: 'sam', loose: 0, seed: 0, ink: '', weight: 0.0135, width: 0, line: 0.55, rules: true, animate: true, bg: '#ffffff' }
let saved = {}
try { saved = JSON.parse(localStorage.getItem(LS) || '{}') } catch { /* ignore */ }
const p = reactive({ ...DEF, ...saved })
watch(p, () => localStorage.setItem(LS, JSON.stringify(p)), { deep: true })

const S = state.hand
const pct = computed(() => (S.total ? Math.min(100, Math.round(S.got / S.total * 100)) : 0))
const names = computed(() => S.names)
// 下拉选项：编号 + 原始名字，搜编号或名字都行；作者本人的 sam 排第一
const hands = computed(() => {
  const ns = names.value, pad = String(ns.length).length
  const opts = ns.map((n, i) => ({ value: n, label: '#' + String(i + 1).padStart(pad, '0'), sub: n === 'sam' ? 'sam · 作者本人' : n, keys: String(i + 1) }))
  const k = opts.findIndex(o => o.value === 'sam')
  if (k > 0) opts.unshift(...opts.splice(k, 1))
  return opts
})
function step(d) {
  const ns = names.value, i = ns.indexOf(p.writer)
  if (ns.length) p.writer = ns[(i + d + ns.length) % ns.length]
}
const nonAscii = computed(() => [...new Set(p.text.match(/[^\x20-\x7E\n\t]/gu) || [])].slice(0, 8).join(' '))

// 每个笔迹有自己的默认墨色（按名字取哈希，和原版一致）
const AUTO = [[26, 35, 126], [15, 76, 92], [27, 67, 50], [95, 15, 64], [107, 45, 15], [43, 42, 39]]
function autoInk(w) {
  let h = 0
  for (const c of w) h = (h * 31 + c.charCodeAt(0)) % 9973
  const t = h / 9973 * AUTO.length, a = AUTO[t | 0], b = AUTO[((t | 0) + 1) % AUTO.length]
  return `rgb(${a.map((u, i) => Math.round(u + (b[i] - u) * (t % 1)))})`
}
const ink = computed(() => p.ink || autoInk(p.writer))

/* ---------- 排版 ---------- */
const NS = 'http://www.w3.org/2000/svg'
const PAD = 0.25, TOP = 0.42, SPACE = 0.16
const svg = ref(null), wrap = ref(null)
const anim = animator()
let words = [] // { p } 一个单词的笔迹点 | { br: true } 换段
let x = 0, ln = 0, width = 6, gRules = null, gInk = null

const autoWidth = () => Math.max(3.2, Math.min(9, (wrap.value?.clientWidth || 700) / 118))
const lineW = () => p.width || autoWidth()

function el(name, attrs, parent) {
  const e = document.createElementNS(NS, name)
  for (const k in attrs) e.setAttribute(k, attrs[k])
  return parent.appendChild(e)
}
function frame() {
  const n = Math.max(ln, 2)
  while (gRules.childNodes.length <= n) {
    const k = gRules.childNodes.length
    el('line', { x1: -PAD, x2: width + PAD, y1: k * p.line, y2: k * p.line }, gRules)
  }
  svg.value.setAttribute('viewBox', `${-PAD} ${-TOP} ${width + 2 * PAD} ${TOP + n * p.line + 0.3}`)
}
function reset() {
  anim.clear()
  width = lineW()
  x = 0; ln = 0
  svg.value.replaceChildren()
  gRules = el('g', { class: 'rules' }, svg.value)
  gInk = el('g', { class: 'ink' }, svg.value)
  frame()
}
function place(w, animate) {
  if (w.br) { x = 0; ln++; frame(); return }
  if (!w.p.length) return
  const { x0, x1 } = boundsOf(w.p)
  if (x > 0 && x + x1 - x0 > width) { x = 0; ln++ }
  for (const pts of strokesOf(w.p, x - x0, ln * p.line)) {
    const e = el('path', { d: animate ? '' : pathOf(pts) }, gInk)
    if (animate) anim.push(e, pts)
  }
  x += x1 - x0 + SPACE
  frame()
}
function relayout() {
  if (!svg.value) return
  reset()
  for (const w of words) place(w, false)
}

/* ---------- 生成 ---------- */
const busy = ref(false), paused = ref(false), err = ref(''), info = ref(''), count = ref(0)
let gen = 0, timer = 0
async function make() {
  const text = p.text.replace(/[^\S\n]+/g, ' ').trim()
  if (S.phase !== 'ready' || !svg.value) return
  const my = ++gen
  words = []; count.value = 0
  reset()
  err.value = ''; info.value = ''
  if (!text) { busy.value = false; return }
  busy.value = true; setPaused(false)
  try {
    const ms = await write({ text, writer: p.writer, temperature: +p.loose, seed: +p.seed }, {
      onPoints: pts => { if (my !== gen) return; const w = { p: pts }; words.push(w); count.value++; place(w, p.animate) },
      onNewline: () => { if (my !== gen) return; const w = { br: true }; words.push(w); place(w, false) },
    })
    if (my !== gen || ms == null) return
    const n = words.filter(w => w.p?.length).length
    info.value = `${n} 个单词 · ${(ms / 1000).toFixed(2)} 秒 · ${S.fast ? 'WebAssembly SIMD' : '纯 JavaScript'} · 本地运行`
  } catch (e) { if (my === gen) err.value = e.message } finally { if (my === gen) busy.value = false }
}
const later = (ms = 300) => { clearTimeout(timer); timer = setTimeout(make, ms) }
watch(() => [p.text, p.writer, p.loose, p.seed], () => later())
watch(() => [p.width, p.line], () => { anim.finish(); relayout() })

function setPaused(v) { paused.value = v; pause(v); anim.paused = v }
function stop() { cancel(); anim.finish(); busy.value = false; setPaused(false) }
function randomHand() { const n = names.value; if (n.length) p.writer = n[Math.floor(Math.random() * n.length)] }

/* ---------- 导出 ---------- */
const css = () => `${p.rules ? '.rules line{stroke:#bccadb;stroke-width:.008}' : '.rules{display:none}'}path{fill:none;stroke:${ink.value};stroke-width:${p.weight};stroke-linecap:round;stroke-linejoin:round}`
function exportSize(scale) {
  const [, , w, h] = svg.value.getAttribute('viewBox').split(' ').map(Number)
  return [Math.round(w * scale), Math.round(h * scale)]
}
function saveSvg() {
  anim.finish()
  const [w, h] = exportSize(160)
  saveBlob(new Blob([svgText(svg.value, { width: w, height: h, css: css() })], { type: 'image/svg+xml' }), 'handwriting.svg')
}
async function savePng() {
  anim.finish()
  const [w, h] = exportSize(160), [W, H] = exportSize(480)
  saveBlob(await svgToPng(svgText(svg.value, { width: w, height: h, css: css() }), W, H, p.bg), 'handwriting.png')
}

let ro = null
onMounted(async () => {
  reset()
  ro = new ResizeObserver(() => { if (!p.width && Math.abs(autoWidth() - width) > 0.3) { anim.finish(); relayout() } })
  ro.observe(wrap.value)
  try {
    await prepare('hand')
    if (!names.value.includes(p.writer)) p.writer = names.value.includes('sam') ? 'sam' : names.value[0]
    await nextTick()
    make()
  } catch { /* 错误显示在 S.error */ }
})
onBeforeUnmount(() => { ro?.disconnect(); clearTimeout(timer); anim.clear(); if (busy.value) cancel() })
</script>

<template>
  <main class="hw">
    <section class="box paper">
      <div class="box-h">
        <span class="title"><span class="en">HANDWRITING</span>手写体生成</span>
        <span v-if="busy" class="run">书写中…</span>
        <span class="tools">
          <button v-if="busy" type="button" class="btn mini" @click="setPaused(!paused)">{{ paused ? '继续' : '暂停' }}</button>
          <button v-if="busy" type="button" class="btn mini" @click="stop">停止</button>
          <button type="button" class="btn mini" :disabled="S.phase !== 'ready'" @click="make">重写</button>
          <button type="button" class="btn mini" :disabled="!count" @click="saveSvg"><PxIcon name="download" :size="10" />SVG</button>
          <button type="button" class="btn mini" :disabled="!count" @click="savePng"><PxIcon name="download" :size="10" />PNG</button>
        </span>
      </div>
      <div ref="wrap" class="sheet" :class="{ norules: !p.rules }" :style="{ '--ink': ink, '--w': p.weight }">
        <svg ref="svg" class="page" role="img" aria-label="生成的手写字" />
        <div v-if="S.phase !== 'ready'" class="mask">
          <div class="mask-b">
            <template v-if="S.phase === 'error'">
              <b>模型加载失败</b><span>{{ S.error }}</span>
              <button type="button" class="btn mini" @click="prepare('hand').then(make)">重试</button>
            </template>
            <template v-else>
              <b>正在下载手写模型</b>
              <div class="bar"><i :style="{ width: pct + '%' }" /></div>
              <span>{{ fmtBytes(S.got) }} / {{ fmtBytes(S.total) }} · 只下载一次，之后离线可用</span>
            </template>
          </div>
        </div>
      </div>
      <div class="foot">
        <span v-if="err" class="err">{{ err }}</span>
        <span v-else>{{ info || (S.phase === 'ready' ? '输入文字后自动开始书写' : '') }}</span>
      </div>
    </section>

    <section class="box side">
      <div class="box-h" style="background: var(--blue)">
        <span class="title"><span class="en">SETTINGS</span>设置</span>
      </div>
      <div class="box-b set">
        <div class="lbl">要写的文字 <small>{{ p.text.length }} / 1000</small></div>
        <textarea v-model="p.text" class="field txt" maxlength="1000" spellcheck="false" placeholder="输入英文，换行会另起一段" />
        <p v-if="nonAscii" class="warn">模型只学过英文字母、数字和常见标点，「{{ nonAscii }}」这些字符会写得不像样</p>

        <div class="lbl">笔迹 <small>共 {{ names.length || 1192 }} 种</small></div>
        <div class="row">
          <PxSelect v-model="p.writer" :options="hands" :limit="2000" :disabled="!names.length" placeholder="输入编号或名字搜索，如 42、sam" />
          <button type="button" class="btn mini icon" :disabled="!names.length" title="上一个" @click="step(-1)">◀</button>
          <button type="button" class="btn mini icon" :disabled="!names.length" title="下一个" @click="step(1)">▶</button>
          <button type="button" class="btn mini" :disabled="!names.length" @click="randomHand">随机</button>
        </div>

        <div class="lbl">工整 ↔ 潦草 <small>{{ (+p.loose).toFixed(2) }}</small></div>
        <input v-model.number="p.loose" type="range" min="0" max="0.7" step="0.05">
        <div v-if="p.loose > 0" class="row">
          <span class="mut">随机种子</span>
          <input v-model.number="p.seed" class="field num" type="number" min="0">
          <button type="button" class="btn mini" @click="p.seed++">换一种写法</button>
        </div>
        <p v-else class="hint">0 = 每次写出最可能的笔迹；往右调会更随意，每次也会不一样</p>

        <div class="lbl">墨水颜色</div>
        <div class="inks">
          <button type="button" class="sw auto" :class="{ on: !p.ink }" :style="{ '--c': autoInk(p.writer) }" title="跟随笔迹" @click="p.ink = ''">自</button>
          <button v-for="c in INKS" :key="c" type="button" class="sw" :class="{ on: p.ink === c }" :style="{ '--c': c }" :title="c" @click="p.ink = c" />
          <input type="color" class="pick" :value="p.ink || '#1a237e'" title="自定义颜色" @input="p.ink = $event.target.value">
        </div>

        <div class="lbl">笔画粗细 <small>{{ Math.round(p.weight * 1000) / 10 }}</small></div>
        <input v-model.number="p.weight" type="range" min="0.005" max="0.035" step="0.0005">

        <div class="lbl">每行宽度</div>
        <PxChips v-model="p.width" :options="WIDTHS" />
        <div class="lbl">行距 <small>{{ p.line.toFixed(2) }}</small></div>
        <input v-model.number="p.line" type="range" min="0.4" max="1" step="0.05">

        <PxToggle v-model="p.rules">显示横线</PxToggle>
        <PxToggle v-model="p.animate">书写动画</PxToggle>

        <div class="lbl">PNG 背景</div>
        <PxChips v-model="p.bg" :options="BGS" />

        <p class="hint about">
          模型：<a href="https://github.com/greydanus/pengpt" target="_blank" rel="noopener">PenGPT</a>（Sam Greydanus，Apache-2.0），
          600 万参数，用 1255 人的手写稿训练。输出的是一笔一画的笔迹而不是图片，所以导出的 SVG 是可编辑的线条。
        </p>
      </div>
    </section>
  </main>
</template>

<style scoped>
.hw {
  min-height: calc(100dvh - var(--hdr));
  display: grid;
  grid-template-columns: minmax(0, 1fr) 360px;
  gap: 20px;
  padding: 18px 24px 24px 18px;
  align-items: start;
}
.tools { margin-left: auto; display: flex; gap: 6px }
.run { background: var(--ink); color: var(--yellow); padding: 1px 8px }
.btn.mini { height: 26px; padding: 0 8px; box-shadow: 2px 2px 0 var(--ink); gap: 6px; font-size: 12px; white-space: nowrap }
.btn.mini:disabled { opacity: .4; cursor: default }

.sheet { position: relative; background: #fff; padding: clamp(8px, 2vw, 22px); min-height: 280px }
.page { display: block; width: 100%; height: auto }
.page :deep(path) { fill: none; stroke: var(--ink); stroke-width: var(--w); stroke-linecap: round; stroke-linejoin: round }
.page :deep(.rules line) { stroke: #bccadb; stroke-width: .008 }
.norules .page :deep(.rules) { display: none }
.mask { position: absolute; inset: 0; background: rgba(255, 253, 245, .8); display: grid; place-items: center }
.mask-b { border: var(--bd); background: var(--white); box-shadow: var(--sh-s); padding: 14px 18px; display: flex; flex-direction: column; align-items: center; gap: 8px; min-width: 280px; text-align: center }
.mask-b b { font-weight: 400 }
.mask-b span { font-size: 12px; color: var(--muted) }
.bar { width: 100%; height: 14px; border: var(--bd2); background: var(--white); overflow: hidden }
.bar i { display: block; height: 100%; background: repeating-linear-gradient(90deg, var(--green) 0 8px, transparent 8px 10px); transition: width .2s }
.foot { border-top: var(--bd); padding: 6px 12px; min-height: 32px; font-size: 12px; color: var(--muted) }
.err { color: #b91c1c }

.side { position: sticky; top: calc(var(--hdr) + 12px) }
.set { display: flex; flex-direction: column; gap: 4px }
.set .lbl { margin-top: 10px }
.set .lbl:first-child { margin-top: 0 }
.txt { height: 110px; padding: 8px; resize: vertical; font: 13px/1.5 ui-monospace, Menlo, Consolas, monospace }
.warn { margin: 4px 0 0; background: var(--orange); border: var(--bd2); padding: 4px 8px; font-size: 12px }
.row { display: flex; align-items: center; gap: 8px }
.num { width: 76px; flex: none }
.btn.mini.icon { width: 26px; padding: 0; font-size: 10px }
.mut { color: var(--muted); white-space: nowrap }
.hint { margin: 2px 0 0 }
.inks { display: flex; flex-wrap: wrap; gap: 6px; align-items: center }
.sw { width: 26px; height: 26px; border: var(--bd2); background: var(--c); cursor: pointer; padding: 0; color: #fff; font-size: 11px }
.sw.on { outline: 3px solid var(--ink); outline-offset: 2px }
.pick { width: 30px; height: 28px; border: var(--bd2); padding: 0; background: none; cursor: pointer }
.about { margin-top: 14px; font-size: 11px; line-height: 1.6 }

@media (max-width: 900px) {
  .hw { grid-template-columns: minmax(0, 1fr); padding: 12px }
  .side { position: static }
  .box-h { height: auto; min-height: 36px; flex-wrap: wrap; padding: 4px 10px }
}
</style>
