<script setup>
import { tools } from './tools/registry.js'
import PxIcon from './components/PxIcon.vue'
</script>

<template>
  <header class="hdr">
    <router-link to="/" class="brand">
      <span class="logo" aria-hidden="true"><i /><i /><i /><i /></span>
      <span class="en name">PIXEL·KIT</span>
      <span class="zh">像素工具箱</span>
    </router-link>
    <nav class="nav">
      <router-link to="/" class="btn" exact-active-class="on"><PxIcon name="home" :size="14" />首页</router-link>
      <router-link v-for="t in tools" :key="t.id" :to="'/' + t.id" class="btn" active-class="on">
        <PxIcon :name="t.icon" :size="14" />{{ t.name }}
      </router-link>
    </nav>
    <div v-if="$route.meta.network" class="local net"><i />请求直接从浏览器发往目标地址</div>
    <div v-else class="local"><i />100% 本地计算 · 不上传任何数据</div>
  </header>
  <router-view />
</template>

<style scoped>
.hdr {
  height: var(--hdr);
  display: flex;
  align-items: center;
  gap: 18px;
  padding: 0 18px;
  background: var(--white);
  border-bottom: var(--bd);
  position: relative;
  z-index: 2;
}
.brand { display: flex; align-items: center; gap: 10px; text-decoration: none; flex: none }
.logo { display: grid; grid-template-columns: 12px 12px; gap: 2px; padding: 3px; background: var(--ink); box-shadow: var(--sh-s) }
.logo i { width: 12px; height: 12px; background: var(--yellow) }
.logo i:nth-child(2) { background: var(--pink) }
.logo i:nth-child(3) { background: var(--blue) }
.logo i:nth-child(4) { background: var(--green) }
.name { font-size: 14px }
.zh { font-size: 12px; padding: 2px 6px; background: var(--ink); color: var(--yellow) }
.nav { display: flex; gap: 10px; overflow-x: auto; padding: 4px 6px 7px 2px }
.nav .on { background: var(--ink); color: var(--yellow); transform: translate(3px, 3px); box-shadow: 0 0 0 var(--ink) }
.local { margin-left: auto; display: flex; align-items: center; gap: 8px; white-space: nowrap }
.local i { width: 10px; height: 10px; background: var(--green); border: var(--bd2); animation: blink 1.2s steps(2) infinite }
.local.net i { background: var(--blue) }
@keyframes blink { 50% { background: var(--white) } }
@media (max-width: 860px) {
  .local, .zh { display: none }
}
</style>
