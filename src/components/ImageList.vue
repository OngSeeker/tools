<script setup>
// 图片处理列表：缩略图 / 原始 → 结果大小 / 状态
import PxIcon from './PxIcon.vue'
import { FORMATS, FMT_COLOR } from '@/shared/image/formats.js'
import { fmtBytes } from '@/shared/bytes.js'
import { pctText } from '@/shared/image/useImageBatch.js'

defineProps({ items: { type: Array, required: true }, selId: { type: Number, default: null } })
defineEmits(['select', 'remove', 'download'])
const tag = f => ({ background: FMT_COLOR[f] || 'var(--white)' })
</script>

<template>
  <ul class="list">
    <li v-for="it in items" :key="it.id" :class="{ on: it.id === selId, err: it.status === 'err' }" @click="$emit('select', it.id)">
      <div class="th"><img v-if="it.url" :src="it.url" alt="" loading="lazy"></div>
      <div class="info">
        <div class="name" :title="it.name">{{ it.name }}</div>
        <div class="row">
          <span v-if="it.fmt" class="tag" :style="tag(it.fmt)">{{ FORMATS[it.fmt].label }}</span>
          <span v-if="it.width" class="dim">{{ it.width }}×{{ it.height }}</span>
          <span>{{ fmtBytes(it.size) }}</span>
          <template v-if="it.status === 'done'">
            <span class="arr">→</span>
            <span class="tag" :style="tag(it.out.fmt)">{{ FORMATS[it.out.fmt].label }}</span>
            <span v-if="it.out.width !== it.width || it.out.height !== it.height" class="dim">{{ it.out.width }}×{{ it.out.height }}</span>
            <b>{{ fmtBytes(it.out.size) }}</b>
            <span class="pct" :class="{ up: it.out.size > it.size }">{{ pctText(it.size, it.out.size) }}</span>
          </template>
        </div>
        <div v-if="it.status === 'err'" class="msg">{{ it.err }}</div>
        <div v-else-if="it.status === 'done' && (it.out.kept || it.out.over)" class="msg soft">
          {{ it.out.kept ? '压缩后反而更大，已保留原图' : '最低质量也达不到目标大小' }}
        </div>
      </div>
      <div class="st">
        <span v-if="it.status === 'load' || it.status === 'ready'" class="busy">读取</span>
        <span v-else-if="it.status === 'busy'" class="busy">处理中</span>
        <button v-else-if="it.status === 'done'" type="button" class="btn mini icon" title="下载" @click.stop="$emit('download', it)"><PxIcon name="download" :size="12" /></button>
        <button type="button" class="btn mini icon" title="移除" @click.stop="$emit('remove', it)"><PxIcon name="trash" :size="12" /></button>
      </div>
    </li>
  </ul>
</template>

<style scoped>
.list { list-style: none; margin: 0; padding: 0 }
li { display: flex; align-items: center; gap: 10px; padding: 8px 10px; border-bottom: var(--bd2); cursor: pointer; background: var(--white) }
li:hover { background: #fffbe8 }
li.on { background: #fff3b0; box-shadow: inset 4px 0 0 var(--ink) }
li.err .th { opacity: .5 }
.th { width: 46px; height: 46px; flex: none; border: var(--bd2); display: grid; place-items: center; overflow: hidden; background: conic-gradient(#e8e4d6 25%, #fff 0 50%, #e8e4d6 0 75%, #fff 0) 0 0 / 10px 10px }
.th img { max-width: 100%; max-height: 100%; display: block }
.info { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px }
.name { white-space: nowrap; overflow: hidden; text-overflow: ellipsis }
.row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; font-size: 12px; color: var(--muted) }
.row b { color: var(--ink); font-weight: 400 }
.dim { font-family: var(--px-en); font-size: 8px }
.arr { color: var(--ink) }
.pct { background: var(--green); color: var(--ink); padding: 1px 5px; border: 2px solid var(--ink); font-family: var(--px-en); font-size: 8px }
.pct.up { background: var(--orange) }
.msg { font-size: 12px; background: var(--orange); padding: 2px 6px; align-self: flex-start }
.msg.soft { background: #fff3b0 }
.st { display: flex; gap: 6px; align-items: center; flex: none }
.busy { font-size: 12px; padding: 2px 6px; background: var(--ink); color: var(--yellow); animation: blink 1s steps(2) infinite }
@keyframes blink { 50% { opacity: .5 } }
.btn.mini { height: 26px; padding: 0 8px; box-shadow: 2px 2px 0 var(--ink); font-size: 12px }
.btn.mini.icon { width: 26px; padding: 0 }
</style>
