<script setup>
// 春节：两盏像素红灯笼左右摇摆、灯光一明一暗，中间一个「福」字
defineProps({ zodiac: { type: String, default: '' } })
const W = 40, H = 30

// 灯笼：Y 金色 R 红 D 深红 L 亮黄（灯光） T 流苏
const LANTERN = [
  '...YYY...',
  '.RRRRRRR.',
  'RRDRLRDRR',
  'RDRLLLRDR',
  'RDRLLLRDR',
  'RDRLLLRDR',
  'RRDRLRDRR',
  '.RRRRRRR.',
  '...YYY...',
  '....T....',
  '...T.T...',
  '....T....',
  '...T.T...',
]
const COLOR = { Y: '#ffd23f', R: '#e63946', D: '#9d0208', L: '#ffb703', T: '#ffd23f' }
const cells = []
LANTERN.forEach((row, y) => [...row].forEach((c, x) => { if (COLOR[c]) cells.push({ x: x - 4, y, c, f: COLOR[c] }) }))
const STRING = 5 // 绳子长度
const LANTERNS = [{ x: 8, d: 0 }, { x: 32, d: -0.8 }]
</script>

<template>
  <svg class="sf keep-motion" :viewBox="`0 0 ${W} ${H}`" shape-rendering="crispEdges" role="img" :aria-label="`新春快乐${zodiac ? '，' + zodiac + '年大吉' : ''}`">
    <g v-for="(l, i) in LANTERNS" :key="i" :transform="`translate(${l.x} 0)`">
      <g class="swing" :style="{ animationDelay: `${l.d}s` }">
        <rect x="0" y="0" width="1" :height="STRING" fill="#5d5a4f" />
        <rect class="glow" x="-6" :y="STRING" width="13" height="10" :style="{ animationDelay: `${l.d}s` }" />
        <g :transform="`translate(0 ${STRING})`">
          <rect v-for="(c, j) in cells" :key="j" :class="{ lit: c.c === 'L' }" :x="c.x" :y="c.y" width="1" height="1" :fill="c.f" />
        </g>
      </g>
    </g>
    <!-- 福：菱形红纸 + 金边 -->
    <g transform="translate(20 17)">
      <rect x="-5.4" y="-5.4" width="12" height="12" transform="rotate(45)" fill="var(--ink)" />
      <rect class="paper" x="-6" y="-6" width="12" height="12" transform="rotate(45)" fill="#e63946" stroke="#ffd23f" stroke-width=".8" />
      <text class="fu" x="0" y="0" text-anchor="middle" dominant-baseline="central">福</text>
    </g>
    <text v-if="zodiac" class="tag" x="20" y="28.4" text-anchor="middle">{{ zodiac }}年大吉</text>
  </svg>
</template>

<style scoped>
.sf { display: block; width: 100%; height: auto; overflow: visible }
.swing { transform-box: fill-box; transform-origin: 50% 0; animation: swing 2.4s ease-in-out infinite alternate }
.glow { fill: #ffd23f; opacity: .12; animation: glow 1.2s steps(1) infinite }
.lit { animation: lit 1.2s steps(1) infinite }
.fu { font: 10px var(--px); fill: #ffd23f; stroke: #9d0208; stroke-width: .25px; paint-order: stroke }
.paper { animation: pulse 2s steps(1) infinite }
.tag { font: 3px var(--px); fill: #9d0208 }
@keyframes swing { from { transform: rotate(-7deg) } to { transform: rotate(7deg) } }
@keyframes glow { 0%, 100% { opacity: .12 } 50% { opacity: .3 } }
@keyframes lit { 0%, 100% { fill: #ffb703 } 50% { fill: #fff3b0 } }
@keyframes pulse { 0%, 100% { stroke: #ffd23f } 50% { stroke: #fff3b0 } }
</style>
