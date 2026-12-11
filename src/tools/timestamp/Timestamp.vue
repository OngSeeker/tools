<script setup>
import { ref, shallowRef, computed, watch, nextTick, onMounted, onBeforeUnmount } from 'vue'
import PxIcon from '@/components/PxIcon.vue'
import PxChips from '@/components/PxChips.vue'
import PxSelect from '@/components/PxSelect.vue'
import PxFlag from './PxFlag.vue'
import { UNITS, LOCAL_TZ, ALL_TZ, parse, formats, partsIn, offsetOf, offsetText, relative } from './lib/time.js'
import { EVENTS } from './lib/events.js'
import CREDITS from './img/credits.json'

const IMGS = import.meta.glob('./img/*.webp', { eager: true, query: '?url', import: 'default' })
const imgOf = k => IMGS[`./img/${k}.webp`]

const LS_KEY = 'pixelkit.timestamp.v1'
const saved = (() => { try { return JSON.parse(localStorage.getItem(LS_KEY)) || {} } catch { return {} } })()

const input = ref(saved.input || '')
const unit = ref(saved.unit || 'auto')
const tz = ref(ALL_TZ.includes(saved.tz) ? saved.tz : LOCAL_TZ)
watch([input, unit, tz], () => { try { localStorage.setItem(LS_KEY, JSON.stringify({ input: input.value, unit: unit.value, tz: tz.value })) } catch { /* 无痕模式 */ } })

/* ---------- 实时时钟 ---------- */
const now = ref(Date.now())
let timer = 0
onMounted(() => { timer = setInterval(() => { now.value = Date.now() }, 250) })
onBeforeUnmount(() => clearInterval(timer))
const nowSec = computed(() => Math.floor(now.value / 1000))

/* ---------- 转换 ---------- */
const parsed = computed(() => parse(input.value, { unit: unit.value, tz: tz.value }))
const live = computed(() => !input.value.trim()) // 没输入时跟着当前时间走
const cur = computed(() => (live.value ? { ms: now.value, unit: 'ms' } : parsed.value?.error ? null : parsed.value))
const rows = computed(() => (cur.value ? formats(cur.value, tz.value) : []))
const groups = computed(() => {
  const g = new Map()
  for (const r of rows.value) { if (!g.has(r[0])) g.set(r[0], []); g.get(r[0]).push(r) }
  return [...g]
})

const tzOpts = ALL_TZ.map(z => ({ value: z, label: z.replace(/_/g, ' '), sub: offsetText(offsetOf(z, Date.now())) }))
const examples = [
  { label: '现在', v: () => String(Math.floor(Date.now() / 1000)) },
  { label: '0', v: () => '0' },
  { label: '1234567890', v: () => '1234567890' },
  { label: '2147483647', v: () => '2147483647' },
  { label: '毫秒', v: () => String(Date.now()) },
  { label: '日期', v: () => '2008-08-08 20:00:00' },
]

/* ---------- 复制 ---------- */
const note = ref('')
let noteT = 0
async function copy(v, what = '') {
  try { await navigator.clipboard.writeText(v) } catch {
    const t = document.createElement('textarea'); t.value = v; document.body.append(t); t.select(); document.execCommand('copy'); t.remove()
  }
  note.value = `已复制${what ? ' ' + what : ''}`
  clearTimeout(noteT); noteT = setTimeout(() => { note.value = '' }, 1400)
}

