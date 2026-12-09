<script setup>
// JSON 树形视图（JSON 解析器、cURL 调试台共用）
// - 虚拟滚动：只渲染可见行，几万个节点也不卡
// - 关键字搜索：键名和值都能搜，自动展开命中的节点并滚动过去
// - 点击行选中，底部显示路径，可复制路径 / 复制值
import { ref, computed, watch, nextTick, onMounted, onBeforeUnmount } from 'vue'
import PxIcon from './PxIcon.vue'
import PxSearchBox from './PxSearchBox.vue'
import { stringify, pathOf, leafText } from '@/shared/json.js'

const props = defineProps({
  root: { type: Object, required: true },
  count: { type: Number, default: 0 },
})

const ROW = 22
const isBox = n => n.t === 'obj' || n.t === 'arr'

/* ---------------- 展开状态 ---------------- */
const open = new Set()
const ver = ref(0)
function openTo(level) {
  open.clear()
  ;(function w(n) { if (isBox(n) && n.d < level) { open.add(n.id); n.c.forEach(w) } })(props.root)
  ver.value++
}
function init() { openTo(props.count && props.count <= 400 ? Infinity : 2); sel.value = null; sc.value && (sc.value.scrollTop = 0) }
function toggle(n) { if (!isBox(n)) return; open.has(n.id) ? open.delete(n.id) : open.add(n.id); ver.value++ }

/* ---------------- 可见行 ---------------- */
const rows = computed(() => {
  void ver.value
  const out = []
  ;(function w(n, last) {
    out.push({ n, end: false, last })
    if (isBox(n) && open.has(n.id) && n.c.length) {
      n.c.forEach((c, i) => w(c, i === n.c.length - 1))
      out.push({ n, end: true, last })
    }
  })(props.root, true)
  return out
})

/* ---------------- 虚拟滚动 ---------------- */
const sc = ref(null), top = ref(0), vh = ref(400)
let ro = null
onMounted(() => { ro = new ResizeObserver(() => { vh.value = sc.value?.clientHeight || 400 }); ro.observe(sc.value) })
onBeforeUnmount(() => ro?.disconnect())
const start = computed(() => Math.max(0, Math.floor(top.value / ROW) - 10))
const slice = computed(() => rows.value.slice(start.value, start.value + Math.ceil(vh.value / ROW) + 20))

/* ---------------- 搜索 ---------------- */
const q = ref(''), cs = ref(false), cur = ref(-1)
const MAX = 5000
const keyText = n => n.p && n.p.t === 'obj' ? JSON.stringify(n.k) : null
const matches = computed(() => {
  const needle = cs.value ? q.value : q.value.toLowerCase()
  const out = []
  if (!needle) return out
  const scan = (n, f, text) => {
    const hay = cs.value ? text : text.toLowerCase()
    for (let i = hay.indexOf(needle); i >= 0 && out.length < MAX; i = hay.indexOf(needle, i + needle.length)) out.push({ n, f, i })
  }
  ;(function w(n) {
    if (out.length >= MAX) return
    const k = keyText(n)
    if (k) scan(n, 'k', k)
    if (isBox(n)) n.c.forEach(w)
    else scan(n, 'v', leafText(n))
  })(props.root)
  return out
})
watch(matches, m => { cur.value = m.length ? 0 : -1; if (m.length) reveal() })
function step(d) { const n = matches.value.length; if (!n) return; cur.value = (cur.value + d + n) % n; reveal() }
function reveal() {
  const m = matches.value[cur.value]
  if (!m) return
  for (let p = m.n.p; p; p = p.p) open.add(p.id)
  ver.value++
  sel.value = m.n
  nextTick(() => {
    const idx = rows.value.findIndex(r => r.n === m.n && !r.end)
    const el = sc.value
    if (idx >= 0 && el && (idx * ROW < el.scrollTop + 20 || idx * ROW > el.scrollTop + el.clientHeight - 40)) el.scrollTop = idx * ROW - el.clientHeight / 2
  })
}
// 把一段文字按命中位置切开
function parts(text, n, f) {
  const needle = q.value
  if (!needle || !matches.value.length) return [{ t: text }]
  const hay = cs.value ? text : text.toLowerCase(), nd = cs.value ? needle : needle.toLowerCase()
  const c = matches.value[cur.value]
  const out = []
  let last = 0
  for (let i = hay.indexOf(nd); i >= 0; i = hay.indexOf(nd, i + nd.length)) {
    if (i > last) out.push({ t: text.slice(last, i) })
    out.push({ t: text.slice(i, i + nd.length), m: c && c.n === n && c.f === f && c.i === i ? 2 : 1 })
    last = i + nd.length
  }
  if (last < text.length) out.push({ t: text.slice(last) })
  return out
}

