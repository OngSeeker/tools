<script setup>
import { ref, reactive, computed, watch, onMounted, onBeforeUnmount } from 'vue'
import PxIcon from '@/components/PxIcon.vue'
import PxChips from '@/components/PxChips.vue'
import { fmtBytes, saveBlob, makeZip } from '@/shared/bytes.js'
import { state, prepare, draw, tune, pause, cancel, strokesOf, pathOf, svgToPng } from './lib/pen.js'

const LS = 'pixelkit.sketch.v1'
const IDEAS = `a cat|a rabbit|a castle|a bicycle|a sunflower|a tennis racket|a teapot with a face|a snail on wheels|an elephant with wings|a mushroom house|a pumpkin with cat ears|an owl wearing glasses|a whale on wheels|a lighthouse|a sailboat|a pickup truck|a cactus with legs|a snowman with antlers|a turtle with a castle on its back|a duck wearing a top hat|a rocket|a giraffe|a windmill|a robot|a dragon|a penguin wearing a top hat`.split('|')
// 画风来源：训练用的 10 个公开简笔画数据集
const SOURCE_TIPS = {
  quickdraw: 'Google Quick, Draw! 限时涂鸦', tuberlin: 'TU Berlin 手绘素描', sketchy: 'Sketchy：照着照片画的素描', creative: 'Creative Sketch 创意涂鸦',
  photosketch: 'PhotoSketch：照片轮廓线稿', icons: '图标风', things: 'THINGS 物体线稿', seva: 'SEVA 不同抽象程度的速写',
  controlsketch: 'ControlSketch', differsketching: 'DifferSketching',
}
const COUNTS = [1, 2, 4, 6, 9].map(n => ({ value: n, label: String(n) }))
const INKS = ['#111111', '#1a237e', '#0f4c5c', '#1b4332', '#5f0f40', '#c1121f']
const BGS = [{ value: '', label: '透明' }, { value: '#ffffff', label: '白色' }]
const DEF = { text: 'a penguin wearing a top hat', n: 4, source: '', temperature: 0.6, guidance: 2, ink: 0, strokes: 0, color: '#111111', weight: 0.011, bg: '#ffffff', seed: 0 }
let saved = {}
try { saved = JSON.parse(localStorage.getItem(LS) || '{}') } catch { /* ignore */ }
const p = reactive({ ...DEF, ...saved })
watch(p, () => localStorage.setItem(LS, JSON.stringify(p)), { deep: true })

const S = state.sketch
const pct = computed(() => (S.total ? Math.min(100, Math.round(S.got / S.total * 100)) : 0))
const sources = computed(() => [{ value: '', label: '不限' }, ...S.names.map(n => ({ value: n, label: n, title: SOURCE_TIPS[n] || n }))])
const nonAscii = computed(() => /[^\x20-\x7E]/.test(p.text))

/* ---------- 画 ---------- */
// sheet: { d: SVG 路径, st: wait | drawing | done }
const sheets = ref([])
const busy = ref(false), paused = ref(false), err = ref(''), info = ref(''), asked = ref('')
let gen = 0
const tuned = () => ({ guidance: S.guided ? +p.guidance : null, ink: S.hint && p.ink ? +p.ink : null, strokes: S.hint && p.strokes ? +p.strokes : null })

async function make(next = false) {
  const text = p.text.trim().toLowerCase()
  if (S.phase !== 'ready' || !text || nonAscii.value) return
  if (next) p.seed++
  const my = ++gen
  asked.value = text
  sheets.value = Array.from({ length: p.n }, () => ({ d: '', st: 'wait' }))
  sheets.value[0].st = 'drawing'
  err.value = ''; info.value = ''
  busy.value = true; setPaused(false)
  try {
    const ms = await draw({ text, n: p.n, source: p.source, temperature: +p.temperature, seed: p.seed, tune: tuned() }, {
      onPoints: (pts, k) => {
        if (my !== gen) return
        const s = sheets.value
        for (let i = 0; i < k; i++) s[i].st = 'done'
        s[k].st = 'drawing'
        s[k].d = strokesOf(pts).map(pathOf).join(' ')
      },
    })
    if (my !== gen || ms == null) return
    sheets.value.forEach(s => { s.st = 'done' })
    info.value = `${p.n} 张 · ${(ms / 1000).toFixed(1)} 秒 · ${S.fast ? 'WebAssembly SIMD' : '纯 JavaScript'} · 本地运行`
  } catch (e) { if (my === gen) err.value = e.message } finally { if (my === gen) busy.value = false }
}
// 画的过程中拖动这几个滑块，后面的笔画按新参数继续
watch(() => [p.guidance, p.ink, p.strokes], () => { if (busy.value) tune(tuned()) })

