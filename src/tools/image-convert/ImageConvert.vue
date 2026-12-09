<script setup>
import { reactive, ref, computed, watch, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import PxChips from '@/components/PxChips.vue'
import PxIcon from '@/components/PxIcon.vue'
import PxToggle from '@/components/PxToggle.vue'
import ImageWorkbench from '@/components/ImageWorkbench.vue'
import { useImageBatch } from '@/shared/image/useImageBatch.js'
import { FORMATS, fitSize, base64ToBlob, blobToDataUrl, sniff } from '@/shared/image/formats.js'
import { handoff, receive } from '@/shared/handoff.js'

const LS = 'pixelkit.convert.v1'
const route = useRoute(), router = useRouter()
const s = reactive({ fmt: 'png', quality: 85, lossless: false, bg: 'keep', bgColor: '#ffffff', ico: [16, 32, 48, 256], resize: 'none', resizeVal: 50 })
try { Object.assign(s, JSON.parse(localStorage.getItem(LS) || '{}')) } catch { /* ignore */ }
watch(s, () => localStorage.setItem(LS, JSON.stringify(s)), { deep: true })

const OUT = ['png', 'jpeg', 'webp', 'avif', 'gif', 'bmp', 'ico', 'tiff', 'svg']
const fmtOpts = OUT.map(f => ({ value: f, label: FORMATS[f].label }))
const f = computed(() => FORMATS[s.fmt])
const canLossless = computed(() => s.fmt === 'webp' || s.fmt === 'avif')
const showQ = computed(() => f.value.lossy && !(canLossless.value && s.lossless))
const bgOpts = computed(() => [
  { value: 'keep', label: '保留透明' },
  { value: '#ffffff', label: '白' }, { value: '#000000', label: '黑' }, { value: 'custom', label: '自定义' },
])
const icoOpts = [16, 24, 32, 48, 64, 128, 256].map(v => ({ value: v, label: String(v) }))
const sizeOpts = [{ value: 'none', label: '原尺寸' }, { value: 'pct', label: '百分比' }, { value: 'long', label: '最长边' }, { value: 'w', label: '宽度' }, { value: 'h', label: '高度' }]
const FMT_TIP = {
  png: '无损，支持透明，适合截图、图标、线条图',
  jpeg: '有损，体积小，适合照片；透明部分会填充背景色',
  webp: '比 JPG 小 25~35%，支持透明，主流浏览器都能看',
  avif: '目前压得最狠的格式，编码较慢，大图要等几秒',
  gif: '最多 256 色，透明只有全透/不透两档；动图只取第一帧',
  bmp: '不压缩的位图，体积很大，带透明时输出 32 位',
  ico: 'Windows / 网站 favicon 图标，一个文件里装多个尺寸',
  tiff: '印刷 / 扫描常用，未压缩 RGBA',
  svg: '把位图嵌进 SVG 外壳（不是矢量化描边）',
}

function bgValue() {
  if (s.bg === 'keep') return f.value.alpha ? null : '#ffffff'
  return s.bg === 'custom' ? s.bgColor : s.bg
}
function optsFor(it) {
  return {
    fmt: s.fmt, quality: s.quality, lossless: canLossless.value && s.lossless, bg: bgValue(), icoSizes: s.ico,
    size: s.fmt === 'ico' ? null : fitSize(it.width, it.height, s.resize, s.resizeVal),
  }
}
const b = useImageBatch(optsFor, () => JSON.stringify(s))

// Base64 导入
const b64 = ref(''), b64Open = ref(false), b64Err = ref('')
async function importB64() {
  b64Err.value = ''
  try {
    const blob = base64ToBlob(b64.value)
    const fmt = sniff(new Uint8Array(await blob.slice(0, 512).arrayBuffer()))
    if (!fmt) throw new Error()
    b.add([new File([blob], `base64.${FORMATS[fmt].ext}`, { type: FORMATS[fmt].mime })])
    b64.value = ''
  } catch { b64Err.value = '不是有效的图片 Base64（支持 data:image/...;base64, 开头或纯 Base64）' }
}

// 复制结果
const note = ref('')
function flash(t) { note.value = t; setTimeout(() => { note.value = '' }, 2000) }
async function copyB64(it, raw) {
  try {
    const u = await blobToDataUrl(it.out.blob)
    await navigator.clipboard.writeText(raw ? u.slice(u.indexOf(',') + 1) : u)
    flash(raw ? '已复制纯 Base64' : '已复制 Data URL')
  } catch { flash('复制失败') }
}
function toCompress(it) {
  handoff(router, 'image-compress', [new File([it.out.blob], b.fileName(it), { type: it.out.blob.type })])
}

onMounted(() => {
  if (route.query.from === 'handoff') {
    const d = receive('image-convert')
    if (Array.isArray(d)) b.add(d)
    router.replace({ query: {} })
  }
})
</script>

<template>
  <main class="iw">
    <section class="box col-l">
      <div class="box-h"><span class="title"><span class="en">OUTPUT</span>输出设置</span><span class="dots"><i /><i /><i /></span></div>
      <div class="box-b scroll">
        <div class="lbl">输出格式</div>
        <PxChips v-model="s.fmt" :options="fmtOpts" :cols="3" />
        <p class="hint">{{ FMT_TIP[s.fmt] }}</p>

        <template v-if="f.lossy">
          <PxToggle v-if="canLossless" v-model="s.lossless">无损模式</PxToggle>
          <template v-if="showQ">
            <div class="lbl">质量 <small class="en">{{ s.quality }}</small></div>
            <input v-model.number="s.quality" type="range" min="1" max="100">
          </template>
        </template>

        <template v-if="s.fmt === 'ico'">
          <div class="lbl">图标尺寸 <small>可多选</small></div>
          <PxChips v-model="s.ico" :options="icoOpts" multiple :cols="4" />
        </template>

        <div class="lbl">透明区域</div>
        <PxChips v-model="s.bg" :options="bgOpts" :cols="4" />
        <p v-if="!f.alpha && s.bg === 'keep'" class="hint">{{ f.label }} 不支持透明，透明部分会填成白色。</p>
        <div v-if="s.bg === 'custom'" class="color"><input v-model="s.bgColor" type="color"><span class="en">{{ s.bgColor }}</span></div>

        <template v-if="s.fmt !== 'ico'">
          <div class="lbl">尺寸</div>
          <PxChips v-model="s.resize" :options="sizeOpts" :cols="5" />
          <div v-if="s.resize !== 'none'" class="rs">
            <input v-model.number="s.resizeVal" type="number" class="field" min="1" :max="s.resize === 'pct' ? 100 : 20000">
            <span>{{ s.resize === 'pct' ? '%' : 'px' }}</span>
          </div>
          <p class="hint">只缩小不放大，保持宽高比。</p>
        </template>

        <p class="hint">转换在浏览器本地完成，JPG/WebP/AVIF 使用 mozjpeg、libwebp、libavif 编码。</p>
      </div>
    </section>

    <ImageWorkbench :b="b" zip-name="converted.zip" accent="var(--blue)">
      <template #list-top>
        <div class="b64" :class="{ open: b64Open }">
          <button type="button" class="b64-h" @click="b64Open = !b64Open">
            <span>{{ b64Open ? '▼' : '▶' }} 从 Base64 / Data URL 导入</span>
          </button>
          <template v-if="b64Open">
            <textarea v-model="b64" class="field" spellcheck="false" placeholder="粘贴 data:image/png;base64,... 或纯 Base64" />
            <div class="b64-a">
              <span v-if="b64Err" class="e">{{ b64Err }}</span>
              <button type="button" class="btn mini" :disabled="!b64.trim()" @click="importB64">导入</button>
            </div>
          </template>
        </div>
      </template>
      <template #actions="{ it }">
        <template v-if="it.status === 'done'">
          <button type="button" class="btn mini" @click="copyB64(it, false)"><PxIcon name="copy" :size="10" />Data URL</button>
          <button type="button" class="btn mini" @click="copyB64(it, true)">纯 Base64</button>
          <button type="button" class="btn mini go" @click="toCompress(it)">再压缩 ↗</button>
        </template>
        <span v-if="note" class="note">{{ note }}</span>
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
.color { display: flex; align-items: center; gap: 10px; margin-top: 8px }
.color input { width: 44px; height: 28px; border: var(--bd2); padding: 0; background: none; cursor: pointer }
.rs { display: flex; align-items: center; gap: 8px; margin-top: 8px }
.rs .field { width: 120px }
.btn.mini { height: 26px; padding: 0 8px; box-shadow: 2px 2px 0 var(--ink); gap: 6px; font-size: 12px }
.btn.mini:disabled { opacity: .4; cursor: default }
.go { background: var(--yellow) }
.note { background: var(--ink); color: var(--yellow); padding: 2px 8px; font-size: 12px }
.b64 { border-bottom: var(--bd2); flex: none }
.b64-h { width: 100%; text-align: left; border: 0; background: none; padding: 6px 10px; cursor: pointer; font-size: 12px }
.b64-h:hover { background: #fffbe8 }
.b64 textarea { display: block; width: calc(100% - 20px); margin: 0 10px; height: 70px; resize: vertical; font: 11px/1.4 ui-monospace, Menlo, Consolas, monospace; word-break: break-all }
.b64-a { display: flex; align-items: center; gap: 8px; justify-content: flex-end; padding: 8px 10px }
.b64-a .e { flex: 1; font-size: 12px; background: var(--orange); padding: 2px 6px }

@media (max-width: 1100px) {
  .iw { height: auto; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) }
  .iw > :deep(.col-r) { grid-column: 1 / -1; height: 70vh }
  .iw > :deep(.col-m) { height: 60vh }
}
@media (max-width: 700px) {
  .iw { grid-template-columns: minmax(0, 1fr); padding: 14px }
}
</style>