/* ---------------- 选中 / 复制 ---------------- */
const sel = ref(null)
const selPath = computed(() => sel.value ? pathOf(sel.value) : '')
const copied = ref('')
async function copy(kind) {
  const t = kind === 'path' ? selPath.value : kind === 'all' ? stringify(props.root, 2) : isBox(sel.value) ? stringify(sel.value, 2) : sel.value.t === 'str' ? sel.value.v : sel.value.v
  try { await navigator.clipboard.writeText(t) } catch {
    const ta = document.createElement('textarea'); ta.value = t; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove()
  }
  copied.value = kind; setTimeout(() => { copied.value = '' }, 1200)
}
const sizeText = n => n.t === 'obj' ? `${n.c.length} 个键` : `${n.c.length} 项`

watch(() => props.root, init)
init()

const search = ref(null)
defineExpose({ focusSearch: () => search.value?.focus() })
</script>

<template>
  <div class="jt">
    <div class="jt-bar">
      <PxSearchBox
        ref="search"
        v-model="q"
        v-model:case-sensitive="cs"
        :count="matches.length"
        :index="cur"
        :capped="matches.length >= MAX"
        placeholder="搜索键名或值"
        @next="step(1)"
        @prev="step(-1)"
      />
      <div class="lv">
        <button type="button" class="chip" title="全部折叠" @click="openTo(0)">折叠</button>
        <button v-for="l in [1, 2, 3]" :key="l" type="button" class="chip en" :title="`展开到第 ${l} 层`" @click="openTo(l)">{{ l }}</button>
        <button type="button" class="chip" title="全部展开" @click="openTo(Infinity)">全展开</button>
      </div>
      <slot name="actions" />
    </div>

    <div ref="sc" class="jt-sc" @scroll="top = $event.target.scrollTop">
      <div :style="{ height: rows.length * ROW + 'px' }" class="jt-h">
        <div class="jt-in" :style="{ transform: `translateY(${start * ROW}px)` }">
          <div
            v-for="r in slice"
            :key="r.n.id + (r.end ? 'e' : '')"
            class="row"
            :class="{ sel: sel === r.n && !r.end }"
            :style="{ paddingLeft: r.n.d * 18 + 22 + 'px' }"
            @click="sel = r.n"
            @dblclick="toggle(r.n)"
          >
            <template v-if="r.end"><span class="p">{{ r.n.t === 'obj' ? '}' : ']' }}</span></template>
            <template v-else>
              <span v-if="isBox(r.n) && r.n.c.length" class="tw" :class="{ on: open.has(r.n.id) && ver >= 0 }" @click.stop="toggle(r.n)" />
              <template v-if="keyText(r.n)">
                <span class="k"><template v-for="(p, i) in parts(keyText(r.n), r.n, 'k')" :key="i"><mark v-if="p.m" class="hit" :class="{ cur: p.m === 2 }">{{ p.t }}</mark><template v-else>{{ p.t }}</template></template></span><span class="p">: </span>
              </template>
              <span v-else-if="r.n.p" class="ix">{{ r.n.k }}: </span>
              <template v-if="isBox(r.n)">
                <template v-if="open.has(r.n.id) && r.n.c.length && ver >= 0"><span class="p">{{ r.n.t === 'obj' ? '{' : '[' }}</span><span class="meta">{{ sizeText(r.n) }}</span></template>
                <template v-else><span class="p clip" @click.stop="toggle(r.n)">{{ r.n.t === 'obj' ? (r.n.c.length ? '{…}' : '{}') : (r.n.c.length ? '[…]' : '[]') }}</span><span v-if="r.n.c.length" class="meta">{{ sizeText(r.n) }}</span></template>
              </template>
              <span v-else :class="r.n.t"><template v-for="(p, i) in parts(leafText(r.n), r.n, 'v')" :key="i"><mark v-if="p.m" class="hit" :class="{ cur: p.m === 2 }">{{ p.t }}</mark><template v-else>{{ p.t }}</template></template></span>
            </template>
            <span v-if="!r.last && (r.end || !(isBox(r.n) && open.has(r.n.id) && r.n.c.length))" class="p">,</span>
          </div>
        </div>
      </div>
    </div>

    <div class="jt-foot">
      <template v-if="sel">
        <span class="path" :title="selPath">{{ selPath }}</span>
        <button type="button" class="btn mini" @click="copy('path')"><PxIcon name="copy" :size="10" />{{ copied === 'path' ? '已复制' : '复制路径' }}</button>
        <button type="button" class="btn mini" @click="copy('value')"><PxIcon name="copy" :size="10" />{{ copied === 'value' ? '已复制' : '复制值' }}</button>
      </template>
      <span v-else class="tip">点击一行查看路径 · 双击或点 ▸ 展开折叠</span>
      <span v-if="count" class="stat en">{{ count.toLocaleString() }} NODES</span>
    </div>
  </div>