/* ---------- 世界时钟 ---------- */
const CITIES = [
  { name: '北京', tz: 'Asia/Shanghai', flag: 'CN' },
  { name: '东京', tz: 'Asia/Tokyo', flag: 'JP' },
  { name: '首尔', tz: 'Asia/Seoul', flag: 'KR' },
  { name: '新加坡', tz: 'Asia/Singapore', flag: 'SG' },
  { name: '新德里', tz: 'Asia/Kolkata', flag: 'IN' },
  { name: '迪拜', tz: 'Asia/Dubai', flag: 'AE' },
  { name: '莫斯科', tz: 'Europe/Moscow', flag: 'RU' },
  { name: '开罗', tz: 'Africa/Cairo', flag: 'EG' },
  { name: '柏林', tz: 'Europe/Berlin', flag: 'DE' },
  { name: '巴黎', tz: 'Europe/Paris', flag: 'FR' },
  { name: '伦敦', tz: 'Europe/London', flag: 'GB' },
  { name: 'UTC', tz: 'UTC', flag: 'UN' },
  { name: '圣保罗', tz: 'America/Sao_Paulo', flag: 'BR' },
  { name: '纽约', tz: 'America/New_York', flag: 'US' },
  { name: '多伦多', tz: 'America/Toronto', flag: 'CA' },
  { name: '洛杉矶', tz: 'America/Los_Angeles', flag: 'US' },
  { name: '悉尼', tz: 'Australia/Sydney', flag: 'AU' },
]
const pad = n => String(n).padStart(2, '0')
const dayKey = p => Date.UTC(p.y, p.mo - 1, p.d)
const world = computed(() => {
  if (!cur.value) return []
  const ms = cur.value.ms, base = partsIn(tz.value, ms)
  return CITIES.map(c => {
    const p = partsIn(c.tz, ms)
    const dd = Math.round((dayKey(p) - dayKey(base)) / 864e5)
    return {
      ...c, time: `${pad(p.h)}:${pad(p.mi)}`, sec: pad(p.s), date: `${p.mo}月${p.d}日 周${'日一二三四五六'[p.wd]}`,
      dd: dd ? (dd > 0 ? '+' : '') + dd + '天' : '', off: offsetText(offsetOf(c.tz, ms)).replace(':00', ''),
      night: p.h < 6 || p.h >= 19, dusk: p.h === 6 || p.h === 18, on: c.tz === tz.value,
    }
  })
})

/* ---------- 历史节点 ---------- */
const sameDay = (a, b, z) => { const p = partsIn(z, a), q = partsIn(z, b); return p.y === q.y && p.mo === q.mo && p.d === q.d }
const pick = ref(null) // 手动点开的事件
const hits = computed(() => (cur.value ? EVENTS.filter(e => sameDay(e.ms, cur.value.ms, e.tz)) : []))
const featured = computed(() => {
  if (!cur.value) return null
  if (pick.value && sameDay(pick.value.ms, cur.value.ms, pick.value.tz)) return pick.value
  // 同一天的里面挑最接近的那个
  return [...hits.value].sort((a, b) => Math.abs(a.ms - cur.value.ms) - Math.abs(b.ms - cur.value.ms))[0] || null
})
watch(() => cur.value?.ms, () => { if (pick.value && !hits.value.includes(pick.value)) pick.value = null })
const exactHit = computed(() => featured.value?.exact && Math.abs(featured.value.ms - cur.value.ms) < 60e3)
const onThisDay = computed(() => {
  if (!cur.value) return []
  const p = partsIn(tz.value, cur.value.ms)
  return EVENTS.filter(e => { const q = partsIn(e.tz, e.ms); return q.mo === p.mo && q.d === p.d && !hits.value.includes(e) })
})
/* ---------- 历史上的今天：public/history/MM.json，由 npm run history 从中文维基生成 ---------- */
const asset = p => new URL(p, document.baseURI).href
const months = shallowRef({}) // 月份 -> { 'MM-DD': [{ y, t, p?, img? }] }
const md = computed(() => {
  if (!cur.value) return null
  const p = partsIn(tz.value, cur.value.ms)
  return { y: p.y, mo: p.mo, d: p.d, key: `${pad(p.mo)}-${pad(p.d)}` }
})
watch(() => md.value?.mo, async mo => {
  if (!mo || months.value[mo]) return
  months.value = { ...months.value, [mo]: 'loading' }
  let data = {}
  try { const r = await fetch(asset(`history/${pad(mo)}.json`)); if (r.ok) data = await r.json() } catch { /* 没生成数据时就只用内置事件 */ }
  months.value = { ...months.value, [mo]: data }
}, { immediate: true })
const wikiDay = computed(() => { const m = months.value[md.value?.mo]; return (m && m !== 'loading' && m[md.value.key]) || [] })
// 维基的年份：公元前 44 年记作 -44
const yearText = y => (y > 0 ? String(y) : `前 ${-y}`)
// 维基里的公元前 n 年 = 天文纪年的 1-n 年，和输入框里的年份对齐
const sameYear = (wy, y) => (wy > 0 ? wy === y : 1 - -wy === y)
const wikiHits = computed(() => wikiDay.value.filter(e => sameYear(e.y, md.value?.y)))
const wikiHit = computed(() => wikiHits.value.find(e => e.img) || wikiHits.value[0] || null)
const wikiList = computed(() => wikiDay.value.filter(e => !wikiHits.value.includes(e)))
const otdAll = ref(false)
const wikiShown = computed(() => (otdAll.value ? wikiList.value : [...wikiList.value].sort((a, b) => !!b.img - !!a.img).slice(0, 8)))
const wikiPic = e => e?.img && {
  src: asset('history/img/' + e.img.f), author: e.img.a, license: e.img.l,
  source: 'https://commons.wikimedia.org/wiki/File:' + encodeURIComponent(e.img.n.replace(/ /g, '_')),
}
const wikiUrl = t => 'https://zh.wikipedia.org/wiki/' + encodeURIComponent(t.replace(/ /g, '_'))
function jumpDay(e) {
  const y = e.y > 0 ? e.y : 1 + e.y
  input.value = `${y}-${md.value.key} 12:00:00`
  unit.value = 'auto'
  pick.value = null
}