function setPaused(v) { paused.value = v; pause(v) }
function stop() {
  cancel(); busy.value = false; setPaused(false)
  sheets.value = sheets.value.filter(s => s.d).map(s => ({ ...s, st: 'done' }))
}
function idea() { p.text = IDEAS[Math.floor(Math.random() * IDEAS.length)]; make() }

/* ---------- 导出 ---------- */
const svgOf = (s, size = 512) => `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="-0.62 -0.62 1.24 1.24" width="${size}" height="${size}">${p.bg ? `<rect x="-0.62" y="-0.62" width="1.24" height="1.24" fill="${p.bg}"/>` : ''}<path d="${s.d}" fill="none" stroke="${p.color}" stroke-width="${p.weight}" stroke-linecap="round" stroke-linejoin="round"/></svg>`
const base = () => asked.value.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'sketch'
const saveSvg = (s, i) => saveBlob(new Blob([svgOf(s)], { type: 'image/svg+xml' }), `${base()}-${i + 1}.svg`)
const pngOf = s => svgToPng(svgOf(s), 1024, 1024, p.bg)
async function savePng(s, i) { saveBlob(await pngOf(s), `${base()}-${i + 1}.png`) }
async function saveAll() {
  const files = []
  for (const [i, s] of sheets.value.entries()) {
    if (!s.d) continue
    files.push({ name: `${base()}-${i + 1}.png`, bytes: new Uint8Array(await (await pngOf(s)).arrayBuffer()) })
    files.push({ name: `${base()}-${i + 1}.svg`, bytes: new TextEncoder().encode(svgOf(s)) })
  }
  saveBlob(makeZip(files), `${base()}.zip`)
}
const drawn = computed(() => sheets.value.filter(s => s.d && s.st === 'done').length)

onMounted(async () => {
  try { await prepare('sketch'); make() } catch { /* 错误显示在 S.error */ }
})
onBeforeUnmount(() => { if (busy.value) cancel() })
</script>

