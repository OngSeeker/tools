<script setup>
import PxIcon from '@/components/PxIcon.vue'
import { MODEL_PAGES } from './catalog.js'
</script>

<template>
  <main class="hub">
    <section class="intro box">
      <div class="box-h" style="background: var(--purple)">
        <span class="title"><span class="en">TINY MODELS</span>小模型合集</span>
        <span class="dots"><i /><i /><i /></span>
      </div>
      <p>
        这些模型都小到可以直接在浏览器里跑：第一次打开某个模型时下载一次，之后从浏览器缓存读取，断网也能用。
        图片、文字都只在你的电脑上计算，不会上传。
      </p>
    </section>

    <section class="grid">
      <router-link v-for="m in MODEL_PAGES" :key="m.id" :to="'/models/' + m.id" class="card box" :style="{ '--c': m.color }">
        <div class="top">
          <span class="ico"><PxIcon :name="m.icon" :size="36" /></span>
          <span class="en tag">{{ m.en }}</span>
        </div>
        <h2>{{ m.name }}</h2>
        <p>{{ m.desc }}</p>
        <dl>
          <dt>模型</dt><dd>{{ m.model }}</dd>
          <dt>体积</dt><dd>{{ m.size }}</dd>
          <dt>语言</dt><dd>{{ m.lang }}</dd>
          <dt>协议</dt><dd>{{ m.license }}</dd>
        </dl>
        <span class="go en">OPEN <PxIcon name="arrow" :size="12" /></span>
      </router-link>

      <div class="card soon">
        <span class="ico"><PxIcon name="plus" :size="28" /></span>
        <h2>更多模型</h2>
        <p>语音合成等小模型陆续加入</p>
      </div>
    </section>
  </main>
</template>

<style scoped>
.hub { max-width: 1180px; margin: 0 auto; padding: 28px 20px 48px; display: flex; flex-direction: column; gap: 28px }
.intro p { margin: 0; padding: 14px 18px; max-width: 80ch }
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 26px }
.card { text-decoration: none; padding: 18px; gap: 10px; background: var(--c); transition: transform .08s, box-shadow .08s }
.card:hover { transform: translate(-3px, -3px); box-shadow: 9px 9px 0 var(--ink) }
.card:active { transform: translate(6px, 6px); box-shadow: 0 0 0 var(--ink) }
.top { display: flex; align-items: flex-start; justify-content: space-between }
.ico { display: inline-flex; padding: 8px; background: var(--white); border: var(--bd2); box-shadow: var(--sh-s) }
.tag { font-size: 8px; background: var(--ink); color: var(--white); padding: 4px 6px }
h2 { font-size: 22px; font-weight: 400; margin: 4px 0 0; line-height: 1.2 }
.card p { margin: 0 }
dl { display: grid; grid-template-columns: auto 1fr; margin: 4px 0 0; background: var(--white); border: var(--bd2) }
dt, dd { margin: 0; padding: 4px 8px; border-bottom: 1px dashed #c9c4b3 }
dt { color: var(--muted); border-right: 1px dashed #c9c4b3 }
dt:nth-last-child(2), dd:last-child { border-bottom: 0 }
.go { margin-top: auto; align-self: flex-end; display: inline-flex; align-items: center; gap: 8px; font-size: 10px; background: var(--ink); color: var(--white); padding: 7px 10px }
.soon { border: 3px dashed var(--ink); background: rgba(255, 255, 255, .5); display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; min-height: 240px; color: var(--muted) }
.soon .ico { box-shadow: none; border-style: dashed; color: var(--muted) }
.soon h2 { color: var(--ink) }
</style>
