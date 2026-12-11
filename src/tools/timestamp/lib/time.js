// 时间戳解析与格式化：秒 / 毫秒 / 微秒 / 纳秒自动识别，日期字符串按指定时区解释，输出各种格式

export const UNITS = [
  { value: 'auto', label: '自动' },
  { value: 's', label: '秒' },
  { value: 'ms', label: '毫秒' },
  { value: 'us', label: '微秒' },
  { value: 'ns', label: '纳秒' },
]
const PER_MS = { s: 1e-3, ms: 1, us: 1e3, ns: 1e6 } // 每毫秒是多少个该单位
const UNIT_NAME = { s: '秒', ms: '毫秒', us: '微秒', ns: '纳秒' }

export const LOCAL_TZ = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
export const ALL_TZ = (() => { try { return Intl.supportedValuesOf('timeZone') } catch { return [LOCAL_TZ, 'UTC'] } })()

/* ---------- 时区工具 ---------- */
const fmtCache = new Map()
function dtf(tz, opts) {
  const k = tz + JSON.stringify(opts)
  if (!fmtCache.has(k)) fmtCache.set(k, new Intl.DateTimeFormat('en-US', { timeZone: tz, ...opts }))
  return fmtCache.get(k)
}
// 某时区在某一刻的各字段
export function partsIn(tz, ms) {
  const p = {}
  for (const x of dtf(tz, { year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric', weekday: 'short', hourCycle: 'h23', era: 'short' }).formatToParts(ms)) p[x.type] = x.value
  let y = +p.year
  if (p.era === 'BC' || p.era === 'B') y = 1 - y
  const sub = ((ms % 1000) + 1000) % 1000
  return { y, mo: +p.month, d: +p.day, h: +p.hour % 24, mi: +p.minute, s: +p.second, ms: Math.floor(sub), wd: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday) }
}
// 时区偏移（分钟），如北京 +480
export function offsetOf(tz, ms) {
  const v = dtf(tz, { timeZoneName: 'longOffset' }).formatToParts(ms).find(x => x.type === 'timeZoneName')?.value || 'GMT'
  const m = /GMT([+-])(\d{1,2})(?::?(\d{2}))?/.exec(v)
  return m ? (m[1] === '-' ? -1 : 1) * (+m[2] * 60 + +(m[3] || 0)) : 0
}
export const offsetText = min => `UTC${min < 0 ? '−' : '+'}${String(Math.floor(Math.abs(min) / 60)).padStart(2, '0')}:${String(Math.abs(min) % 60).padStart(2, '0')}`
export function abbrOf(tz, ms) {
  return dtf(tz, { timeZoneName: 'short' }).formatToParts(ms).find(x => x.type === 'timeZoneName')?.value || ''
}
// 某时区的墙上时间 → 时间戳（毫秒）
export function wallToMs(tz, y, mo, d, h = 0, mi = 0, s = 0, ms = 0) {
  const dt = new Date(Date.UTC(2000, mo - 1, d, h, mi, s, ms))
  dt.setUTCFullYear(y) // 直接 Date.UTC 会把 0–99 年当成 1900 年代
  const wall = dt.getTime()
  let t = wall
  for (let i = 0; i < 3; i++) t = wall - offsetOf(tz, t) * 6e4 // 夏令时切换附近多迭代几次
  return t
}

/* ---------- 解析 ---------- */
// 返回 { ms, unit, exact(字符串原值，保留纳秒精度), kind: 'num'|'date', note } 或 { error }
export function parse(raw, { unit = 'auto', tz = LOCAL_TZ } = {}) {
  const s = String(raw ?? '').trim()
  if (!s) return null
  if (/^(now|现在)$/i.test(s)) return { ms: Date.now(), unit: 'ms', kind: 'now' }
  const num = s.replace(/[,_\s]/g, '')
  if (/^-?\d+(\.\d+)?$/.test(num)) {
    const int = num.replace(/^-/, '').split('.')[0].replace(/^0+(?=\d)/, '')
    let u = unit
    if (u === 'auto') u = int.length <= 11 ? 's' : int.length <= 14 ? 'ms' : int.length <= 17 ? 'us' : 'ns'
    const ms = Number(num) / PER_MS[u]
    if (!Number.isFinite(ms) || Math.abs(ms) > 8.64e15) return { error: '超出 JavaScript 能表示的时间范围（约 ±27 万年）' }
    return { ms, unit: u, kind: 'num', exact: num, note: unit === 'auto' ? `按${UNIT_NAME[u]}识别（${int.length} 位）` : '' }
  }
  // 2024-01-02 03:04:05.678 / 2024/1/2 / 2024年1月2日 3:04 / 带 Z 或 +08:00
  const m = /^(-?\d{1,6})[-/.年](\d{1,2})[-/.月](\d{1,2})日?(?:[ T]+(\d{1,2})[:时](\d{1,2})(?:[:分](\d{1,2})(?:[.,](\d{1,9}))?秒?)?)?\s*(Z|UTC|GMT|[+-]\d{2}:?\d{2})?$/i.exec(s)
  if (m) {
    const [, y, mo, d, h = 0, mi = 0, se = 0, frac = '', zone] = m
    if (+mo < 1 || +mo > 12 || +d < 1 || +d > 31 || +h > 23 || +mi > 59 || +se > 60) return { error: '日期或时间超出范围' }
    const msPart = +(frac + '000').slice(0, 3)
    let ms
    if (zone) {
      const off = /^(Z|UTC|GMT)$/i.test(zone) ? 0 : (zone[0] === '-' ? -1 : 1) * (+zone.slice(1, 3) * 60 + +zone.slice(-2))
      ms = wallToMs('UTC', +y, +mo, +d, +h, +mi, +se, msPart) - off * 6e4
    } else ms = wallToMs(tz, +y, +mo, +d, +h, +mi, +se, msPart)
    return { ms, unit: 'ms', kind: 'date', note: zone ? '' : `按 ${tz} 时区解释` }
  }
  const t = Date.parse(s)
  if (!Number.isNaN(t)) return { ms: t, unit: 'ms', kind: 'date', note: '按浏览器规则解析' }
  return { error: '认不出来：可以输入 10 / 13 / 16 / 19 位时间戳，或 2024-01-02 03:04:05 这样的日期' }
}

/* ---------- 格式化 ---------- */
const pad = (n, w = 2) => String(n).padStart(w, '0')
const WEEK = ['日', '一', '二', '三', '四', '五', '六']
const ZODIAC = '鼠牛虎兔龙蛇马羊猴鸡狗猪'
const STAR = [['摩羯座', 120], ['水瓶座', 219], ['双鱼座', 321], ['白羊座', 420], ['金牛座', 521], ['双子座', 622], ['巨蟹座', 723], ['狮子座', 823], ['处女座', 923], ['天秤座', 1024], ['天蝎座', 1123], ['射手座', 1222], ['摩羯座', 1232]]

function isoWeek(y, mo, d) {
  const t = new Date(Date.UTC(y, mo - 1, d)), day = t.getUTCDay() || 7
  t.setUTCDate(t.getUTCDate() + 4 - day)
  const y0 = new Date(Date.UTC(t.getUTCFullYear(), 0, 1))
  return { year: t.getUTCFullYear(), week: Math.ceil(((t - y0) / 864e5 + 1) / 7) }
}
function lunar(ms, tz) {
  try {
    const p = {}
    for (const x of new Intl.DateTimeFormat('zh-u-ca-chinese', { timeZone: tz, year: 'numeric', month: 'long', day: 'numeric' }).formatToParts(ms)) p[x.type] = x.value
    const day = +p.day, D = ['初', '十', '廿', '三']
    const n = '一二三四五六七八九十'
    const dayText = day === 10 ? '初十' : day === 20 ? '二十' : day === 30 ? '三十' : D[Math.floor(day / 10)] + n[(day % 10) - 1]
    const month = p.month.replace('十一月', '冬月').replace('十二月', '腊月').replace(/^一月$/, '正月')
    const y = +p.relatedYear
    return `${p.yearName || ''}年（${ZODIAC[((y - 2020) % 12 + 12) % 12]}年）${month}${dayText}`
  } catch { return '' }
}
const rtf = typeof Intl.RelativeTimeFormat === 'function' ? new Intl.RelativeTimeFormat('zh', { numeric: 'auto' }) : null
export function relative(ms, now = Date.now()) {
  const diff = (ms - now) / 1000, a = Math.abs(diff)
  if (a < 1) return '就是现在'
  const steps = [[60, 'second', 1], [3600, 'minute', 60], [86400, 'hour', 3600], [86400 * 30, 'day', 86400], [86400 * 365, 'month', 86400 * 30], [Infinity, 'year', 86400 * 365]]
  for (const [lim, u, div] of steps) if (a < lim) return rtf ? rtf.format(Math.round(diff / div), u) : `${Math.round(diff / div)} ${u}`
  return ''
}
export function span(ms, now = Date.now()) {
  let a = Math.abs(ms - now) / 1000
  const d = Math.floor(a / 86400); a -= d * 86400
  const h = Math.floor(a / 3600); a -= h * 3600
  const mi = Math.floor(a / 60), s = Math.floor(a - mi * 60)
  return `${ms >= now ? '还有' : '已过去'} ${d.toLocaleString()} 天 ${h} 小时 ${mi} 分 ${s} 秒`
}

const NS = { s: 1000000000n, ms: 1000000n, us: 1000n, ns: 1n }
const floorDiv = (a, b) => (a >= 0n ? a / b : -((-a + b - 1n) / b))
function bigStamp(ms, exact, unit, want) {
  // 输入是整数时全程用 BigInt 换算，纳秒 / 微秒不丢精度；否则从毫秒浮点数换算
  const ns = exact && !exact.includes('.') ? BigInt(exact) * NS[unit] : BigInt(Math.round(ms * 1e6))
  return String(floorDiv(ns, NS[want]))
}

// 返回 [[分组, 名称, 值, 说明?]]
export function formats(r, tz) {
  const ms = r.ms, P = partsIn(tz, ms), off = offsetOf(tz, ms)
  const date = `${P.y < 0 ? '-' + pad(-P.y, 4) : pad(P.y, 4)}-${pad(P.mo)}-${pad(P.d)}`
  const time = `${pad(P.h)}:${pad(P.mi)}:${pad(P.s)}`
  const offIso = off === 0 ? 'Z' : `${off < 0 ? '-' : '+'}${pad(Math.floor(Math.abs(off) / 60))}:${pad(Math.abs(off) % 60)}`
  const d = new Date(ms)
  const valid = !Number.isNaN(d.getTime())
  const w = isoWeek(P.y, P.mo, P.d)
  const doy = Math.round((Date.UTC(P.y, P.mo - 1, P.d) - Date.UTC(P.y, 0, 1)) / 864e5) + 1
  const md = P.mo * 100 + P.d
  const star = STAR.find(([, end]) => md < end)?.[0]
  const h12 = P.h < 6 ? '凌晨' : P.h < 12 ? '上午' : P.h < 13 ? '中午' : P.h < 18 ? '下午' : '晚上'
  return [
    ['时间戳', '秒', bigStamp(ms, r.exact, r.unit, 's')],
    ['时间戳', '毫秒', bigStamp(ms, r.exact, r.unit, 'ms')],
    ['时间戳', '微秒', bigStamp(ms, r.exact, r.unit, 'us')],
    ['时间戳', '纳秒', bigStamp(ms, r.exact, r.unit, 'ns')],
    ['日期', '标准格式', `${date} ${time}`],
    ['日期', '带毫秒', `${date} ${time}.${pad(P.ms, 3)}`],
    ['日期', 'ISO 8601', `${date}T${time}.${pad(P.ms, 3)}${offIso}`],
    ['日期', 'UTC（ISO）', valid ? d.toISOString() : ''],
    ['日期', 'RFC 2822 / HTTP', valid ? d.toUTCString() : '', 'HTTP 头、Cookie 过期时间用这种'],
    ['日期', '中文', `${P.y}年${P.mo}月${P.d}日 星期${WEEK[P.wd]} ${h12} ${P.h % 12 || 12}:${pad(P.mi)}:${pad(P.s)}`],
    ['日期', '农历', lunar(ms, tz)],
    ['信息', '星期', `星期${WEEK[P.wd]}${P.wd === 0 || P.wd === 6 ? '（周末）' : ''}`],
    ['信息', 'ISO 周', `${w.year} 年第 ${w.week} 周`],
    ['信息', '一年中', `第 ${doy} 天 · 第 ${Math.ceil(P.mo / 3)} 季度`],
    ['信息', '星座', star || ''],
    ['信息', '时区', `${tz} · ${offsetText(off)}${abbrOf(tz, ms) && !/^GMT/.test(abbrOf(tz, ms)) ? ' · ' + abbrOf(tz, ms) : ''}`],
    ['信息', '距现在', `${relative(ms)} · ${span(ms)}`],
    ['开发', 'Excel 序列号', ((ms / 864e5) + 25569 + off / 1440).toFixed(6).replace(/\.?0+$/, ''), 'Excel / WPS 里的日期数值（按所选时区）'],
    ['开发', 'JS 代码', `new Date(${Math.floor(ms)})`],
    ['开发', 'SQL', `'${date} ${time}'`],
  ]
}