const nearest = computed(() => {
  if (!cur.value || featured.value || wikiHit.value) return null
  const ms = cur.value.ms
  const before = [...EVENTS].reverse().find(e => e.ms <= ms), after = EVENTS.find(e => e.ms > ms)
  return { before, after }
})
function eventTime(e) {
  const p = partsIn(e.tz, e.ms)
  const date = `${p.y} 年 ${p.mo} 月 ${p.d} 日`
  return e.exact ? `${date} ${pad(p.h)}:${pad(p.mi)}${e.tz === 'UTC' ? ' UTC' : '（当地时间）'}` : date
}
function gap(e) {
  const d = Math.abs(cur.value.ms - e.ms) / 1000
  if (d < 60) return '就是这一刻'
  const days = Math.floor(d / 86400)
  if (days >= 365) return `${(days / 365.2425).toFixed(1)} 年`
  if (days) return `${days} 天`
  return d >= 3600 ? `${Math.floor(d / 3600)} 小时 ${Math.floor(d % 3600 / 60)} 分` : `${Math.floor(d / 60)} 分钟`
}
function jump(e) {
  input.value = String(Math.floor(e.ms / 1000))
  unit.value = 'auto'
  pick.value = e
}
const credit = k => CREDITS[k]
// 时间线自动滚到当前事件
const lineEl = ref(null)
watch(featured, async e => {
  if (!e) return
  await nextTick()
  const el = lineEl.value?.querySelector('.node.on')
  if (el) lineEl.value.scrollTo({ left: el.offsetLeft - lineEl.value.clientWidth / 2 + el.clientWidth / 2, behavior: 'smooth' })
})
const lb = ref(null) // 放大看图
</script>