</template>

<style scoped>
.jt { display: flex; flex-direction: column; min-height: 0; flex: 1; background: #fffdf5 }
.jt-bar { display: flex; align-items: center; gap: 10px; padding: 8px 12px; border-bottom: var(--bd2); flex-wrap: wrap; background: var(--white); flex: none }
.lv { display: flex; gap: 4px }
.lv .chip { height: 24px; padding: 0 7px }
.lv .en { font-size: 9px }
.jt-sc { flex: 1; min-height: 0; overflow: auto; scrollbar-width: thin; position: relative }
.jt-h { position: relative; min-width: 100% }
.jt-in { width: max-content; min-width: 100%; padding-bottom: 4px }
.row {
  height: 22px; line-height: 22px; white-space: pre; position: relative; cursor: default;
  font: 12.5px/22px ui-monospace, "SF Mono", Menlo, Consolas, monospace; padding-right: 16px;
}
.row:hover { background: #fff3c4 }
.row.sel { background: #ffe7a3; box-shadow: inset 3px 0 0 var(--ink) }
.tw { position: absolute; width: 16px; height: 22px; margin-left: -18px; cursor: pointer }
.tw::before { content: ""; position: absolute; left: 5px; top: 7px; border: 4px solid transparent; border-left: 6px solid var(--ink); border-right: 0 }
.tw.on::before { transform: rotate(90deg); transform-origin: 3px 4px }
.k { color: #6b2fd6 }
.ix { color: #a8a291 }
.p { color: #8a8577 }
.clip { cursor: pointer; background: #f1ead2; padding: 0 2px }
.meta { color: #b3ad98; margin-left: 8px; font-size: 11px }
.str { color: #0b7a4b }
.num { color: #c2410c }
.bool { color: #1d4ed8; font-weight: 700 }
.null { color: #8a8577; font-style: italic }
.jt-foot { display: flex; align-items: center; gap: 8px; padding: 6px 12px; border-top: var(--bd2); background: var(--white); flex: none; min-height: 40px }
.path { flex: 1; font: 12px ui-monospace, Menlo, Consolas, monospace; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; background: #f6f1dd; padding: 3px 8px; border: 1px dashed #c9c0a0 }
.tip { flex: 1; color: var(--muted) }
.stat { font-size: 8px; color: var(--muted); white-space: nowrap }
.btn.mini { height: 24px; padding: 0 8px; box-shadow: 2px 2px 0 var(--ink); gap: 6px; font-size: 12px }
</style>
