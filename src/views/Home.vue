<script setup>
import { tools } from '../tools/registry.js'
import PxIcon from '../components/PxIcon.vue'
</script>

<template>
  <main class="home">
    <section class="hero box">
      <div class="box-h"><span class="title"><span class="en">README.TXT</span></span><span class="dots"><i /><i /><i /></span></div>
      <div class="hero-b">
        <h1><span class="en">PIXEL·KIT</span> 像素工具箱</h1>
        <p>一组给开发 / 测试 / 设计用的小工具。纯静态网页，所有计算都在你自己的浏览器里完成，生成的文件不会离开你的电脑（cURL 调试台只会把请求发往你填写的地址）。</p>
      </div>
    </section>

    <section class="grid">
      <router-link v-for="t in tools" :key="t.id" :to="'/' + t.id" class="card box" :style="{ '--c': t.color }">
        <div class="card-top">
          <span class="ico"><PxIcon :name="t.icon" :size="40" /></span>
          <span class="en small">{{ t.en }}</span>
        </div>
        <h2>{{ t.name }}</h2>
        <p>{{ t.desc }}</p>
        <div class="tags"><span v-for="g in t.tags" :key="g" class="tag">{{ g }}</span></div>
        <span class="go en">OPEN <PxIcon name="arrow" :size="12" /></span>
      </router-link>

      <div class="card soon">
        <span class="ico"><PxIcon name="plus" :size="32" /></span>
        <h2>更多工具</h2>
        <p>即将上线 · 敬请期待</p>
      </div>
    </section>
  </main>
</template>

<style scoped>
.home { max-width: 1180px; margin: 0 auto; padding: 32px 20px 48px; display: flex; flex-direction: column; gap: 32px }
.hero-b { padding: 22px 24px 26px }
h1 { font-size: 24px; font-weight: 400; margin: 0 0 12px; line-height: 1.3 }
h1 .en { font-size: 22px; background: var(--yellow); padding: 2px 8px; border: var(--bd2); margin-right: 6px }
.hero-b p { margin: 0; max-width: 64ch; font-size: 12px }
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 26px }
.card { text-decoration: none; padding: 18px; gap: 10px; background: var(--c, var(--white)); transition: transform .08s, box-shadow .08s }
.card:hover { transform: translate(-3px, -3px); box-shadow: 9px 9px 0 var(--ink) }
.card:active { transform: translate(6px, 6px); box-shadow: 0 0 0 var(--ink) }
.card-top { display: flex; align-items: flex-start; justify-content: space-between }
.ico { display: inline-flex; padding: 8px; background: var(--white); border: var(--bd2); box-shadow: var(--sh-s) }
.small { font-size: 8px; background: var(--ink); color: var(--white); padding: 4px 6px }
h2 { font-size: 24px; font-weight: 400; margin: 6px 0 0; line-height: 1.2 }
.card p { margin: 0; font-size: 12px }
.tags { display: flex; flex-wrap: wrap; gap: 5px }
.go { margin-top: 4px; align-self: flex-end; display: inline-flex; align-items: center; gap: 8px; font-size: 10px; background: var(--ink); color: var(--white); padding: 7px 10px }
.soon { border: 3px dashed var(--ink); background: rgba(255, 255, 255, .5); display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; min-height: 220px; padding: 18px; color: var(--muted) }
.soon .ico { box-shadow: none; border-style: dashed; color: var(--muted) }
.soon h2 { color: var(--ink) }
</style>