<template>
  <main class="ts">
    <!-- 当前时间 -->
    <section class="box now">
      <div class="box-h" style="background: var(--orange)">
        <span class="title"><span class="en">NOW</span>当前时间戳</span>
        <span v-if="note" class="note">{{ note }}</span>
      </div>
      <div class="box-b nowb">
        <button type="button" class="big en" title="点击复制（秒）" @click="copy(String(nowSec), '秒时间戳')">{{ nowSec }}</button>
        <button type="button" class="btn mini en" title="点击复制（毫秒）" @click="copy(String(now), '毫秒时间戳')">{{ now }}<span class="u">ms</span></button>
        <span class="sp" />
        <span class="mut">本机时区 {{ LOCAL_TZ }}</span>
      </div>
    </section>

    <!-- 转换 -->
    <section class="box cv">
      <div class="box-h" style="background: var(--yellow)">
        <span class="title"><span class="en">CONVERT</span>转换</span>
        <span class="mut hd">粘贴时间戳或日期，自动识别</span>
      </div>
      <div class="box-b">
        <div class="inrow">
          <input v-model="input" class="field in en" spellcheck="false" :placeholder="`${nowSec} 或 2024-01-02 03:04:05`" aria-label="时间戳或日期">
          <button type="button" class="btn" @click="input = String(Math.floor(Date.now() / 1000))">现在</button>
          <button type="button" class="btn icon" title="清空，跟随当前时间" :disabled="live" @click="input = ''"><PxIcon name="trash" /></button>
        </div>
        <div class="ex">
          <span class="mut">试试</span>
          <button v-for="x in examples" :key="x.label" type="button" class="chip" @click="input = x.v()">{{ x.label }}</button>
        </div>
        <div class="opts">
          <div>
            <p class="lbl">单位</p>
            <PxChips v-model="unit" :options="UNITS" />
          </div>
          <div class="tzs">
            <p class="lbl">时区<small>日期按这个时区解释和显示</small></p>
            <PxSelect v-model="tz" :options="tzOpts" placeholder="搜索时区，如 Tokyo、+08" />
          </div>
        </div>
        <p v-if="parsed?.error" class="err">{{ parsed.error }}</p>
        <p v-else-if="live" class="hint">没有输入，正在显示当前时间</p>
        <p v-else-if="parsed?.note" class="hint">{{ parsed.note }}</p>

        <div v-for="[g, list] in groups" :key="g" class="grp">
          <p class="lbl">{{ g }}</p>
          <dl class="kv">
            <template v-for="[, k, v, tip] in list" :key="k">
              <dt :title="tip">{{ k }}</dt>
              <dd>
                <span class="v" :class="{ en: g === '时间戳' }">{{ v || '—' }}</span>
                <button v-if="v" type="button" class="cp" :title="'复制' + k" @click="copy(v, k)"><PxIcon name="copy" :size="12" /></button>
              </dd>
            </template>
          </dl>
        </div>
      </div>
    </section>

    <!-- 世界时钟 -->
    <section class="box wd">
      <div class="box-h" style="background: var(--blue)">
        <span class="title"><span class="en">WORLD</span>这一刻的世界</span>
        <span class="mut hd">点城市切换时区</span>
      </div>
      <div class="box-b cities">
        <button
          v-for="c in world" :key="c.name" type="button" class="city"
          :class="{ night: c.night, dusk: c.dusk, on: c.on }" @click="tz = c.tz"
        >
          <span class="ct">
            <PxFlag :code="c.flag" :size="22" />
            <b>{{ c.name }}</b>
            <i class="sky" :class="c.night ? 'moon' : 'sun'" />
          </span>
          <span class="tm en">{{ c.time }}<small>:{{ c.sec }}</small></span>
          <span class="dt">{{ c.date }} <em v-if="c.dd">{{ c.dd }}</em></span>
          <span class="of en">{{ c.off }}</span>
        </button>
      </div>
    </section>

    <!-- 历史节点 -->
    <section class="box hs">
      <div class="box-h" style="background: var(--pink)">
        <span class="title"><span class="en">HISTORY</span>历史上的这一刻</span>
      </div>
      <div class="box-b">
        <article v-if="featured" class="ev">
          <figure v-if="featured.img" class="pic">
            <button type="button" class="pb" title="点击放大" @click="lb = { src: imgOf(featured.img), title: `${featured.title} · ${featured.cap}` }"><img :src="imgOf(featured.img)" :alt="featured.title" loading="lazy"></button>
            <figcaption>
              {{ featured.cap }}
              <a :href="credit(featured.img).source" target="_blank" rel="noopener">图：{{ credit(featured.img).author }} · {{ credit(featured.img).license }}</a>
            </figcaption>
          </figure>
          <div class="evt">
            <p class="stamp">
              <span v-if="exactHit" class="tag hot">正是这一刻</span>
              <span v-else class="tag">就在这一天</span>
              <span v-if="!exactHit && featured.exact" class="mut">相差 {{ gap(featured) }}</span>
            </p>
            <h3><PxFlag :code="featured.flag" :size="28" />{{ featured.title }}</h3>
            <p class="when">{{ eventTime(featured) }}</p>
            <p class="desc">{{ featured.desc }}</p>
            <p class="mut">时间戳 <button type="button" class="link en" @click="copy(String(Math.floor(featured.ms / 1000)), '时间戳')">{{ Math.floor(featured.ms / 1000) }}</button></p>
            <div v-if="hits.length > 1" class="also">
              <span class="mut">同一天还有</span>
              <button v-for="e in hits.filter(x => x !== featured)" :key="e.id" type="button" class="chip" @click="pick = e">{{ e.title }}</button>
            </div>
          </div>
        </article>

        <article v-else-if="wikiHit" class="ev">
          <figure v-if="wikiHit.img" class="pic">
            <button type="button" class="pb" title="点击放大" @click="lb = { src: wikiPic(wikiHit).src, title: wikiHit.t }"><img :src="wikiPic(wikiHit).src" :alt="wikiHit.t"></button>
            <figcaption><a :href="wikiPic(wikiHit).source" target="_blank" rel="noopener">图：{{ wikiHit.img.a }} · {{ wikiHit.img.l }}</a></figcaption>
          </figure>
          <div class="evt">
            <p class="stamp"><span class="tag">就在这一天</span></p>
            <p class="when">{{ yearText(wikiHit.y) }} 年 {{ md.mo }} 月 {{ md.d }} 日</p>
            <p class="desc lead">{{ wikiHit.t }}</p>
            <p v-for="(e, i) in wikiHits.filter(x => x !== wikiHit)" :key="i" class="desc">· {{ e.t }}</p>
            <p v-if="wikiHit.p" class="mut"><a :href="wikiUrl(wikiHit.p)" target="_blank" rel="noopener">维基百科：{{ wikiHit.p }}</a></p>
          </div>
        </article>

        <div v-else-if="nearest" class="near">
          <p class="mut">这一天没有收录的大事件，离它最近的是：</p>
          <div class="nrow">
            <button v-for="(e, k) in [nearest.before, nearest.after]" v-show="e" :key="k" type="button" class="nb" @click="jump(e)">
              <span class="mut">{{ k ? '之后' : '之前' }} {{ e && gap(e) }}</span>
              <span class="nt"><PxFlag v-if="e" :code="e.flag" :size="20" />{{ e?.title }}</span>
              <span class="mut">{{ e && eventTime(e) }}</span>
            </button>
          </div>
        </div>

        <div v-if="onThisDay.length || wikiList.length" class="otd">
          <p class="lbl">历史上的{{ live ? '今天' : '这一天' }}<small>{{ onThisDay.length + wikiList.length }} 条</small></p>
          <button v-for="e in onThisDay" :key="e.id" type="button" class="otdi" @click="jump(e)">
            <PxFlag :code="e.flag" :size="20" /><span class="en y">{{ partsIn(e.tz, e.ms).y }}</span>{{ e.title }}
          </button>
          <ul v-if="wikiList.length" class="wl">
            <li v-for="(e, i) in wikiShown" :key="e.y + '-' + i">
              <button type="button" class="wi" title="跳到这一天" @click="jumpDay(e)">
                <span class="en y">{{ yearText(e.y) }}</span>
                <span class="wt">{{ e.t }}</span>
                <img v-if="e.img" :src="wikiPic(e).src" :title="`图：${e.img.a} · ${e.img.l}`" loading="lazy" alt="">
              </button>
            </li>
          </ul>
          <button v-if="wikiList.length > 8" type="button" class="chip" @click="otdAll = !otdAll">{{ otdAll ? '收起' : `展开全部 ${wikiList.length} 条` }}</button>
          <p v-if="wikiList.length" class="src">文字：中文维基百科「历史上的今天」（CC BY-SA 4.0）· 图片：维基共享资源，鼠标悬停看作者和授权</p>
        </div>

        <p class="lbl">时间线<small>点一下跳到那一刻</small></p>
        <div ref="lineEl" class="line">
          <button
            v-for="e in EVENTS" :key="e.id" type="button" class="node"
            :class="{ on: featured === e, past: cur && e.ms <= cur.ms }" :title="eventTime(e) + ' ' + e.title" @click="jump(e)"
          >
            <PxFlag :code="e.flag" :size="18" />
            <span class="en y">{{ partsIn(e.tz, e.ms).y }}</span>
            <span class="nt">{{ e.title }}</span>
          </button>
        </div>
        <p class="hint">{{ cur ? relative(cur.ms, now) : '' }}</p>
      </div>
    </section>

    <div v-if="lb" class="lb" @click="lb = null">
      <figure>
        <img :src="lb.src" :alt="lb.title">
        <figcaption>{{ lb.title }}</figcaption>
      </figure>
    </div>
  </main>
