<script setup>
// 12×9 像素国旗（简化版，只求一眼认出），每个字母一个像素，颜色见 PAL
import { computed } from 'vue'

const props = defineProps({ code: { type: String, required: true }, size: { type: Number, default: 24 } })

const PAL = {
  r: '#e63946', w: '#ffffff', b: '#1d4fb5', n: '#012169', y: '#ffd23f', k: '#1a1a1a',
  g: '#2b9348', o: '#ff9933', l: '#5bb6e8', s: '#2a8bd6', t: '#d9f1ff',
}
const R = (c, n = 12) => c.repeat(n)
const rows3 = (a, b, c) => [R(a), R(a), R(a), R(b), R(b), R(b), R(c), R(c), R(c)]

const FLAGS = {
  CN: ['rrrrrrrrrrrr', 'rryrrryrrrrr', 'ryyyrrrryrrr', 'rryrrrrryrrr', 'ryryrryrrrrr', R('r'), R('r'), R('r'), R('r')],
  US: ['nwnwnrrrrrrr', 'nnnnnwwwwwww', 'nwnwnrrrrrrr', 'nnnnnwwwwwww', R('r'), R('w'), R('r'), R('w'), R('r')],
  GB: ['wnnnwrrwnnnw', 'nwnnwrrwnnwn', 'wwwwwrrwwwww', R('r'), R('r'), R('r'), 'wwwwwrrwwwww', 'nwnnwrrwnnwn', 'wnnnwrrwnnnw'],
  FR: Array(9).fill('bbbbwwwwrrrr'),
  DE: rows3('k', 'r', 'y'),
  RU: rows3('w', 'b', 'r'),
  JP: [R('w'), R('w'), 'wwwwwrrwwwww', 'wwwwrrrrwwww', 'wwwwrrrrwwww', 'wwwwrrrrwwww', 'wwwwwrrwwwww', R('w'), R('w')],
  KR: [R('w'), 'wkwwwwwwwwkw', 'wwkwwrrwwkww', 'wwwwrrrrwwww', 'wwwwrrbbwwww', 'wwwwbbbbwwww', 'wwkwwbbwwkww', 'wkwwwwwwwwkw', R('w')],
  IN: [R('o'), R('o'), R('o'), R('w'), 'wwwwwbbwwwww', R('w'), R('g'), R('g'), R('g')],
  EG: [R('r'), R('r'), R('r'), R('w'), 'wwwwwyywwwww', R('w'), R('k'), R('k'), R('k')],
  AE: ['rrrggggggggg', 'rrrggggggggg', 'rrrggggggggg', 'rrrwwwwwwwww', 'rrrwwwwwwwww', 'rrrwwwwwwwww', 'rrrkkkkkkkkk', 'rrrkkkkkkkkk', 'rrrkkkkkkkkk'],
  SG: [R('r'), 'rrwwrwrrrrrr', 'rwrrrrwrrrrr', 'rrwwrwrrrrrr', R('r'), R('w'), R('w'), R('w'), R('w')],
  BR: [R('g'), 'gggggyyggggg', 'gggyyyyyyggg', 'gyyyybbyyyyg', 'yyyybbbbyyyy', 'gyyyybbyyyyg', 'gggyyyyyyggg', 'gggggyyggggg', R('g')],
  CA: ['rrrwwwwwwrrr', 'rrrwwrrwwrrr', 'rrrwrrrrwrrr', 'rrrwrrrrwrrr', 'rrrwwrrwwrrr', 'rrrwwrrwwrrr', 'rrrwwwwwwrrr', 'rrrwwwwwwrrr', 'rrrwwwwwwrrr'],
  AU: ['wnrnwnnnnnnn', 'rrrrrnnnnwnn', 'wnrnwnnnnnnn', 'nnnnnnnnnnwn', 'nnnnnnnwnnnn', 'nnnnnnnnnnnn', 'nnwnnnnnnwnn', 'nnnnnnnnnnnn', 'nnnnnnnnwnnn'],
  CH: [R('r'), 'rrrrrwwrrrrr', 'rrrrrwwrrrrr', 'rrrwwwwwwrrr', 'rrrwwwwwwrrr', 'rrrrrwwrrrrr', 'rrrrrwwrrrrr', R('r'), R('r')],
  SU: ['ryyrrrrrrrrr', 'rryrrrrrrrrr', 'ryryrrrrrrrr', 'yrrrrrrrrrrr', R('r'), R('r'), R('r'), R('r'), R('r')],
  // 不属于某个国家的事件 / UTC：像素地球
  UN: ['ssssllllssss', 'ssslggllllss', 'sslgggglllls', 'slllggglgggl', 'llllglllggll', 'lggllllllgll', 'sggglllllsss', 'ssllgglllsss', 'ssssllllssss'],
}

const rects = computed(() => {
  const g = FLAGS[props.code] || FLAGS.UN, out = []
  g.forEach((row, y) => {
    // 同色连续像素合并成一个矩形，少画点东西
    let x = 0
    while (x < row.length) {
      let e = x + 1
      while (e < row.length && row[e] === row[x]) e++
      out.push({ x, y, w: e - x, c: PAL[row[x]] || '#000' })
      x = e
    }
  })
  return out
})
</script>

<template>
  <svg class="flag" :width="size" :height="size * .75" viewBox="-.5 -.5 13 10" shape-rendering="crispEdges" role="img" :aria-label="code">
    <rect x="-.5" y="-.5" width="13" height="10" fill="var(--ink)" />
    <rect v-for="(r, i) in rects" :key="i" :x="r.x" :y="r.y" :width="r.w" height="1" :fill="r.c" />
  </svg>
</template>

<style scoped>
.flag { display: block; flex: none }
</style>
