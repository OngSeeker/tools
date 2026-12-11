// 首页节日装饰：按日期自动选出当前的节日，不在节日期间返回 null
// 圣诞：12/1 – 12/28；元旦：12/29 – 1/3；春节：腊月廿三（小年）– 正月十五（元宵）
// 预览：首页地址加 ?fest=xmas / newyear / spring，比如 #/?fest=spring

const ZODIAC = '鼠牛虎兔龙蛇马羊猴鸡狗猪'
// 农历换算不可用时（很旧的浏览器）用的春节公历日期
const CNY = { 2026: '02-17', 2027: '02-06', 2028: '01-26', 2029: '02-13', 2030: '02-03', 2031: '01-23', 2032: '02-11', 2033: '01-31', 2034: '02-19', 2035: '02-08', 2036: '01-28', 2037: '02-15', 2038: '02-04' }

// 返回 { year: 农历新年的公历年份, zodiac } 或 null（不在春节期间）
function spring(d) {
  try {
    const parts = new Intl.DateTimeFormat('zh-u-ca-chinese', { year: 'numeric', month: 'numeric', day: 'numeric' }).formatToParts(d)
    const get = t => parts.find(p => p.type === t)?.value
    const y = +get('relatedYear'), m = get('month'), day = parseInt(get('day'), 10)
    if (y && m && day) {
      if (m === '腊月' && day >= 23) return info(y + 1)
      if (m === '正月' && day <= 15) return info(y)
      return null
    }
  } catch { /* 不支持农历，走下面的表 */ }
  for (const [y, md] of Object.entries(CNY)) {
    const ny = new Date(`${y}-${md}T00:00:00`), diff = Math.floor((d - ny) / 864e5)
    if (diff >= -7 && diff <= 14) return info(+y)
  }
  return null
}
const info = y => ({ year: y, zodiac: ZODIAC[((y - 2020) % 12 + 12) % 12] })

export function festivalOf(d = new Date(), force = '') {
  const m = d.getMonth() + 1, day = d.getDate()
  const nyYear = m === 12 ? d.getFullYear() + 1 : d.getFullYear()
  const sp = spring(d)
  if (force === 'xmas' || (!force && m === 12 && day <= 28)) return { id: 'xmas' }
  if (force === 'newyear' || (!force && ((m === 12 && day >= 29) || (m === 1 && day <= 3)))) return { id: 'newyear', year: nyYear }
  if (force === 'spring' || (!force && sp)) return { id: 'spring', ...(sp || info(nyYear)) }
  return null
}
