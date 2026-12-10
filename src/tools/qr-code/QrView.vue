<script setup>
// 把一条记录画成码（canvas），宽度跟随容器；出错时显示提示
import { ref, watch, onMounted } from 'vue'
import { encode, draw } from './lib/code.js'

const props = defineProps({
  text: { type: String, required: true },
  opts: { type: Object, required: true },
  px: { type: Number, default: 0 }, // 画布像素宽度，0 = 使用 opts.size
})
const emit = defineEmits(['info', 'error'])
const cv = ref(null), err = ref('')

let seq = 0
async function render() {
  const my = ++seq
  try {
    const code = await encode(props.text, props.opts)
    if (my !== seq || !cv.value) return
    await draw(cv.value, code, props.opts, props.px || props.opts.size)
    err.value = ''
    emit('info', { version: code.version, mask: code.mask, w: code.w, h: code.h, kind: code.kind })
  } catch (e) {
    if (my !== seq) return
    err.value = e.message
    emit('error', e.message)
  }
}
watch(() => [props.text, JSON.stringify(props.opts), props.px], render)
onMounted(render)
</script>

<template>
  <div class="qv" :class="{ bad: err }">
    <canvas v-show="!err" ref="cv" />
    <span v-if="err" class="e">{{ err }}</span>
  </div>
</template>

<style scoped>
.qv { display: grid; grid-template: minmax(0, 1fr) / minmax(0, 1fr); place-items: center; width: 100%; height: 100%; min-height: 0 }
canvas { max-width: 100%; max-height: 100%; display: block }
.e { font-size: 12px; color: var(--ink); background: var(--orange); padding: 4px 8px; text-align: center }
</style>
