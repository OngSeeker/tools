<script setup>
// 前后对比：拖动分割线左右对比；可切换「适应 / 1:1 原始像素」
import { ref, computed } from 'vue'

const props = defineProps({
  before: { type: String, required: true },
  after: { type: String, default: '' },
  w: { type: Number, default: 0 }, // 原图宽高（1:1 模式用）
  h: { type: Number, default: 0 },
  beforeLabel: { type: String, default: '原图' },
  afterLabel: { type: String, default: '结果' },
})
const pos = ref(50)
const zoom = ref('fit')
const frame = ref(null)
const frameStyle = computed(() => zoom.value === 'fit' ? null : { width: props.w + 'px', height: props.h + 'px', flex: 'none' })

function move(e) {
  if (e.type === 'pointermove' && !e.buttons) return
  const r = frame.value.getBoundingClientRect()
  pos.value = Math.max(0, Math.min(100, (e.clientX - r.left) / r.width * 100))
}
function down(e) { frame.value.setPointerCapture?.(e.pointerId); move(e) }
function key(e) {
  if (e.key === 'ArrowLeft') pos.value = Math.max(0, pos.value - 5)
  else if (e.key === 'ArrowRight') pos.value = Math.min(100, pos.value + 5)
}
</script>

<template>
  <div class="cmp">
    <div class="bar">
      <span class="lb l">◀ {{ beforeLabel }}</span>
      <span class="z">
        <button type="button" class="chip" :class="{ on: zoom === 'fit' }" @click="zoom = 'fit'">适应</button>
        <button type="button" class="chip" :class="{ on: zoom === '1' }" @click="zoom = '1'">1:1</button>
      </span>
      <span class="lb r">{{ after ? afterLabel : '处理中…' }} ▶</span>
    </div>
    <div class="stage" :class="{ fit: zoom === 'fit' }">
      <div
        ref="frame" class="frame" :style="frameStyle" tabindex="0" role="slider" aria-label="对比分割线"
        :aria-valuenow="Math.round(pos)" aria-valuemin="0" aria-valuemax="100"
        @pointerdown="down" @pointermove="move" @keydown="key"
      >
        <img :src="before" alt="原图" draggable="false">
        <img v-if="after" :src="after" alt="结果" draggable="false" :style="{ clipPath: `inset(0 0 0 ${pos}%)` }">
        <div v-if="after" class="line" :style="{ left: pos + '%' }"><i /></div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.cmp { flex: 1; min-height: 0; display: flex; flex-direction: column }
.bar { display: flex; align-items: center; gap: 8px; padding: 6px 10px; border-bottom: var(--bd2); flex: none; font-size: 12px }
.lb { flex: 1 }
.lb.r { text-align: right }
.z { display: flex; gap: 6px }
.z .chip { height: 22px }
.stage { flex: 1; min-height: 0; overflow: auto; display: flex; padding: 12px; background: conic-gradient(#e8e4d6 25%, #fff 0 50%, #e8e4d6 0 75%, #fff 0) 0 0 / 16px 16px; scrollbar-width: thin }
.frame { position: relative; margin: auto; cursor: ew-resize; touch-action: none; user-select: none; outline-offset: 4px }
.stage.fit .frame { width: 100%; height: 100% }
.frame img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; display: block; pointer-events: none }
.stage:not(.fit) .frame img { image-rendering: pixelated }
.line { position: absolute; top: 0; bottom: 0; width: 0; border-left: 3px solid var(--ink); pointer-events: none }
.line i { position: absolute; top: 50%; left: -14px; width: 22px; height: 22px; margin-top: -11px; background: var(--yellow); border: var(--bd2); box-shadow: 2px 2px 0 var(--ink) }
.line i::before { content: "◀▶"; position: absolute; inset: 0; display: grid; place-items: center; font-size: 8px; letter-spacing: -2px }
</style>