</template>

<style scoped>
.ts {
  display: grid;
  grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr);
  grid-template-areas: "now now" "cv wd" "cv hs";
  grid-template-rows: auto auto 1fr;
  gap: 20px;
  padding: 18px 24px 28px 18px;
  align-items: start;
}
.now { grid-area: now }
.cv { grid-area: cv }
.wd { grid-area: wd }
.hs { grid-area: hs }
.mut { color: var(--muted); font-size: 12px }
.hd { margin-left: auto; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--ink); opacity: .7 }
.sp { flex: 1 }
.note { margin-left: auto; background: var(--ink); color: var(--yellow); padding: 2px 8px; white-space: nowrap; font-size: 12px }
.btn.mini { height: 26px; padding: 0 8px; box-shadow: 2px 2px 0 var(--ink); font-size: 10px; gap: 6px }
.btn:disabled { opacity: .4; cursor: default }

/* 当前时间 */
.nowb { display: flex; align-items: center; gap: 14px; flex-wrap: wrap }
.big { font-size: 26px; background: var(--ink); color: var(--yellow); border: 0; padding: 6px 12px; cursor: pointer; letter-spacing: .05em; box-shadow: var(--sh-s) }
.big:hover { color: var(--white) }
.u { font-size: 8px; color: var(--muted) }

