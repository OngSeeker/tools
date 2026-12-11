<script setup>
// 元旦：像素烟花一朵朵升起炸开，下方是带硬阴影的像素数字年份（和圣诞树一样不加底色边框）
import { computed } from 'vue'

const props = defineProps({ year: { type: Number, required: true } })
const W = 40, H = 30

// 3×5 像素数字
const DIGITS = {
  0: ['###', '#.#', '#.#', '#.#', '###'], 1: ['.#.', '##.', '.#.', '.#.', '###'], 2: ['###', '..#', '###', '#..', '###'],
  3: ['###', '..#', '###', '..#', '###'], 4: ['#.#', '#.#', '###', '..#', '..#'], 5: ['###', '#..', '###', '..#', '###'],
  6: ['###', '#..', '###', '#.#', '###'], 7: ['###', '..#', '.#.', '.#.', '.#.'], 8: ['###', '#.#', '###', '#.#', '###'],
  9: ['###', '#.#', '###', '..#', '###'],
}
const digits = computed(() => {
  const s = String(props.year), scale = 2, gap = 1
  const width = s.length * 3 * scale + (s.length - 1) * gap * scale
  const x0 = Math.round((W - width) / 2), y0 = H - 5 * scale - 2
  const out = []
  ;[...s].forEach((ch, i) => DIGITS[ch].forEach((row, y) => [...row].forEach((c, x) => {
    if (c === '#') out.push({ x: x0 + (i * 4) * scale + x * scale, y: y0 + y * scale, s: scale })
  })))
  return out
})

// 烟花：每朵 = 一道升空的拖尾 + 两圈向外炸开的火花
const COLORS = ['#ff8c42', '#ff6fb5', '#5b8cff', '#2bb67a', '#e63946', '#a98bff', '#f2b705']
const BURSTS = [
  { x: 9, y: 8, r: 6, c: 0, d: 0 }, { x: 30, y: 6, r: 7, c: 1, d: 0.9 }, { x: 20, y: 10, r: 5, c: 2, d: 1.8 },
  { x: 34, y: 13, r: 4, c: 3, d: 2.6 }, { x: 6, y: 14, r: 4, c: 4, d: 3.3 },
].map(b => {
  const sparks = []
  for (const [n, k] of [[12, 1], [8, 0.55]]) {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + (k < 1 ? 0.3 : 0)
      sparks.push({ x: Math.round(Math.cos(a) * b.r * k), y: Math.round(Math.sin(a) * b.r * k), c: COLORS[(b.c + (k < 1 ? 2 : 0)) % COLORS.length] })
    }
  }
  return { ...b, color: COLORS[b.c], sparks, rise: H - 4 - b.y }
})
// 闪烁的小星星
const STARS = [[3, 3], [14, 2], [24, 4], [37, 2], [17, 16], [2, 21], [38, 20], [27, 15]]
</script>

<template>
  <svg class="ny keep-motion" :viewBox="`0 0 ${W} ${H}`" shape-rendering="crispEdges" role="img" :aria-label="`${year} 新年烟花`">
    <rect v-for="([x, y], i) in STARS" :key="'s' + i" class="star" :x="x" :y="y" width="1" height="1" :style="{ animationDelay: `-${i * 0.37}s` }" />
    <g v-for="(b, i) in BURSTS" :key="i" :transform="`translate(${b.x} ${b.y})`">
      <g>
        <rect class="trail" x="0" y="0" width="1" height="2" :fill="b.color" :style="{ '--rise': b.rise + 'px', animationDelay: `${b.d}s` }" />
        <g class="burst" :style="{ animationDelay: `${b.d}s` }">
          <rect v-for="(s, j) in b.sparks" :key="j" :x="s.x" :y="s.y" width="1" height="1" :fill="s.c" />
          <rect x="0" y="0" width="1" height="1" fill="#ffd23f" />
        </g>
      </g>
    </g>
    <rect v-for="(p, i) in digits" :key="'k' + i" :x="p.x + .6" :y="p.y + .6" :width="p.s" :height="p.s" fill="var(--ink)" />
    <rect v-for="(p, i) in digits" :key="'d' + i" class="digit" :x="p.x" :y="p.y" :width="p.s" :height="p.s" />
  </svg>
</template>

<style scoped>
.ny { display: block; width: 100%; height: auto; overflow: visible }
.star { fill: #f2b705; animation: blink 2.2s steps(1) infinite }
.digit { fill: var(--yellow); animation: glow 1.4s steps(1) infinite }
/* 一个周期 4 秒：前 0.8 秒拖尾升空，然后炸开、放大、变淡 */
.trail { animation: rise 4s linear infinite both; opacity: 0 }
.burst { transform-box: fill-box; transform-origin: 50% 50%; animation: burst 4s ease-out infinite both; opacity: 0; transform: scale(0) }
@keyframes rise {
  0% { opacity: 1; transform: translateY(var(--rise)) }
  19% { opacity: 1; transform: translateY(0) }
  20%, 100% { opacity: 0; transform: translateY(0) }
}
@keyframes burst {
  0%, 19% { opacity: 0; transform: scale(0) }
  20% { opacity: 1; transform: scale(.3) }
  45% { opacity: 1; transform: scale(1) }
  75% { opacity: .5; transform: scale(1.15) translateY(1px) }
  90%, 100% { opacity: 0; transform: scale(1.2) translateY(2px) }
}
@keyframes blink { 0%, 100% { opacity: 1 } 50% { opacity: .2 } }
@keyframes glow { 0%, 100% { fill: var(--yellow) } 50% { fill: #ffe98a } }
</style>
