<script setup>
import { ref, shallowRef, computed, watch, onMounted, nextTick } from 'vue'
import PxIcon from '@/components/PxIcon.vue'
import PxChips from '@/components/PxChips.vue'
import { CHECKS, runChecks, fixText, stats, charInfo, graphemeAt, visualize } from './lib/checks.js'

const LS_KEY = 'pixelkit.charcheck.v1'
const SAMPLE = [
  '用户名：admin\u200b（这里藏了一个零宽空格）',
  '使用Vue3开发前端项目,性能提升了30%!另外 React 也可以',
  '订单号：ＡＢ１２３４５，金额 99\u00a0元',
  '登录地址 https://www.раypal.com/login',
  '文件名 photo_\u202egpj.exe',
  'café 和 café 看起来一样',
  'Hello，world。This is English。',
  '提示词\u{E0049}\u{E0067}\u{E006E}\u{E006F}\u{E0072}\u{E0065}结尾   ',
  '',
  '',
  '',
  '乱码示例：锟斤拷 � 好耶 🎉👨\u200d👩\u200d👧',
].join('\n')

const input = ref('')
const src = shallowRef('') // 已完成检测的文本（大文本时会比 input 慢一拍）
const res = shallowRef({})
const ta = ref(null), bd = ref(null)
const on = ref(new Set(CHECKS.map(c => c.id))) // 在原文里标出的检测项
const open = ref(null) // 展开的检测项
const sel = ref({ s: 0, e: 0 })
const countWs = ref('with')
const note = ref('')

/* ---------- 检测 ---------- */
let timer = 0
function analyze() {
  const t = input.value
  res.value = runChecks(t)
  src.value = t
}
watch(input, t => {
  clearTimeout(timer)
  if (t.length < 2e4) analyze()
  else timer = setTimeout(analyze, t.length < 2e5 ? 150 : 400)
  if (t.length < 1e6) try { localStorage.setItem(LS_KEY, t) } catch { /* 超出配额 */ }
})
const stale = computed(() => src.value !== input.value)

/* ---------- 原文标记（textarea 背后同排版的一层） ---------- */
const esc = s => s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c])
const ZW = /^[\p{Cf}\p{Cc}ᅟᅠㅤﾠ͏\u180e︀-️\u{E0000}-\u{E01EF}]+$/u
const backdrop = computed(() => {
  const t = src.value
  const marks = []
  CHECKS.forEach((c, ci) => {
    if (!on.value.has(c.id)) return
    for (const m of res.value[c.id]?.marks || []) if (m.e > m.s) marks.push({ s: m.s, e: m.e, ci, soft: !!m.soft, color: c.color })
  })
  if (!marks.length) return esc(t) + ' '
  // 切成互不重叠的小段，每段取优先级最高的标记（实心优先于下划线，再按检测项顺序）
  const pts = new Set([0, t.length])
  for (const m of marks) { pts.add(m.s); pts.add(m.e) }
  const xs = [...pts].sort((a, b) => a - b)
  marks.sort((a, b) => a.s - b.s)
  let html = '', k = 0
  const act = []
  for (let i = 0; i < xs.length - 1; i++) {
    const a = xs[i], b = xs[i + 1]
    while (k < marks.length && marks[k].s <= a) act.push(marks[k++])
    for (let j = act.length - 1; j >= 0; j--) if (act[j].e <= a) act.splice(j, 1)
    const piece = t.slice(a, b)
    if (!act.length) { html += esc(piece); continue }
    let top = act[0]
    for (const m of act) if ((m.soft ? 1 : 0) < (top.soft ? 1 : 0) || ((m.soft === top.soft) && m.ci < top.ci)) top = m
    const cls = 'm' + (top.soft ? ' soft' : '') + (ZW.test(piece) && !piece.includes('\n') ? ' zw' : '')
    html += `<span class="${cls}" style="--c:${top.color}" data-s="${a}">${esc(piece)}</span>`
  }
  return html + ' '
})
function syncScroll() { if (bd.value) { bd.value.scrollTop = ta.value.scrollTop; bd.value.scrollLeft = ta.value.scrollLeft } }
watch(backdrop, () => nextTick(syncScroll))

