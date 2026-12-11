<script setup>
import { tools } from '../tools/registry.js'
import PxIcon from '../components/PxIcon.vue'
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import XmasTree from '../components/festival/XmasTree.vue'
import NewYear from '../components/festival/NewYear.vue'
import SpringFestival from '../components/festival/SpringFestival.vue'
import { festivalOf } from '../components/festival/festival.js'

// 节日装饰按日期自动出现：圣诞 12/1–12/28、元旦 12/29–1/3、春节 小年–元宵（规则见 festival.js）
// 想提前看效果：#/?fest=xmas / newyear / spring
const route = useRoute()
const fest = computed(() => festivalOf(new Date(), String(route.query.fest || '')))

// 飘落的小方块：圣诞是雪花，元旦是金色亮片，春节是红金纸屑
const PARTICLES = {
  xmas: [['#fff', '#8fb3e6']],
  newyear: [['#ffd23f', '#c98a00'], ['#fff3b0', '#c98a00']],
  spring: [['#e63946', '#9d0208'], ['#ffd23f', '#c98a00']],
}
let seed = 3
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }
const drops = Array.from({ length: 18 }, () => ({
  left: (rnd() * 100).toFixed(1) + '%', size: rnd() < .3 ? 6 : 4, pick: rnd(),
  dur: (7 + rnd() * 7).toFixed(1) + 's', delay: (-rnd() * 14).toFixed(1) + 's', drift: Math.round(rnd() * 30 - 15) + 'px',
}))
const particles = computed(() => {
  const pal = fest.value && PARTICLES[fest.value.id]
  if (!pal) return []
  return drops.map(f => { const [bg, bd] = pal[Math.floor(f.pick * pal.length)]; return { ...f, bg, bd } })
})
</script>

<template>
  <main class="home">
    <section class="hero box" :class="fest && 'fest-' + fest.id">
      <div class="box-h"><span class="title"><span class="en">README.TXT</span></span><span class="dots"><i /><i /><i /></span></div>
      <div class="hero-b">
        <div class="hero-t">
          <h1><span class="en">PIXEL·KIT</span> 像素工具箱</h1>
          <p>一组给开发 / 测试 / 设计用的小工具。纯静态网页，所有计算都在你自己的浏览器里完成，生成的文件不会离开你的电脑（cURL 调试台只会把请求发往你填写的地址）。</p>
          <p v-if="fest?.id === 'xmas'" class="greet en">MERRY CHRISTMAS <span class="zh">圣诞快乐</span></p>
          <p v-else-if="fest?.id === 'newyear'" class="greet en">HAPPY NEW YEAR {{ fest.year }} <span class="zh">元旦快乐</span></p>
          <p v-else-if="fest?.id === 'spring'" class="greet"><span class="zh">新春快乐 · {{ fest.zodiac }}年大吉</span> <span class="en">{{ fest.year }}</span></p>
        </div>
        <div v-if="fest" class="deco" :class="fest.id">
          <XmasTree v-if="fest.id === 'xmas'" />
          <NewYear v-else-if="fest.id === 'newyear'" :year="fest.year" />
          <SpringFestival v-else-if="fest.id === 'spring'" :zodiac="fest.zodiac" />
        </div>
        <div v-if="particles.length" class="snow keep-motion" aria-hidden="true">
          <i v-for="(f, i) in particles" :key="i" :style="{ left: f.left, width: f.size + 'px', height: f.size + 'px', background: f.bg, borderColor: f.bd, animationDuration: f.dur, animationDelay: f.delay, '--drift': f.drift }" />
        </div>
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
.hero-b { padding: 22px 24px 26px; position: relative; overflow: hidden; display: flex; align-items: center; gap: 24px }
.hero-t { flex: 1; position: relative; z-index: 1 }
.fest-xmas .hero-b { background: linear-gradient(#fff 0 60%, #eef6ff) }
.fest-newyear .hero-b { background: linear-gradient(#fff 0 55%, #eef0ff) }
.fest-spring .hero-b { background: linear-gradient(#fff 0 55%, #fff1e0) }
.deco { width: 210px; margin: -8px 8px -6px 0; flex: none; position: relative; z-index: 1 }
.deco.newyear, .deco.spring { width: 260px; margin: 0 8px 0 0 }
.greet { display: inline-flex; align-items: center; gap: 10px; margin-top: 14px !important; font-size: 11px; background: #c1121f; color: #fff; padding: 6px 10px; border: var(--bd2); box-shadow: var(--sh-s) }
.greet .zh { font-family: var(--px); font-size: 12px; color: var(--yellow) }
.fest-newyear .greet { background: #141b3d; color: var(--yellow) }
.fest-newyear .greet .zh { color: #fff }
.fest-spring .greet { background: #e63946 }
.fest-spring .greet .zh { font-size: 14px }
.fest-spring .greet .en { font-size: 10px; color: #fff3b0 }
.snow { position: absolute; inset: 0; pointer-events: none }
.snow i { position: absolute; top: -10px; border: 2px solid; animation: fall linear infinite }
@keyframes fall {
  from { top: -10px; transform: translateX(0) }
  to { top: 100%; transform: translateX(var(--drift)) }
}
@media (max-width: 640px) {
  .hero-b { flex-direction: column-reverse; align-items: stretch; gap: 14px; padding: 18px 16px 20px }
  .deco { width: 150px; margin: 0; align-self: center }
  .deco.newyear, .deco.spring { width: 100%; max-width: 300px }
  h1 { font-size: 20px }
  h1 .en { font-size: 18px }
}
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
