<script setup>
// 画一个条码（canvas），宽高跟随容器缩放；出错时显示提示
import { ref, watch, onMounted } from 'vue'
import { toCanvas } from './lib/barcode.js'

const props = defineProps({ text: { type: String, required: true }, opts: { type: Object, required: true } })
const emit = defineEmits(['info', 'error'])
const cv = ref(null), err = ref('')

let seq = 0
async function render() {
  const my = ++seq
  try {
    const off = document.createElement('canvas')
    await toCanvas(props.text, props.opts, off)
    if (my !== seq || !cv.value) return
    cv.value.width = off.width; cv.value.height = off.height
    cv.value.getContext('2d').drawImage(off, 0, 0)
    err.value = ''
    emit('info', { w: off.width, h: off.height })
  } catch (e) {
    if (my !== seq) return
    err.value = e.message
    emit('error', e.message)
  }
}
watch(() => [props.text, JSON.stringify(props.opts)], render)
onMounted(render)
</script>

<template>
  <div class="bv">
    <canvas v-show="!err" ref="cv" />
    <span v-if="err" class="e">{{ err }}</span>
  </div>
</template>

<style scoped>
.bv { display: grid; grid-template: minmax(0, 1fr) / minmax(0, 1fr); place-items: center; width: 100%; height: 100%; min-height: 0 }
canvas { max-width: 100%; max-height: 100%; display: block }
.e { font-size: 12px; background: var(--orange); padding: 4px 8px; text-align: center; line-height: 1.5 }
</style>