/* ---------- 光标 / 选区 ---------- */
function onSel() {
  const el = ta.value
  if (el) sel.value = { s: el.selectionStart, e: el.selectionEnd }
}
const hasSel = computed(() => sel.value.e > sel.value.s)
const scopeText = computed(() => (hasSel.value ? input.value.slice(sel.value.s, sel.value.e) : src.value))
const st = computed(() => stats(scopeText.value))
const caret = computed(() => {
  const t = input.value, i = sel.value.s
  const before = t.slice(0, i)
  const line = before.split('\n').length, col = i - before.lastIndexOf('\n')
  const g = graphemeAt(t, i)
  return { line, col, info: g && g !== '\n' ? charInfo(g) : null, g }
})

/* ---------- 统计展示 ---------- */
const big = computed(() => countWs.value === 'with'
  ? [['字符数 · 中文算 2', st.value.c2], ['字符数 · 中文算 1', st.value.c1]]
  : [['字符数 · 中文算 2', st.value.c2n], ['字符数 · 中文算 1', st.value.c1n]])
const rows = computed(() => {
  const s = st.value
  return [
    ['字数', s.words, '汉字、假名按字计，英文单词和数字按词计（同 Word）'],
    ['汉字', s.han], ['英文字母', s.latin], ['英文单词', s.enWords], ['数字', s.digits],
    s.kana ? ['日文假名', s.kana] : null, s.hangul ? ['韩文字母', s.hangul] : null,
    ['中文标点', s.cnPunct], ['英文标点', s.enPunct], ['Emoji', s.emoji],
    ['空格 / 制表符', s.spaces], ['换行', s.newlines], ['行数', s.lines], ['非空行（段落）', s.paras],
    ['UTF-8 字节', s.utf8, '存进数据库、算接口长度时用的字节数'], ['GBK 估算字节', s.c2, '每个中文 2 字节、英文 1 字节'],
    ['UTF-16 长度', s.utf16, 'JS 里 str.length、Java String.length() 的结果'], ['Unicode 码点', s.cp, 'Python len()、MySQL CHAR_LENGTH 的结果'],
  ].filter(Boolean)
})
const wsOpts = [{ value: 'with', label: '含空白换行' }, { value: 'without', label: '不含空白' }]

/* ---------- 检测项列表 ---------- */
const list = computed(() => CHECKS.map(c => ({ ...c, r: res.value[c.id] || { marks: [], count: 0, level: 'ok', summary: '' } })))
const problems = computed(() => list.value.filter(c => c.r.level === 'warn').reduce((n, c) => n + c.r.count, 0))
const safeCount = computed(() => list.value.filter(c => c.safe).reduce((n, c) => n + c.r.count, 0))

const lineStarts = computed(() => {
  const t = src.value, out = [0]
  for (let i = t.indexOf('\n'); i >= 0; i = t.indexOf('\n', i + 1)) out.push(i + 1)
  return out
})
function pos(i) {
  const ls = lineStarts.value
  let lo = 0, hi = ls.length - 1
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (ls[mid] <= i) lo = mid; else hi = mid - 1 }
  return `${lo + 1}:${i - ls[lo] + 1}`
}
function occurrences(c) {
  const t = src.value
  const ms = c.r.marks.filter(m => !m.soft || c.id !== 'mixed')
  return ms.slice(0, 200).map(m => ({
    m, at: pos(m.s), tip: m.tip,
    pre: visualize(t.slice(Math.max(0, m.s - 10), m.s).split('\n').pop()),
    hit: visualize(t.slice(m.s, m.e), true),
    post: visualize(t.slice(m.e, m.e + 10).split('\n')[0]),
  }))
}
const openList = computed(() => {
  const c = list.value.find(x => x.id === open.value)
  if (!c) return null
  const all = c.r.marks.filter(m => !m.soft || c.id !== 'mixed').length
  return { items: occurrences(c), more: all - 200 }
})

