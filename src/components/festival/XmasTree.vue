<script setup>
// 像素圣诞树：SVG 方块拼成，彩灯和星星用 CSS 动画闪烁
// 不跟随系统「减少动态效果」：Windows 关了动画效果也会触发它，那样树就不会闪了
const W = 23, CX = 11

// 树冠分三层，每层 [起始行, 行数, 顶部半宽]，每往下一行半宽 +1
const TIERS = [[4, 5, 0], [8, 6, 2], [13, 7, 4]]
const STAR = ['...Y...', '.YYYYY.', '..YYY..', '..Y.Y..'] // 4 行，居中放在顶部

// 固定种子的伪随机，保证每次刷新树长得一样
let seed = 7
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }

const leaves = [], shade = [], lights = [], balls = []
const rowHalf = {}
for (const [y0, n, h0] of TIERS) {
  for (let i = 0; i < n; i++) {
    const y = y0 + i, h = h0 + i
    rowHalf[y] = h
    for (let x = CX - h; x <= CX + h; x++) {
      // 每层右侧和底边颜色深一点，做出体积感
      ;(x > CX + h - 2 || i === n - 1 ? shade : leaves).push([x, y])
    }
  }
}

// 两条斜着绕树的彩灯串，灯泡隔一格放一个
const COLORS = ['var(--yellow)', 'var(--pink)', 'var(--blue)', '#ff4d4d', 'var(--orange)', '#ffffff']
let k = 0
for (const [y0, y1, dir] of [[6, 11, 1], [10, 17, -1], [15, 19, 1]]) {
  for (let y = y0; y <= y1; y++) {
    const h = rowHalf[y]
    if (h == null) continue
    const t = (y - y0) / Math.max(1, y1 - y0)
    const x = Math.round(CX + dir * (t * 2 - 1) * (h - 1))
    if ((y + x) % 2) continue
    lights.push({ x, y, c: COLORS[k++ % COLORS.length], d: (rnd() * 2).toFixed(2), t: (1 + rnd() * 1.4).toFixed(2) })
  }
}
// 几个不闪的彩球
for (const [x, y, c] of [[CX - 2, 9, '#ff4d4d'], [CX + 3, 13, 'var(--yellow)'], [CX - 5, 16, 'var(--blue)'], [CX + 1, 18, 'var(--pink)'], [CX + 6, 19, '#ff4d4d'], [CX - 7, 19, 'var(--yellow)']]) balls.push({ x, y, c })

const star = []
STAR.forEach((row, y) => [...row].forEach((ch, x) => { if (ch === 'Y') star.push([CX - 3 + x, y]) }))
const trunk = [], pot = []
for (let y = 20; y <= 21; y++) for (let x = CX - 1; x <= CX + 1; x++) trunk.push([x, y])
for (let y = 22; y <= 24; y++) for (let x = CX - 4 + (y === 24 ? 1 : 0); x <= CX + 4 - (y === 24 ? 1 : 0); x++) pot.push([x, y])
const H = 25

// 树下的礼物盒
const gifts = [
  { x: 2, y: 21, w: 4, h: 4, c: 'var(--pink)', r: 'var(--yellow)' },
  { x: 17, y: 22, w: 4, h: 3, c: 'var(--blue)', r: '#ffffff' },
]
</script>

<template>
  <svg class="xmas keep-motion" :viewBox="`-1 -1 ${W + 2} ${H + 2}`" shape-rendering="crispEdges" role="img" aria-label="一棵闪着彩灯的像素圣诞树">
    <!-- 星星背后的光晕 -->
    <rect class="halo" :x="CX - 4" y="-1" width="9" height="6" />
    <rect v-for="([x, y], i) in leaves" :key="'l' + i" :x="x" :y="y" width="1" height="1" fill="var(--green)" />
    <rect v-for="([x, y], i) in shade" :key="'s' + i" :x="x" :y="y" width="1" height="1" fill="#1f9e66" />
    <rect v-for="([x, y], i) in trunk" :key="'t' + i" :x="x" :y="y" width="1" height="1" fill="#8b4a1c" />
    <rect v-for="([x, y], i) in pot" :key="'p' + i" :x="x" :y="y" width="1" height="1" :fill="y === 22 ? '#ff4d4d' : '#c1121f'" />
    <g v-for="(g, i) in gifts" :key="'g' + i">
      <rect :x="g.x" :y="g.y" :width="g.w" :height="g.h" :fill="g.c" stroke="var(--ink)" stroke-width=".15" />
      <rect :x="g.x + g.w / 2 - .5" :y="g.y" width="1" :height="g.h" :fill="g.r" />
      <rect :x="g.x + g.w / 2 - 1.5" :y="g.y - 1" width="1" height="1" :fill="g.r" />
      <rect :x="g.x + g.w / 2 + .5" :y="g.y - 1" width="1" height="1" :fill="g.r" />
    </g>
    <rect v-for="(b, i) in balls" :key="'b' + i" :x="b.x" :y="b.y" width="1" height="1" :fill="b.c" />
    <rect
      v-for="(l, i) in lights" :key="'L' + i" class="light" :x="l.x" :y="l.y" width="1" height="1" :fill="l.c"
      :style="{ animationDelay: `-${l.d}s`, animationDuration: `${l.t}s` }"
    />
    <rect v-for="([x, y], i) in star" :key="'y' + i" class="star" :x="x" :y="y" width="1" height="1" />
  </svg>
</template>

<style scoped>
.xmas { display: block; width: 100%; height: auto; overflow: visible }
.light { animation: twinkle 1.6s steps(1) infinite }
.star { fill: var(--yellow); animation: star 1.2s steps(1) infinite }
.halo { fill: var(--yellow); opacity: 0; animation: halo 1.2s steps(1) infinite }
@keyframes twinkle {
  0%, 100% { opacity: 1 }
  45% { opacity: .18 }
  70% { opacity: 1 }
}
@keyframes star {
  0%, 100% { fill: var(--yellow) }
  50% { fill: #fff6c2 }
}
@keyframes halo {
  0%, 100% { opacity: 0 }
  50% { opacity: .25 }
}
</style>
