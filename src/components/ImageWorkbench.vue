<script setup>
// 图片工具的中栏 + 右栏：拖放区、文件列表、汇总、前后对比、结果信息与操作
import { computed } from 'vue'
import PxIcon from './PxIcon.vue'
import ImageDrop from './ImageDrop.vue'
import ImageList from './ImageList.vue'
import ImageCompare from './ImageCompare.vue'
import { FORMATS } from '@/shared/image/formats.js'
import { fmtBytes } from '@/shared/bytes.js'
import { pctText } from '@/shared/image/useImageBatch.js'

const props = defineProps({
  b: { type: Object, required: true }, // useImageBatch() 的返回值
  zipName: { type: String, default: 'images.zip' },
  accent: { type: String, default: 'var(--blue)' },
})
const it = computed(() => props.b.selected.value)
const rows = computed(() => {
  const i = it.value
  if (!i?.width) return []
  const o = i.status === 'done' ? i.out : null
  return [
    ['格式', FORMATS[i.fmt].label, o ? FORMATS[o.fmt].label : '…'],
    ['尺寸', `${i.width}×${i.height}`, o ? `${o.width}×${o.height}` : '…'],
    ['大小', fmtBytes(i.size), o ? `${fmtBytes(o.size)}（${pctText(i.size, o.size)}）` : '…'],
  ]
})
</script>

<template>
  <!-- 中：文件列表 -->
  <section class="box col-m">
    <div class="box-h" :style="{ background: accent }">
      <span class="title"><span class="en">FILES</span>图片列表</span>
      <span v-if="b.items.value.length" class="cnt">{{ b.items.value.length }} 张{{ b.busy.value ? ` · 处理中 ${b.busy.value}` : '' }}</span>
      <button v-if="b.items.value.length" type="button" class="btn mini clr" @click="b.clear()"><PxIcon name="trash" :size="10" />清空</button>
    </div>
    <div class="drop-w"><ImageDrop :compact="b.items.value.length > 0" @files="b.add" /></div>
    <slot name="list-top" />
    <div class="sc">
      <ImageList :items="b.items.value" :sel-id="b.selId.value" @select="id => (b.selId.value = id)" @remove="b.remove" @download="b.download" />
      <p v-if="!b.items.value.length" class="empty-t">还没有图片。处理全部在你的浏览器里完成，图片不会上传。</p>
    </div>
    <div v-if="b.done.value.length" class="sum">
      <div class="nums">
        <span>{{ fmtBytes(b.total.value.before) }} → <b>{{ fmtBytes(b.total.value.after) }}</b></span>
        <span class="pct" :class="{ up: b.total.value.after > b.total.value.before }">{{ pctText(b.total.value.before, b.total.value.after) }}</span>
      </div>
      <button type="button" class="btn dl" :disabled="b.busy.value > 0" @click="b.downloadAll(zipName)">
        <PxIcon name="download" :size="12" />{{ b.done.value.length > 1 ? `打包下载 ${b.done.value.length} 张 ZIP` : '下载' }}
      </button>
    </div>
  </section>

  <!-- 右：预览对比 -->
  <section class="box col-r">
    <div class="box-h" style="background: var(--green)">
      <span class="title"><span class="en">PREVIEW</span>对比预览</span>
      <span v-if="it" class="fname" :title="it.name">{{ it.name }}</span>
    </div>
    <template v-if="it?.url">
      <ImageCompare
        :before="it.url" :after="it.status === 'done' ? it.out.url : ''" :w="it.width" :h="it.height"
        :before-label="`原图 ${fmtBytes(it.size)}`"
        :after-label="it.status === 'done' ? `结果 ${fmtBytes(it.out.size)}` : ''"
      />
      <div class="meta">
        <table>
          <tr><th /><th>原图</th><th>结果</th></tr>
          <tr v-for="[k, a, c] in rows" :key="k"><td>{{ k }}</td><td>{{ a }}</td><td>{{ c }}</td></tr>
        </table>
        <div v-if="it.status === 'err'" class="err">{{ it.err }}</div>
        <div class="acts">
          <button type="button" class="btn mini" :disabled="it.status !== 'done'" @click="b.download(it)"><PxIcon name="download" :size="10" />下载</button>
          <slot name="actions" :it="it" />
          <span v-if="it.status === 'done'" class="ms">{{ it.out.quality != null ? `质量 ${it.out.quality} · ` : '' }}{{ it.out.ms }} ms</span>
        </div>
      </div>
    </template>
    <div v-else class="empty">
      <PxIcon name="image" :size="56" />
      <p>{{ it?.status === 'err' ? it.err : '选中左边的图片，在这里拖动分割线对比效果' }}</p>
    </div>
  </section>
</template>

<style scoped>
.col-m .box-h { gap: 8px }
.cnt { font-size: 12px }
.clr { margin-left: auto }
.btn.mini { height: 26px; padding: 0 8px; box-shadow: 2px 2px 0 var(--ink); gap: 6px; font-size: 12px }
.btn:disabled { opacity: .4; cursor: default }
.drop-w { padding: 10px; border-bottom: var(--bd2); flex: none }
.sc { flex: 1; min-height: 0; overflow: auto; scrollbar-width: thin }
.empty-t { color: var(--muted); font-size: 12px; padding: 14px; margin: 0; text-align: center }
.sum { display: flex; align-items: center; gap: 10px; padding: 10px; border-top: var(--bd); flex: none; background: #fffdf5; flex-wrap: wrap }
.nums { flex: 1; display: flex; align-items: center; gap: 8px; white-space: nowrap }
.nums b { font-weight: 400; background: var(--yellow); padding: 0 4px }
.pct { background: var(--green); padding: 1px 6px; border: var(--bd2); font-family: var(--px-en); font-size: 9px }
.pct.up { background: var(--orange) }
.dl { background: var(--pink) }

.col-r .box-h { min-width: 0 }
.fname { margin-left: auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px }
.meta { border-top: var(--bd); padding: 8px 12px; flex: none; display: flex; flex-direction: column; gap: 8px }
table { border-collapse: collapse; font-size: 12px; width: 100% }
th, td { text-align: left; padding: 2px 8px 2px 0; font-weight: 400 }
th { color: var(--muted) }
td:first-child { color: var(--muted); width: 40px }
.err { background: var(--orange); padding: 4px 8px; font-size: 12px }
.acts { display: flex; gap: 8px; align-items: center; flex-wrap: wrap }
.ms { margin-left: auto; color: var(--muted); font-size: 12px }
.empty { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; color: var(--muted); text-align: center; padding: 20px }
.empty p { margin: 0 }
</style>