<template>
  <main class="sk">
    <section class="box stage">
      <div class="box-h" style="background: var(--green)">
        <span class="title"><span class="en">SKETCH</span>简笔画</span>
        <span v-if="busy" class="run">绘制中…</span>
        <span class="tools">
          <button v-if="busy" type="button" class="btn mini" @click="setPaused(!paused)">{{ paused ? '继续' : '暂停' }}</button>
          <button v-if="busy" type="button" class="btn mini" @click="stop">停止</button>
          <button type="button" class="btn mini" :disabled="!drawn" @click="saveAll"><PxIcon name="download" :size="10" />全部打包</button>
        </span>
      </div>
      <div class="board" :style="{ '--ink': p.color, '--w': p.weight, '--cols': p.n === 1 ? 1 : p.n <= 4 ? 2 : 3 }">
        <div v-for="(s, i) in sheets" :key="i" class="sheet" :class="s.st">
          <svg viewBox="-0.62 -0.62 1.24 1.24" role="img" :aria-label="asked"><path :d="s.d" /></svg>
          <span class="no en">{{ i + 1 }}</span>
          <span v-if="s.st === 'drawing'" class="st">画中…</span>
          <span v-else-if="s.st === 'wait'" class="st mut">排队中</span>
          <span v-if="s.st === 'done' && s.d" class="dl">
            <button type="button" class="btn mini" @click="saveSvg(s, i)">SVG</button>
            <button type="button" class="btn mini" @click="savePng(s, i)">PNG</button>
          </span>
        </div>
        <div v-if="!sheets.length" class="empty">
          <PxIcon name="brush" :size="48" />
          <p>在右边输入英文描述，点「开始画」</p>
        </div>
        <div v-if="S.phase !== 'ready'" class="mask">
          <div class="mask-b">
            <template v-if="S.phase === 'error'">
              <b>模型加载失败</b><span>{{ S.error }}</span>
              <button type="button" class="btn mini" @click="prepare('sketch').then(() => make())">重试</button>
            </template>
            <template v-else>
              <b>正在下载绘画模型</b>
              <div class="bar"><i :style="{ width: pct + '%' }" /></div>
              <span>{{ fmtBytes(S.got) }} / {{ fmtBytes(S.total) }} · 只下载一次，之后离线可用</span>
            </template>
          </div>
        </div>
      </div>
      <div class="foot">
        <span v-if="err" class="err">{{ err }}</span>
        <span v-else>{{ info || (busy ? '一张大约要几秒到十几秒，画好一张显示一张' : '') }}</span>
      </div>
    </section>

    <section class="box side">
      <div class="box-h" style="background: var(--yellow)">
        <span class="title"><span class="en">SETTINGS</span>设置</span>
      </div>
      <div class="box-b set">
        <div class="lbl">画什么（英文）</div>
        <input v-model="p.text" class="field" maxlength="200" spellcheck="false" placeholder="a cat wearing a hat" @keydown.enter="make()">
        <p v-if="nonAscii" class="warn">文字编码器只认英文，请用英文描述，比如 a cat、a house with a red roof</p>
        <div class="row">
          <button type="button" class="btn-big go" :disabled="S.phase !== 'ready' || nonAscii || !p.text.trim()" @click="make(sheets.length > 0)">
            {{ sheets.length ? '再画一批' : '开始画' }}
          </button>
          <button type="button" class="btn" :disabled="S.phase !== 'ready'" title="随机一个点子" @click="idea">灵感</button>
        </div>

        <div class="lbl">张数</div>
        <PxChips v-model="p.n" :options="COUNTS" />

        <div class="lbl">画风来源</div>
        <PxChips v-model="p.source" :options="sources" class="srcs" />
        <p class="hint">{{ p.source ? SOURCE_TIPS[p.source] || p.source : '不限：模型自己挑一种风格' }}</p>

        <template v-if="S.guided">
          <div class="lbl">贴合描述 <small>{{ p.guidance }}</small></div>
          <input v-model.number="p.guidance" type="range" min="1" max="4" step="0.5">
          <p class="hint">越往右越像描述里的东西，越往左越随意。画的过程中拖动，后面的笔画会跟着变</p>
        </template>
        <template v-if="S.hint || S.phase !== 'ready'">
          <div class="lbl">墨量 <small>{{ p.ink ? p.ink : '自动' }}</small></div>
          <input v-model.number="p.ink" type="range" min="0" max="14" step="1">
          <div class="lbl">笔画数 <small>{{ p.strokes ? p.strokes : '自动' }}</small></div>
          <input v-model.number="p.strokes" type="range" min="0" max="40" step="1">
          <p class="hint">拉到最左 = 让模型自己决定。墨量是线条总长，按画面边长计</p>
        </template>

        <div class="lbl">随机度 <small>{{ (+p.temperature).toFixed(2) }}</small></div>
        <input v-model.number="p.temperature" type="range" min="0" max="1.2" step="0.05">
        <p class="hint">0 = 总画最可能的样子（几张会一样）；越高越天马行空</p>

        <div class="lbl">线条颜色 / 粗细 <small>{{ Math.round(p.weight * 1000) / 10 }}</small></div>
        <div class="inks">
          <button v-for="c in INKS" :key="c" type="button" class="sw" :class="{ on: p.color === c }" :style="{ '--c': c }" :title="c" @click="p.color = c" />
          <input type="color" class="pick" :value="p.color" title="自定义颜色" @input="p.color = $event.target.value">
        </div>
        <input v-model.number="p.weight" type="range" min="0.004" max="0.03" step="0.0005">

        <div class="lbl">导出背景</div>
        <PxChips v-model="p.bg" :options="BGS" />

        <p class="hint about">
          模型：<a href="https://github.com/greydanus/pengpt" target="_blank" rel="noopener">PenGPT</a> 绘画模型（Apache-2.0），
          用 10 个公开数据集里的 47 万张简笔画训练；描述由 TinyCLIP 文字编码器（MIT）读懂。
          第一次使用要下载约 76 MB。
        </p>
      </div>
    </section>
  </main>
