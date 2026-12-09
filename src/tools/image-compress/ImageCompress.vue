<script setup>
import { reactive, computed, watch, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import PxChips from '@/components/PxChips.vue'
import PxToggle from '@/components/PxToggle.vue'
import ImageWorkbench from '@/components/ImageWorkbench.vue'
import { useImageBatch } from '@/shared/image/useImageBatch.js'
import { fitSize, pngColors } from '@/shared/image/formats.js'
import { handoff, receive } from '@/shared/handoff.js'

const LS = 'pixelkit.compress.v1'
const route = useRoute(), router = useRouter()
const s = reactive({ fmt: 'keep', quality: 75, png: 'lossy', target: false, targetKB: 200, maxSide: 0, custom: 1600, keepSmaller: true })
try { Object.assign(s, JSON.parse(localStorage.getItem(LS) || '{}')) } catch { /* ignore */ }
watch(s, () => localStorage.setItem(LS, JSON.stringify(s)), { deep: true })

const fmtOpts = [
  { value: 'keep', label: '原格式' }, { value: 'jpeg', label: 'JPG' }, { value: 'webp', label: 'WebP' },
  { value: 'avif', label: 'AVIF' }, { value: 'png', label: 'PNG' },
]
const pngOpts = [{ value: 'lossy', label: '有损·减色' }, { value: 'max', label: '无损·oxipng' }]
const sideOpts = [0, 3840, 2560, 1920, 1280, 800, -1].map(v => ({ value: v, label: v === 0 ? '不限' : v < 0 ? '自定义' : String(v) }))
// 原格式里压不了的，换成合适的格式
const KEEP = { jpeg: 'jpeg', png: 'png', webp: 'webp', avif: 'avif', gif: 'png', ico: 'png', svg: 'png', bmp: 'jpeg', tiff: 'jpeg', heic: 'jpeg' }
const outFmt = it => (s.fmt === 'keep' ? KEEP[it.fmt] : s.fmt)

const pngTouched = computed(() => s.fmt === 'png' || s.fmt === 'keep')
const qMeaning = computed(() => s.fmt === 'png' ? (s.png === 'lossy' ? `≈ ${pngColors(s.quality) || '全部'} 色` : '无损，质量不起作用') : s.fmt === 'avif' ? 'AVIF 同质量下更小' : '')

function optsFor(it) {
  const fmt = outFmt(it)
  const side = s.maxSide < 0 ? s.custom : s.maxSide
  return {
    fmt, quality: s.quality, png: s.png, oxipng: true, strict: false,
    speed: s.target ? 8 : 6, // AVIF：平时多花点时间压小一点；找目标大小要编多次，用快档
    size: fitSize(it.width, it.height, side ? 'long' : 'none', side),
    targetBytes: s.target ? Math.max(1, s.targetKB) * 1024 : 0,
    keepSmaller: s.keepSmaller,
  }
}
const b = useImageBatch(optsFor, () => JSON.stringify(s))

function toConvert(it) {
  handoff(router, 'image-convert', [new File([it.out.blob], b.fileName(it), { type: it.out.blob.type })])
}

onMounted(() => {
  if (route.query.from === 'handoff') {
    const d = receive('image-compress')
    if (Array.isArray(d)) b.add(d)
    router.replace({ query: {} })
  }
})
</script>

<template>
  <main class="iw">
    <section class="box col-l">
      <div class="box-h"><span class="title"><span class="en">SETTINGS</span>压缩设置</span><span class="dots"><i /><i /><i /></span></div>
      <div class="box-b scroll">
        <div class="lbl">输出格式</div>
        <PxChips v-model="s.fmt" :options="fmtOpts" :cols="3" />
        <p class="hint">「原格式」：JPG/PNG/WebP/AVIF 保持不变，GIF/ICO/SVG 转 PNG，BMP/TIFF/HEIC 转 JPG。</p>

        <div class="lbl">质量 <small class="en">{{ s.quality }}</small></div>
        <input v-model.number="s.quality" type="range" min="1" max="100">
        <p v-if="qMeaning" class="hint">{{ qMeaning }}</p>

        <template v-if="pngTouched">
          <div class="lbl">PNG 压缩方式</div>
          <PxChips v-model="s.png" :options="pngOpts" :cols="2" />
          <p class="hint">{{ s.png === 'lossy' ? '减少颜色数（类似 TinyPNG），通常能小 60~80%，保留透明' : '像素完全不变，只优化编码，通常小 5~30%' }}</p>
        </template>

        <PxToggle v-model="s.target">限制文件大小</PxToggle>
        <div v-if="s.target" class="rs">
          <input v-model.number="s.targetKB" type="number" class="field" min="1">
          <span>KB 以内</span>
        </div>
        <p v-if="s.target" class="hint">自动从上面的质量往下找，取不超过目标的最高质量。</p>

        <div class="lbl">最长边不超过</div>
        <PxChips v-model="s.maxSide" :options="sideOpts" :cols="4" />
        <div v-if="s.maxSide < 0" class="rs">
          <input v-model.number="s.custom" type="number" class="field" min="1">
          <span>px</span>
        </div>

        <PxToggle v-model="s.keepSmaller">压完更大时保留原图</PxToggle>
        <p class="hint">重新编码会去掉 EXIF（拍摄地点、相机信息等）。全部在浏览器本地完成，不上传。</p>
      </div>
    </section>

    <ImageWorkbench :b="b" zip-name="compressed.zip" accent="var(--pink)">
      <template #actions="{ it }">
        <button v-if="it.status === 'done'" type="button" class="btn mini go" @click="toConvert(it)">转格式 ↗</button>
      </template>
    </ImageWorkbench>
  </main>
</template>

<style scoped>
.iw {
  height: calc(100dvh - var(--hdr));
  display: grid;
  grid-template-columns: 290px minmax(0, 1fr) minmax(0, 1.25fr);
  gap: 20px;
  padding: 18px 24px 24px 18px;
}
.scroll { overflow: auto; flex: 1; scrollbar-width: thin }
.rs { display: flex; align-items: center; gap: 8px; margin-top: 8px }
.rs .field { width: 120px }
.btn.mini { height: 26px; padding: 0 8px; box-shadow: 2px 2px 0 var(--ink); gap: 6px; font-size: 12px }
.go { background: var(--yellow) }

@media (max-width: 1100px) {
  .iw { height: auto; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) }
  .iw > :deep(.col-r) { grid-column: 1 / -1; height: 70vh }
  .iw > :deep(.col-m) { height: 60vh }
}
@media (max-width: 700px) {
  .iw { grid-template-columns: minmax(0, 1fr); padding: 14px }
}
</style>
