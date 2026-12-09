<script setup>
// 在任意 DOM 区域里搜索文字并高亮（用 CSS Custom Highlight API，不改动 DOM，v-html 内容也能搜）
// target: () => Element  要搜索的区域
// scroller: () => Element 滚动容器（定位当前匹配）
// watchKey: 内容变化时重新搜索
import { ref, watch, nextTick, onBeforeUnmount } from 'vue'
import PxSearchBox from './PxSearchBox.vue'

const props = defineProps({
  target: { type: Function, required: true },
  scroller: { type: Function, default: null },
  watchKey: { type: [String, Number, Object, Array], default: null },
  placeholder: { type: String, default: '搜索关键字' },
})
const MAX = 5000
const q = ref(''), cs = ref(false), count = ref(0), index = ref(-1), capped = ref(false)
const box = ref(null)
let ranges = []
const HL = typeof CSS !== 'undefined' && CSS.highlights && typeof Highlight !== 'undefined'

function clear() {
  ranges = []; count.value = 0; index.value = -1; capped.value = false
  if (HL) { CSS.highlights.delete('px-hit'); CSS.highlights.delete('px-hit-cur') }
}

function run(keepIndex = false) {
  const el = props.target()
  const needle = cs.value ? q.value : q.value.toLowerCase()
  if (!el || !needle) return clear()
  const nodes = [], starts = []
  let all = ''
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  for (let n = w.nextNode(); n; n = w.nextNode()) { starts.push(all.length); nodes.push(n); all += n.data }
  const hay = cs.value ? all : all.toLowerCase()
  const locate = (pos, end) => {
    let lo = 0, hi = starts.length - 1
    const p = end ? pos - 1 : pos
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid] <= p) lo = mid; else hi = mid - 1 }
    return [nodes[lo], pos - starts[lo]]
  }
  const out = []
  for (let i = hay.indexOf(needle); i >= 0 && out.length < MAX; i = hay.indexOf(needle, i + needle.length)) {
    const r = document.createRange()
    r.setStart(...locate(i, false)); r.setEnd(...locate(i + needle.length, true))
    out.push(r)
  }
  ranges = out
  capped.value = out.length >= MAX
  count.value = out.length
  const prev = index.value
  index.value = out.length ? (keepIndex && prev >= 0 ? Math.min(prev, out.length - 1) : 0) : -1
  paint(!keepIndex)
}

function paint(scroll = true) {
  if (HL) {
    CSS.highlights.set('px-hit', new Highlight(...ranges))
    if (index.value >= 0) CSS.highlights.set('px-hit-cur', new Highlight(ranges[index.value]))
    else CSS.highlights.delete('px-hit-cur')
  }
  if (!scroll || index.value < 0) return
  const r = ranges[index.value]
  const sc = props.scroller?.() || props.target()
  const rr = r.getBoundingClientRect(), sr = sc.getBoundingClientRect()
  if (rr.top < sr.top + 30 || rr.bottom > sr.bottom - 10) sc.scrollTop += rr.top - sr.top - sr.height / 2
  if (rr.left < sr.left || rr.right > sr.right) sc.scrollLeft += rr.left - sr.left - sr.width / 3
  if (!HL) { const s = getSelection(); s.removeAllRanges(); s.addRange(r) }
}
function step(d) { if (!count.value) return; index.value = (index.value + d + count.value) % count.value; paint() }

let t = 0
watch([q, cs], () => { clearTimeout(t); t = setTimeout(() => run(false), 120) })
watch(() => props.watchKey, () => nextTick(() => run(true)))
onBeforeUnmount(clear)
defineExpose({ focus: () => box.value?.focus(), refresh: () => nextTick(() => run(true)) })
</script>

<template>
  <PxSearchBox
    ref="box"
    v-model="q"
    v-model:case-sensitive="cs"
    :count="count"
    :index="index"
    :capped="capped"
    :placeholder="placeholder"
    @next="step(1)"
    @prev="step(-1)"
  />
</template>
