<script setup>
// 可搜索的下拉框。options: [{ value, label, sub?, keys? }]，搜索匹配 label / sub / keys
// 键盘：↑↓ 移动，Enter 选中，Esc 关闭
import { ref, computed, watch, nextTick, onBeforeUnmount } from 'vue'

const props = defineProps({
  modelValue: { type: [String, Number], default: null },
  options: { type: Array, required: true },
  placeholder: { type: String, default: '搜索…' },
  disabled: Boolean,
  limit: { type: Number, default: 300 }, // 最多渲染多少项，更多的提示继续输入
})
const emit = defineEmits(['update:modelValue'])

const open = ref(false), q = ref(''), hi = ref(0)
const root = ref(null), input = ref(null), list = ref(null)
const cur = computed(() => props.options.find(o => o.value === props.modelValue))

const matches = computed(() => {
  const s = q.value.trim().toLowerCase().replace(/^#/, '')
  if (!s) return props.options
  const norm = t => (t == null ? '' : String(t).toLowerCase().replace(/^#/, ''))
  const hit = props.options.filter(o => [o.label, o.sub, o.keys].some(t => norm(t).includes(s)))
  // 完全相同的排最前（搜 42 时 #42 在 #142 前面）
  const exact = o => [o.label, o.sub, o.keys].some(t => norm(t).replace(/^0+(?=\d)/, '') === s.replace(/^0+(?=\d)/, ''))
  return [...hit.filter(exact), ...hit.filter(o => !exact(o))]
})
const shown = computed(() => matches.value.slice(0, props.limit))

function show() {
  if (props.disabled || open.value) return
  open.value = true; q.value = ''
  hi.value = Math.max(0, props.options.findIndex(o => o.value === props.modelValue))
  nextTick(() => { input.value?.focus(); scrollTo() })
  document.addEventListener('pointerdown', away, true)
}
function hide() {
  open.value = false
  document.removeEventListener('pointerdown', away, true)
}
function away(e) { if (!root.value?.contains(e.target)) hide() }
function pick(o) { if (o) emit('update:modelValue', o.value); hide() }
function scrollTo() {
  const el = list.value?.children[hi.value]
  el?.scrollIntoView({ block: 'nearest' })
}
function key(e) {
  const n = shown.value.length
  if (e.key === 'ArrowDown') { e.preventDefault(); hi.value = (hi.value + 1) % Math.max(n, 1); nextTick(scrollTo) }
  else if (e.key === 'ArrowUp') { e.preventDefault(); hi.value = (hi.value - 1 + n) % Math.max(n, 1); nextTick(scrollTo) }
  else if (e.key === 'Enter') { e.preventDefault(); pick(shown.value[hi.value]) }
  else if (e.key === 'Escape') { e.preventDefault(); hide() }
  else if (e.key === 'Tab') hide()
}
watch(q, () => { hi.value = 0; nextTick(() => { if (list.value) list.value.scrollTop = 0 }) })
onBeforeUnmount(() => document.removeEventListener('pointerdown', away, true))
</script>

<template>
  <div ref="root" class="px-select" :class="{ open, disabled }">
    <button v-if="!open" type="button" class="field face" :disabled="disabled" aria-haspopup="listbox" @click="show" @keydown.down.prevent="show">
      <span class="lb">{{ cur?.label ?? '' }}</span>
      <span v-if="cur?.sub" class="sb">{{ cur.sub }}</span>
    </button>
    <input
      v-else ref="input" v-model="q" class="field face" :placeholder="placeholder" role="combobox" aria-expanded="true" aria-autocomplete="list"
      spellcheck="false" autocomplete="off" @keydown="key"
    >
    <div v-if="open" class="pop">
      <ul ref="list" role="listbox">
        <li
          v-for="(o, i) in shown" :key="o.value" role="option" :aria-selected="o.value === modelValue"
          :class="{ hi: i === hi, on: o.value === modelValue }" @pointerenter="hi = i" @click="pick(o)"
        >
          <span class="lb">{{ o.label }}</span><span v-if="o.sub" class="sb">{{ o.sub }}</span>
        </li>
      </ul>
      <p v-if="!matches.length" class="none">没有匹配的</p>
      <p v-else-if="matches.length > shown.length" class="none">还有 {{ matches.length - shown.length }} 项，继续输入缩小范围</p>
    </div>
  </div>
</template>

<style scoped>
.px-select { position: relative; flex: 1; min-width: 0 }
.face { display: flex; align-items: center; gap: 8px; width: 100%; text-align: left; cursor: pointer; padding-right: 26px;
  background-image: linear-gradient(45deg, transparent 50%, var(--ink) 50%), linear-gradient(-45deg, transparent 50%, var(--ink) 50%);
  background-size: 6px 6px; background-position: calc(100% - 14px) 12px, calc(100% - 8px) 12px; background-repeat: no-repeat }
input.face { cursor: text; background-image: none; background-color: #fffbe0 }
.face:disabled { opacity: .5; cursor: default }
.lb { white-space: nowrap }
.sb { color: var(--muted); font-size: 11px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap }
.pop { position: absolute; left: 0; right: 0; top: calc(100% + 4px); z-index: 20; background: var(--white); border: var(--bd2); box-shadow: var(--sh-s) }
ul { list-style: none; margin: 0; padding: 0; max-height: 280px; overflow: auto; scrollbar-width: thin }
li { display: flex; align-items: baseline; gap: 10px; padding: 5px 10px; cursor: pointer }
li.hi { background: var(--yellow) }
li.on .lb::after { content: " ✓" }
.none { margin: 0; padding: 6px 10px; color: var(--muted); font-size: 12px; border-top: 1px dashed #c9c4b3 }
</style>