function toggleMark(id) {
  const s = new Set(on.value)
  s.has(id) ? s.delete(id) : s.add(id)
  on.value = s
}
function allMarks(v) { on.value = new Set(v ? CHECKS.map(c => c.id) : []) }

// 选中这处并滚到可见位置，背景上闪一下
function locate(c, m) {
  if (!on.value.has(c.id)) toggleMark(c.id)
  const el = ta.value
  el.focus()
  el.setSelectionRange(m.s, m.e)
  onSel()
  nextTick(() => {
    const sp = bd.value?.querySelector(`[data-s="${m.s}"]`)
    if (!sp) return
    el.scrollTop = Math.max(0, sp.offsetTop - el.clientHeight / 3)
    syncScroll()
    sp.classList.remove('flash'); void sp.offsetWidth; sp.classList.add('flash')
  })
}

/* ---------- 修改原文（走 execCommand，保留 Ctrl+Z 撤销） ---------- */
function setText(v) {
  const el = ta.value
  if (v === input.value) return
  el.focus()
  el.select()
  let ok = false
  try { ok = v ? document.execCommand('insertText', false, v) : document.execCommand('delete') } catch { ok = false }
  if (!ok || el.value !== v) input.value = v
  el.setSelectionRange(0, 0)
  el.scrollTop = 0
  onSel()
}
function fix(c, f) {
  analyze()
  const r = res.value[c.id]
  const before = input.value
  setText(fixText(before, c, r.marks, f.key))
  flash(input.value === before ? '没有可修复的内容' : `已${f.label}，Ctrl+Z 可撤销`)
}
function fixAll() {
  analyze()
  let t = input.value
  for (const c of CHECKS) if (c.safe) t = fixText(t, c, runChecks(t)[c.id].marks)
  setText(t)
  flash(`已清理 ${safeCount.value} 处，Ctrl+Z 可撤销`)
}

let nt = 0
function flash(t) { note.value = t; clearTimeout(nt); nt = setTimeout(() => { note.value = '' }, 2400) }
async function paste() {
  try { const t = await navigator.clipboard.readText(); ta.value.focus(); ta.value.select(); document.execCommand('insertText', false, t) || (input.value = t) }
  catch { flash('浏览器不允许读取剪贴板，请直接 Ctrl+V') }
}
async function copy() {
  try { await navigator.clipboard.writeText(input.value); flash('已复制') } catch { flash('复制失败') }
}

onMounted(() => {
  input.value = localStorage.getItem(LS_KEY) ?? SAMPLE
  analyze()
})
</script>

