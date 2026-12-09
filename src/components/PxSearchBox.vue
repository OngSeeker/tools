<script setup>
// 搜索框（纯界面）：输入关键字、显示「第几个 / 共几个」、上一个 / 下一个、区分大小写
// Enter 下一个 · Shift+Enter 上一个 · Esc 清空
import { ref } from 'vue'
import PxIcon from './PxIcon.vue'

defineProps({
  modelValue: { type: String, default: '' },
  count: { type: Number, default: 0 },
  index: { type: Number, default: -1 },
  caseSensitive: Boolean,
  capped: Boolean,
  placeholder: { type: String, default: '搜索关键字' },
})
const emit = defineEmits(['update:modelValue', 'update:caseSensitive', 'next', 'prev'])
const input = ref(null)

function onKey(e) {
  if (e.key === 'Enter') { e.preventDefault(); emit(e.shiftKey ? 'prev' : 'next') }
  else if (e.key === 'Escape') emit('update:modelValue', '')
}
defineExpose({ focus: () => { input.value?.focus(); input.value?.select() } })
</script>

<template>
  <div class="px-search" :class="{ none: modelValue && !count }">
    <PxIcon name="search" :size="12" class="ico" />
    <input
      ref="input"
      :value="modelValue"
      type="search"
      spellcheck="false"
      :placeholder="placeholder"
      @input="emit('update:modelValue', $event.target.value)"
      @keydown="onKey"
    >
    <span v-if="modelValue" class="cnt en">{{ count ? `${index + 1}/${count}${capped ? '+' : ''}` : '0' }}</span>
    <button type="button" class="aa" :class="{ on: caseSensitive }" title="区分大小写" @click="emit('update:caseSensitive', !caseSensitive)">Aa</button>
    <button type="button" title="上一个（Shift+Enter）" :disabled="!count" @click="emit('prev')"><PxIcon name="up" :size="10" /></button>
    <button type="button" title="下一个（Enter）" :disabled="!count" @click="emit('next')"><PxIcon name="down" :size="10" /></button>
  </div>
</template>

<style scoped>
.px-search { display: flex; align-items: center; height: 28px; border: var(--bd2); background: var(--white); box-shadow: 2px 2px 0 var(--ink); min-width: 220px; flex: 0 1 300px }
.px-search.none { background: #ffe3d1 }
.ico { margin: 0 6px 0 8px; color: var(--muted) }
input { flex: 1; height: 100%; border: 0; outline: none; background: transparent; font-size: 12px; padding: 0 4px; min-width: 60px }
input::-webkit-search-cancel-button { display: none }
.cnt { font-size: 8px; color: var(--muted); padding: 0 6px; white-space: nowrap }
button { height: 100%; width: 26px; border: 0; border-left: var(--bd2); background: transparent; cursor: pointer; display: flex; align-items: center; justify-content: center; padding: 0; flex: none }
button:hover:not(:disabled) { background: var(--yellow) }
button:disabled { opacity: .35; cursor: default }
.aa { font-family: var(--px-en); font-size: 8px; width: 30px }
.aa.on { background: var(--ink); color: var(--yellow) }
</style>