/* 转换 */
.inrow { display: flex; gap: 8px }
.in { height: 42px; font-size: 14px }
.inrow .btn { height: 42px }
.inrow .btn.icon { width: 42px }
.ex { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin: 10px 0 2px }
.chip { border: var(--bd2); background: var(--white); padding: 2px 8px; font-size: 12px; cursor: pointer; box-shadow: 2px 2px 0 var(--ink) }
.chip:hover { background: var(--yellow) }
.opts { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 16px; align-items: end }
.err { margin: 10px 0 0; background: var(--orange); border: var(--bd2); padding: 6px 10px; font-size: 12px }
.grp .lbl { margin-top: 16px }
.kv { display: grid; grid-template-columns: max-content minmax(0, 1fr); margin: 0; border: var(--bd2) }
.kv dt, .kv dd { margin: 0; padding: 6px 10px; border-bottom: 1px dashed #c9c4b3; font-size: 12px }
.kv dt:nth-last-child(2), .kv dd:last-child { border-bottom: 0 }
.kv dt { color: var(--muted); white-space: nowrap; border-right: 1px dashed #c9c4b3 }
.kv dt[title] { cursor: help; text-decoration: underline dotted }
.kv dd { display: flex; align-items: center; gap: 8px; min-width: 0 }
.v { flex: 1; min-width: 0; word-break: break-all; user-select: all }
.v.en { font-size: 11px }
.cp { flex: none; width: 24px; height: 24px; border: var(--bd2); background: var(--white); display: grid; place-items: center; cursor: pointer; padding: 0 }
.cp:hover { background: var(--yellow) }
.cp:active { background: var(--green) }

/* 世界时钟 */
.cities { display: grid; grid-template-columns: repeat(auto-fill, minmax(132px, 1fr)); gap: 10px }
.city {
  display: grid; gap: 3px; text-align: left; padding: 8px 10px; cursor: pointer;
  border: var(--bd2); box-shadow: 2px 2px 0 var(--ink); background: #fff8dc; color: var(--ink);
  transition: transform .06s;
}
.city:hover { transform: translate(-1px, -1px); box-shadow: 3px 3px 0 var(--ink) }
.city.dusk { background: #ffd9b0 }
.city.night { background: #1f2a5c; color: #f4f1ff }
.city.on { outline: 3px solid var(--pink); outline-offset: 1px }
.ct { display: flex; align-items: center; gap: 6px; font-size: 13px }
.ct b { font-weight: 400; flex: 1; white-space: nowrap }
.tm { font-size: 18px; line-height: 1.2 }
.tm small { font-size: 9px; opacity: .6 }
.dt { font-size: 11px; opacity: .8; white-space: nowrap }
.dt em { font-style: normal; background: var(--yellow); color: var(--ink); padding: 0 3px; font-size: 10px }
.of { font-size: 8px; opacity: .6 }
/* 像素太阳 / 月亮 */
.sky { width: 12px; height: 12px; flex: none }
.sky.sun { background: radial-gradient(circle, #ffb703 0 3px, transparent 3.5px), conic-gradient(from 0deg, #ffb703 0 10%, transparent 0 25%, #ffb703 0 35%, transparent 0 50%, #ffb703 0 60%, transparent 0 75%, #ffb703 0 85%, transparent 0) }
.sky.moon { background: radial-gradient(circle at 70% 35%, #1f2a5c 0 4px, transparent 4.5px), radial-gradient(circle, #ffe98a 0 5.5px, transparent 6px) }

/* 历史 */
.ev { display: grid; grid-template-columns: minmax(0, 1fr); gap: 14px }
.pic { margin: 0 }
.pb { display: block; width: 100%; padding: 0; border: var(--bd2); box-shadow: var(--sh-s); cursor: zoom-in; background: var(--ink) }
.pic img { display: block; width: 100%; height: auto; max-height: 320px; object-fit: contain; filter: sepia(.12) }
figcaption { font-size: 11px; color: var(--muted); margin-top: 8px; display: grid; gap: 2px }
figcaption a { color: var(--muted); font-size: 10px; word-break: break-all }
.stamp { display: flex; align-items: center; gap: 8px; margin: 0 }
.tag { border: var(--bd2); background: var(--yellow); padding: 1px 8px; font-size: 12px }
.tag.hot { background: var(--pink); animation: blink 1s steps(2) infinite }
@keyframes blink { 50% { background: var(--yellow) } }
.evt h3 { display: flex; align-items: center; gap: 10px; margin: 12px 0 6px; font-size: 18px; font-weight: 400; line-height: 1.3 }
.when { margin: 0 0 10px; font-size: 12px; background: var(--paper); border: 1px dashed #c9c4b3; display: inline-block; padding: 2px 8px }
.desc { margin: 0 0 10px; font-size: 13px; line-height: 1.7 }
.link { border: 0; background: none; padding: 0; text-decoration: underline; cursor: pointer; font-size: 10px; color: var(--ink) }
.also { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin-top: 8px }

.near p { margin: 0 0 8px }
.nrow { display: grid; grid-template-columns: 1fr 1fr; gap: 10px }
.nb { display: grid; gap: 4px; text-align: left; padding: 8px 10px; border: var(--bd2); background: var(--white); box-shadow: 2px 2px 0 var(--ink); cursor: pointer }
.nb:hover { background: #fffbe8 }
.nt { display: flex; align-items: center; gap: 6px; font-size: 13px }

.otd { display: flex; flex-wrap: wrap; gap: 6px }
.otd .lbl { width: 100%; margin-top: 16px }
.otdi { display: flex; align-items: center; gap: 6px; border: var(--bd2); background: var(--yellow); padding: 3px 8px; font-size: 12px; cursor: pointer; box-shadow: 2px 2px 0 var(--ink) }
.y { font-size: 9px }
.wl { list-style: none; margin: 4px 0 0; padding: 0; width: 100%; border: var(--bd2); background: var(--white) }
.wl li + li { border-top: 1px dashed #c9c4b3 }
.wi { width: 100%; display: grid; grid-template-columns: 44px minmax(0, 1fr) auto; gap: 10px; align-items: center; padding: 6px 8px; border: 0; background: none; text-align: left; cursor: pointer }
.wi:hover { background: #fffbe8 }
.wi .y { color: var(--muted) }
.wt { font-size: 12px; line-height: 1.6 }
.wi img { width: 64px; height: 48px; object-fit: cover; border: var(--bd2) }
.src { width: 100%; margin: 4px 0 0; font-size: 10px; color: var(--muted) }
.desc.lead { font-size: 14px }

.line { position: relative; display: flex; gap: 6px; overflow-x: auto; padding: 4px 2px 10px; scrollbar-width: thin; scroll-snap-type: x proximity }
.node {
  flex: none; width: 92px; display: grid; justify-items: start; gap: 4px; padding: 6px; text-align: left;
  border: var(--bd2); background: #efece0; cursor: pointer; scroll-snap-align: start; color: var(--muted);
}
.node.past { background: var(--white); color: var(--ink) }
.node.on { background: var(--pink); color: var(--ink); box-shadow: 2px 2px 0 var(--ink) }
.node .nt { font-size: 11px; line-height: 1.35; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden }

.lb { position: fixed; inset: 0; z-index: 100; background: rgba(20, 20, 30, .82); display: grid; place-items: center; padding: 20px; cursor: zoom-out }
.lb figure { margin: 0; max-width: min(960px, 100%) }
.lb img { display: block; max-width: 100%; max-height: 80vh; border: 3px solid var(--white) }
.lb figcaption { color: #eee; font-size: 13px }

@media (max-width: 900px) {
  .ts { grid-template-columns: minmax(0, 1fr); grid-template-areas: "now" "cv" "hs" "wd"; padding: 12px; gap: 16px }
  .big { font-size: 20px }
}
@media (max-width: 520px) {
  .opts { grid-template-columns: minmax(0, 1fr); gap: 0 }
  .cities { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px }
  .nrow { grid-template-columns: minmax(0, 1fr) }
  .hd { display: none }
  .kv dt { padding: 6px 8px }
}
</style>