<template>
  <main class="cc">
    <!-- 上：输入 -->
    <section class="box inp">
      <div class="box-h">
        <span class="title"><span class="en">INPUT</span>输入文本</span>
        <span v-if="note" class="note">{{ note }}</span>
        <span class="tools">
          <button type="button" class="btn mini" @click="paste">粘贴</button>
          <button type="button" class="btn mini" :disabled="!input" @click="copy"><PxIcon name="copy" :size="10" />复制</button>
          <button type="button" class="btn mini" @click="setText(SAMPLE)">示例</button>
          <button type="button" class="btn mini icon" title="清空" @click="setText('')"><PxIcon name="trash" :size="12" /></button>
        </span>
      </div>
      <div class="ed" :class="{ stale }">
        <!-- eslint-disable-next-line vue/no-v-html -->
        <div ref="bd" class="layer bd" aria-hidden="true" v-html="backdrop" />
        <textarea
          ref="ta" v-model="input" class="layer ta" spellcheck="false" placeholder="把要检测的文字粘贴到这里"
          @scroll="syncScroll" @select="onSel" @keyup="onSel" @click="onSel" @input="onSel"
        />
      </div>
      <div class="foot">
        <span class="en">{{ caret.line }}:{{ caret.col }}</span>
        <template v-if="hasSel"><span>已选 {{ st.c1 }} 字</span></template>
        <template v-if="caret.info">
          <span>光标后</span>
          <b class="glyph">{{ caret.info.show }}</b>
          <span class="en">{{ caret.info.cps }}</span>
          <span>{{ caret.info.kind }}</span>
          <span class="mut">UTF-8 <span class="en">{{ caret.info.bytes }}</span></span>
          <span class="mut">宽 {{ caret.info.wide }}</span>
        </template>
        <span class="sp" />
        <span class="mut">修复后可 Ctrl+Z 撤销</span>
      </div>
    </section>

    <!-- 下左：检测项目 -->
    <section class="box chk">
      <div class="box-h" style="background: var(--blue)">
        <span class="title"><span class="en">CHECKS</span>检测项目</span>
        <span class="badge" :class="problems ? 'warn' : 'ok'">{{ problems ? `发现 ${problems} 处问题` : '没发现问题' }}</span>
        <span class="tools">
          <button type="button" class="btn mini" @click="allMarks(on.size < CHECKS.length)">{{ on.size < CHECKS.length ? '全部标记' : '全部不标' }}</button>
          <button type="button" class="btn mini" :disabled="!safeCount" title="删除零宽、隐藏、方向控制、控制字符，特殊空格换普通空格，全角字母转半角，形近字母还原" @click="fixAll">一键清理（{{ safeCount }}）</button>
        </span>
      </div>
      <ul class="rows">
        <li v-for="c in list" :key="c.id" :class="['row', c.r.level, { open: open === c.id }]">
          <div class="rh">
            <button type="button" class="eye" :class="{ on: on.has(c.id) }" :style="{ '--c': c.color }" :title="on.has(c.id) ? '在原文中标记（点击取消）' : '点击在原文中标记'" @click="toggleMark(c.id)" />
            <button type="button" class="nm" @click="open = open === c.id ? null : c.id">
              <b>{{ c.name }}</b>
              <span class="st">{{ c.r.level === 'ok' ? '无' : c.id === 'mixed' && !c.r.count ? '有' : c.r.count + (c.r.capped ? '+' : '') + ' 处' }}</span>
              <span class="d">{{ c.r.summary || c.desc }}</span>
            </button>
            <template v-for="f in c.fixes" :key="f.label">
              <button v-if="c.r.marks.some(m => m.to !== undefined && (f.key ? m.key === f.key : true))" type="button" class="btn mini" @click="fix(c, f)">{{ f.label }}</button>
            </template>
            <button type="button" class="arr" :aria-expanded="open === c.id" @click="open = open === c.id ? null : c.id">{{ open === c.id ? '▾' : '▸' }}</button>
          </div>
          <div v-if="open === c.id" class="rb">
            <p class="d">{{ c.desc }}</p>
            <p v-if="c.r.summary && c.id !== 'mixed'" class="sum">{{ c.r.summary }}</p>
            <ul v-if="openList.items.length" class="occ">
              <li v-for="(o, i) in openList.items" :key="i">
                <button type="button" @click="locate(c, o.m)">
                  <span class="en at">{{ o.at }}</span>
                  <span class="ctx">{{ o.pre }}<b :style="{ '--c': c.color }">{{ o.hit }}</b>{{ o.post }}</span>
                  <span class="tip">{{ o.tip }}</span>
                </button>
              </li>
              <li v-if="openList.more > 0" class="more">还有 {{ openList.more }} 处没列出</li>
            </ul>
            <p v-else class="mut">没有发现</p>
          </div>
        </li>
      </ul>
    </section>

    <!-- 下右：统计 -->
    <section class="box sta">
      <div class="box-h" style="background: var(--green)">
        <span class="title"><span class="en">STATS</span>{{ hasSel ? '选中部分统计' : '字数统计' }}</span>
      </div>
      <div class="box-b">
        <PxChips v-model="countWs" :options="wsOpts" />
        <div class="bigs">
          <div v-for="[k, v] in big" :key="k" class="bigc"><span>{{ k }}</span><b class="en">{{ v.toLocaleString() }}</b></div>
        </div>
        <dl class="kv">
          <template v-for="[k, v, t] in rows" :key="k">
            <dt :title="t">{{ k }}<i v-if="t">?</i></dt><dd class="en">{{ v.toLocaleString() }}</dd>
          </template>
        </dl>
      </div>
    </section>
  </main>