</template>

<style scoped>
.sk {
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
.btn.mini:disabled, .btn:disabled { opacity: .4; cursor: default }

.board { position: relative; display: grid; grid-template-columns: repeat(var(--cols), minmax(0, 1fr)); gap: 14px; padding: 14px; background: #fffdf5; min-height: 360px; align-content: start }
.sheet { position: relative; aspect-ratio: 1; background: #fff; border: var(--bd2); max-height: calc(100dvh - var(--hdr) - 160px); justify-self: center; width: 100% }
.sheet.drawing { box-shadow: 0 0 0 3px var(--yellow) }
.sheet svg { display: block; width: 100%; height: 100% }
.sheet path { fill: none; stroke: var(--ink); stroke-width: var(--w); stroke-linecap: round; stroke-linejoin: round }
.no { position: absolute; left: 6px; top: 6px; font-size: 8px; color: var(--muted) }
.st { position: absolute; right: 6px; top: 4px; font-size: 11px; background: var(--yellow); padding: 0 6px; border: var(--bd2) }
.st.mut { background: var(--white); color: var(--muted) }
.dl { position: absolute; right: 6px; bottom: 6px; display: none; gap: 6px }
.sheet:hover .dl, .sheet:focus-within .dl { display: flex }
.empty { grid-column: 1 / -1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; color: var(--muted); min-height: 320px }
.mask { position: absolute; inset: 0; background: rgba(255, 253, 245, .85); display: grid; place-items: center; z-index: 1 }
.mask-b { border: var(--bd); background: var(--white); box-shadow: var(--sh-s); padding: 14px 18px; display: flex; flex-direction: column; align-items: center; gap: 8px; min-width: 280px; text-align: center }
.mask-b b { font-weight: 400 }
.mask-b span { font-size: 12px; color: var(--muted) }
.bar { width: 100%; height: 14px; border: var(--bd2); background: var(--white); overflow: hidden }
.bar i { display: block; height: 100%; background: repeating-linear-gradient(90deg, var(--green) 0 8px, transparent 8px 10px); transition: width .2s }
.foot { border-top: var(--bd); padding: 6px 12px; min-height: 32px; font-size: 12px; color: var(--muted) }
.err { color: #b91c1c }

.side { position: sticky; top: calc(var(--hdr) + 12px); max-height: calc(100dvh - var(--hdr) - 24px); overflow: auto; scrollbar-width: thin }
.set { display: flex; flex-direction: column; gap: 4px }
.set .lbl { margin-top: 10px }
.set .lbl:first-child { margin-top: 0 }
.warn { margin: 4px 0 0; background: var(--orange); border: var(--bd2); padding: 4px 8px; font-size: 12px }
.row { display: flex; gap: 10px; margin-top: 10px; align-items: stretch }
.go { flex: 1; height: 44px; font-family: var(--px); font-size: 14px }
.row .btn { height: 44px; background: var(--yellow) }
.srcs :deep(.chip) { font-family: var(--px-en); font-size: 8px }
.hint { margin: 2px 0 0 }
.inks { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin-bottom: 4px }
.sw { width: 26px; height: 26px; border: var(--bd2); background: var(--c); cursor: pointer; padding: 0 }
.sw.on { outline: 3px solid var(--ink); outline-offset: 2px }
.pick { width: 30px; height: 28px; border: var(--bd2); padding: 0; background: none; cursor: pointer }
.about { margin-top: 14px; font-size: 11px; line-height: 1.6 }

@media (max-width: 900px) {
  .sk { grid-template-columns: minmax(0, 1fr); padding: 12px }
  .side { position: static; max-height: none }
  .board { --cols: 2 !important }
  .box-h { height: auto; min-height: 36px; flex-wrap: wrap; padding: 4px 10px }
}
</style>
