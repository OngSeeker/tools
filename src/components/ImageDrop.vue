<script setup>
// 图片拖放区：点击选择 / 拖拽 / 在页面任意处 Ctrl+V 粘贴图片
import { ref, onMounted, onBeforeUnmount } from 'vue'
import PxIcon from './PxIcon.vue'
import { ACCEPT, base64ToBlob } from '@/shared/image/formats.js'

defineProps({ compact: Boolean })
const emit = defineEmits(['files'])
const inp = ref(null), over = ref(false)
let depth = 0

function onPick(e) { emit('files', [...e.target.files]); e.target.value = '' }
function onDrop(e) { depth = 0; over.value = false; emit('files', [...e.dataTransfer.files]) }
function enter() { depth++; over.value = true }
function leave() { if (--depth <= 0) { depth = 0; over.value = false } }

function onPaste(e) {
  const files = [...(e.clipboardData?.files || [])].filter(f => f.type.startsWith('image/') || /\.(tiff?|ico|heic|avif|svg)$/i.test(f.name))
  if (files.length) {
    e.preventDefault()
    emit('files', files.map((f, i) => f.name && f.name !== 'image.png' ? f : new File([f], `paste-${Date.now()}${i ? '-' + i : ''}.${(f.type.split('/')[1] || 'png').replace('jpeg', 'jpg')}`, { type: f.type })))
    return
  }
  // 在输入框外粘贴 data:image 文本也认
  const t = e.target
  if (t?.closest?.('input, textarea, [contenteditable]')) return
  const text = e.clipboardData?.getData('text') || ''
  if (/^\s*data:image\//.test(text)) {
    try {
      const b = base64ToBlob(text)
      e.preventDefault()
      emit('files', [new File([b], `paste-${Date.now()}.${(b.type.split('/')[1] || 'png').replace('svg+xml', 'svg').replace('jpeg', 'jpg')}`, { type: b.type })])
    } catch { /* 不是合法 base64 */ }
  }
}
onMounted(() => window.addEventListener('paste', onPaste))
onBeforeUnmount(() => window.removeEventListener('paste', onPaste))
defineExpose({ pick: () => inp.value?.click() })
</script>

<template>
  <div
    class="drop" :class="{ over, compact }" role="button" tabindex="0"
    @click="inp.click()" @keydown.enter.prevent="inp.click()"
    @dragenter.prevent="enter" @dragover.prevent @dragleave="leave" @drop.prevent="onDrop"
  >
    <input ref="inp" type="file" multiple :accept="ACCEPT" hidden @change="onPick">
    <PxIcon name="upload" :size="compact ? 16 : 36" />
    <div class="t">
      <b>{{ over ? '松手添加' : '拖拽图片到这里，或点击选择' }}</b>
      <small>可多选 · 支持 Ctrl+V 粘贴截图</small>
    </div>
  </div>
</template>

<style scoped>
.drop {
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px;
  border: 2px dashed var(--ink); background: repeating-linear-gradient(45deg, #fffdf5 0 10px, #fff7d6 10px 20px);
  padding: 22px 12px; cursor: pointer; text-align: center; transition: background .1s;
}
.drop:hover, .drop.over { background: var(--yellow) }
.drop.over { border-style: solid }
.t { display: flex; flex-direction: column; gap: 4px }
.t b { font-weight: 400 }
.t small { color: var(--muted); font-size: 12px }
.drop.compact { flex-direction: row; padding: 8px 12px; gap: 10px; justify-content: flex-start; text-align: left }
.drop.compact .t { flex-direction: row; align-items: baseline; gap: 10px; flex-wrap: wrap }
</style>