</template>

<style scoped>
.cc {
  display: grid;
  grid-template-columns: minmax(0, 3fr) minmax(260px, 1fr);
  grid-template-areas: "inp inp" "chk sta";
  gap: 20px;
  padding: 18px 24px 28px 18px;
  align-items: start;
}
.inp { grid-area: inp }
.chk { grid-area: chk }
.sta { grid-area: sta; position: sticky; top: calc(var(--hdr) + 12px) }

.tools { margin-left: auto; display: flex; gap: 6px }
.note + .tools { margin-left: 8px }
.note { margin-left: auto; background: var(--ink); color: var(--yellow); padding: 2px 8px; white-space: nowrap }
.btn.mini { height: 26px; padding: 0 8px; box-shadow: 2px 2px 0 var(--ink); gap: 6px; font-size: 12px; white-space: nowrap }
.btn.mini.icon { width: 26px; padding: 0 }
.btn.mini:disabled { opacity: .4; cursor: default }

/* 输入区：textarea 与背后的标记层必须完全同排版 */
.ed { position: relative; height: 34vh; min-height: 150px; resize: vertical; overflow: hidden; background: #fffdf5 }
.layer {
  position: absolute; inset: 0; margin: 0; border: 0; padding: 12px 14px;
  font: 14px/1.75 ui-monospace, "SF Mono", Menlo, Consolas, "Microsoft YaHei", "PingFang SC", monospace;
  letter-spacing: 0; tab-size: 4;
  white-space: pre-wrap; overflow-wrap: break-word; word-break: normal;
  overflow-y: auto; scrollbar-gutter: stable;
}
.ta { background: transparent; color: var(--ink); outline: none; resize: none; width: 100%; height: 100% }
.bd { color: transparent; overflow: hidden; pointer-events: none; user-select: none }
.stale .bd { opacity: 0 }
.bd :deep(.m) { background: color-mix(in srgb, var(--c) 32%, transparent); box-shadow: inset 0 -2px 0 var(--c) }
.bd :deep(.m.soft) { background: none; box-shadow: inset 0 -2px 0 color-mix(in srgb, var(--c) 70%, transparent) }
.bd :deep(.m.zw) { position: relative; background: none; box-shadow: none }
.bd :deep(.m.zw)::after { content: ""; position: absolute; left: -2px; top: -2px; bottom: -2px; width: 4px; background: var(--c) }
.bd :deep(.m.zw)::before { content: ""; position: absolute; left: -5px; top: -4px; border: 5px solid transparent; border-top-color: var(--c) }
.bd :deep(.flash) { animation: fl .9s steps(3) 2 }
@keyframes fl { 50% { background: var(--c); box-shadow: 0 0 0 3px var(--c) } }

.foot { display: flex; align-items: center; gap: 10px; padding: 6px 12px; border-top: var(--bd); flex-wrap: wrap; font-size: 12px; min-height: 34px }
.foot .en { font-size: 9px }
.glyph { font: 14px ui-monospace, Menlo, Consolas, monospace; background: var(--yellow); border: var(--bd2); padding: 0 6px; min-width: 24px; text-align: center }
.mut { color: var(--muted) }
.sp { flex: 1 }

/* 检测项 */
.badge { padding: 1px 8px; border: var(--bd2); background: var(--white) }
.badge.warn { background: var(--orange) }
.badge.ok { background: var(--green) }
.rows { list-style: none; margin: 0; padding: 0 }
.row { border-bottom: var(--bd2) }
.row:last-child { border-bottom: 0 }
.rh { display: flex; align-items: center; gap: 8px; padding: 8px 10px }
.eye { width: 18px; height: 18px; border: var(--bd2); background: var(--white); flex: none; cursor: pointer; padding: 0 }
.eye.on { background: var(--c); box-shadow: inset 0 0 0 2px var(--white) }
.nm { flex: 1; display: grid; grid-template-columns: auto auto 1fr; align-items: baseline; gap: 4px 10px; background: none; border: 0; padding: 0; text-align: left; cursor: pointer }
.nm b { font-weight: 400; font-size: 13px; white-space: nowrap }
.nm .st { padding: 0 6px; border: var(--bd2); font-size: 11px; white-space: nowrap; background: var(--white) }
.row.warn .st { background: var(--orange) }
.row.info .st { background: var(--yellow) }
.row.ok .st { background: #e9e6da; color: var(--muted); border-color: #b8b3a3 }
.nm .d { color: var(--muted); font-size: 11px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap }
.row.warn .nm .d, .row.info .nm .d { color: var(--ink) }
.arr { width: 22px; height: 22px; border: 0; background: none; cursor: pointer; font-size: 12px; padding: 0 }
.row.open { background: #fffbe8 }
.rb { padding: 0 12px 12px 36px }
.rb p { margin: 0 0 8px }
.rb .d { color: var(--muted) }
.sum { background: var(--yellow); border: var(--bd2); padding: 4px 8px; word-break: break-all }
.occ { list-style: none; margin: 0; padding: 0; border: var(--bd2); max-height: 280px; overflow: auto; background: var(--white); scrollbar-width: thin }
.occ li + li { border-top: 1px dashed #c9c4b3 }
.occ button { width: 100%; display: grid; grid-template-columns: 52px minmax(0, 1fr) minmax(0, 1.2fr); gap: 10px; align-items: center; border: 0; background: none; padding: 5px 8px; text-align: left; cursor: pointer }
.occ button:hover { background: var(--paper) }
.at { font-size: 8px; color: var(--muted) }
.ctx { font: 12.5px ui-monospace, Menlo, Consolas, "Microsoft YaHei", monospace; white-space: pre; overflow: hidden; text-overflow: ellipsis }
.ctx b { font-weight: 700; background: color-mix(in srgb, var(--c) 30%, transparent); outline: 1px solid var(--c); padding: 0 1px }
.tip { font-size: 11px; color: var(--muted) }
.more { padding: 6px 8px; color: var(--muted) }

/* 统计 */
.bigs { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin: 12px 0 }
.bigc { border: var(--bd2); box-shadow: var(--sh-s); padding: 8px 10px; display: flex; flex-direction: column; gap: 6px; background: var(--paper) }
.bigc:first-child { background: var(--yellow) }
.bigc span { font-size: 11px }
.bigc b { font-weight: 400; font-size: 16px }
.kv { display: grid; grid-template-columns: 1fr auto; margin: 0; border: var(--bd2) }
.kv dt, .kv dd { margin: 0; padding: 5px 8px; border-bottom: 1px dashed #c9c4b3 }
.kv dt:nth-last-child(2), .kv dd:last-child { border-bottom: 0 }
.kv dt { display: flex; align-items: center; gap: 4px }
.kv dt i { font-style: normal; width: 13px; height: 13px; border: 1px solid var(--muted); color: var(--muted); font-size: 9px; display: inline-grid; place-items: center; cursor: help }
.kv dd { text-align: right; font-size: 10px; display: flex; align-items: center; justify-content: flex-end }

@media (max-width: 900px) {
  .cc { grid-template-columns: minmax(0, 1fr); grid-template-areas: "inp" "sta" "chk"; padding: 12px }
  .sta { position: static }
  .nm { grid-template-columns: auto auto }
  .nm .d { grid-column: 1 / -1; white-space: normal }
  .box-h { height: auto; min-height: 36px; flex-wrap: wrap; padding: 4px 10px }
}
</style>
