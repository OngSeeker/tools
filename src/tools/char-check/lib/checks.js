// 字符检测：每个检测项返回要在原文里标出的区间（UTF-16 下标），修复时按区间替换
// mark: { s, e, tip, to?, soft? }  to = 修复时替换成的文本（undefined 表示不改）；soft = 只画下划线的提示性标记

const seg = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter('zh', { granularity: 'grapheme' }) : null
const LIMIT = 20000

export const hex = cp => 'U+' + cp.toString(16).toUpperCase().padStart(4, '0')

/* ---------- 字符名 ---------- */
const NAMES = {
  0x200B: ['ZWSP', '零宽空格'], 0x200C: ['ZWNJ', '零宽非连接符'], 0x200D: ['ZWJ', '零宽连接符'],
  0x2060: ['WJ', '单词连接符'], 0xFEFF: ['BOM', '字节顺序标记 / 零宽不换行空格'], 0x00AD: ['SHY', '软连字符'],
  0x180E: ['MVS', '蒙古文元音分隔符'], 0x034F: ['CGJ', '组合用字形连接符'],
  0x115F: ['HCF', '韩文初声填充符'], 0x1160: ['HJF', '韩文中声填充符'], 0x3164: ['HF', '韩文填充符'], 0xFFA0: ['HWHF', '半角韩文填充符'],
  0x2061: ['FA', '不可见函数应用'], 0x2062: ['IT', '不可见乘号'], 0x2063: ['IS', '不可见分隔符'], 0x2064: ['IP', '不可见加号'],
  0x200E: ['LRM', '从左到右标记'], 0x200F: ['RLM', '从右到左标记'], 0x061C: ['ALM', '阿拉伯字母标记'],
  0x202A: ['LRE', '从左到右嵌入'], 0x202B: ['RLE', '从右到左嵌入'], 0x202C: ['PDF', '方向格式结束'],
  0x202D: ['LRO', '从左到右覆盖'], 0x202E: ['RLO', '从右到左覆盖（可让文字倒序显示）'],
  0x2066: ['LRI', '从左到右隔离'], 0x2067: ['RLI', '从右到左隔离'], 0x2068: ['FSI', '首强字符隔离'], 0x2069: ['PDI', '方向隔离结束'],
  0x00A0: ['NBSP', '不换行空格'], 0x1680: ['OGSP', '欧甘空格'], 0x2000: ['NQSP', 'En Quad 空格'], 0x2001: ['MQSP', 'Em Quad 空格'],
  0x2002: ['ENSP', '半身空格'], 0x2003: ['EMSP', '全身空格'], 0x2004: ['3MSP', '三分之一空格'], 0x2005: ['4MSP', '四分之一空格'],
  0x2006: ['6MSP', '六分之一空格'], 0x2007: ['FSP', '数字空格'], 0x2008: ['PSP', '标点空格'], 0x2009: ['THSP', '窄空格'],
  0x200A: ['HSP', '极窄空格'], 0x202F: ['NNBSP', '窄不换行空格'], 0x205F: ['MMSP', '数学中等空格'], 0x3000: ['IDSP', '全角空格'],
  0x2028: ['LSEP', '行分隔符'], 0x2029: ['PSEP', '段落分隔符'], 0xFFFD: ['FFFD', '替换字符（解码失败留下的乱码）'],
  0x0000: ['NUL', '空字符'], 0x0007: ['BEL', '响铃'], 0x0008: ['BS', '退格'], 0x000B: ['VT', '垂直制表符'], 0x000C: ['FF', '换页符'],
  0x001B: ['ESC', '转义符'], 0x007F: ['DEL', '删除符'], 0x0009: ['TAB', '制表符'], 0x000A: ['LF', '换行'], 0x000D: ['CR', '回车'],
}
export function nameOf(cp) {
  if (NAMES[cp]) return NAMES[cp]
  if (cp >= 0xFE00 && cp <= 0xFE0F) return ['VS' + (cp - 0xFE00 + 1), '变体选择符']
  if (cp >= 0xE0100 && cp <= 0xE01EF) return ['VS' + (cp - 0xE0100 + 17), '变体选择符']
  if (cp >= 0xE0000 && cp <= 0xE007F) return ['TAG', '标签字符' + (cp >= 0xE0020 && cp < 0xE007F ? `（隐藏的「${String.fromCharCode(cp - 0xE0000)}」）` : '')]
  if (cp < 0x20 || (cp >= 0x7F && cp <= 0x9F)) return ['C' + cp.toString(16).toUpperCase(), '控制字符']
  if (cp >= 0xE000 && cp <= 0xF8FF) return ['PUA', '私用区字符']
  if (cp >= 0xD800 && cp <= 0xDFFF) return ['SUR', '落单的代理项（残缺字符）']
  return null
}
const desc = str => [...str].slice(0, 4).map(c => { const cp = c.codePointAt(0); const n = nameOf(cp); return hex(cp) + (n ? ' ' + n[1] : '') }).join(' + ') + ([...str].length > 4 ? ' …' : '')

/* 把看不见的字符变成看得见的记号，用在上下文预览里 */
const INVIS_ONE = /[\p{Cf}\p{Cc}\p{Zs}\p{Zl}\p{Zp}ᅟᅠㅤﾠ͏︀-️\u{E0100}-\u{E01EF}\u180e]/u
export function visualize(str, spaces) {
  let out = ''
  for (const c of str) {
    const cp = c.codePointAt(0)
    if (c === ' ') out += spaces ? '·' : ' '
    else if (c === '\n') out += spaces ? '↵' : ' '
    else if (c === '\t') out += spaces ? '→' : ' '
    else if (INVIS_ONE.test(c)) out += `⟨${nameOf(cp)?.[0] || hex(cp)}⟩`
    else out += c
  }
  return out
}

/* ---------- 工具函数 ---------- */
function scan(text, re, fn) {
  const out = []
  re.lastIndex = 0
  let m
  while ((m = re.exec(text))) {
    if (!m[0].length) { re.lastIndex++; continue }
    const r = fn ? fn(m) : {}
    if (r === false) continue
    if (Array.isArray(r)) out.push(...r)
    else out.push({ s: m.index, e: m.index + m[0].length, ...r })
    if (out.length >= LIMIT) break
  }
  return out
}
function inEmoji(text, i) {
  if (!seg) return false
  const g = seg.segment(text).containing(i)
  return !!g && /\p{Extended_Pictographic}|⃣|\p{Regional_Indicator}/u.test(g.segment)
}
const count = (t, re) => { re.lastIndex = 0; let n = 0; while (re.exec(t)) n++; return n }

// 按区间替换；区间重叠时保留靠前的
export function applyMarks(text, marks) {
  const ms = marks.filter(m => m.to !== undefined).sort((a, b) => a.s - b.s)
  let out = '', p = 0
  for (const m of ms) {
    if (m.s < p) continue
    out += text.slice(p, m.s) + m.to
    p = m.e
  }
  return out + text.slice(p)
}

const CJK = '\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}'
const HAN_RE = /\p{Script=Han}/u
const FW_PUNCT = { ',': '，', '.': '。', ';': '；', ':': '：', '!': '！', '?': '？', '(': '（', ')': '）' }
const HW_PUNCT = { '，': ',', '。': '.', '；': ';', '：': ':', '！': '!', '？': '?' }
const HOMO = {
  а: 'a', е: 'e', о: 'o', р: 'p', с: 'c', у: 'y', х: 'x', і: 'i', ј: 'j', ѕ: 's', ԁ: 'd', ԛ: 'q', ԝ: 'w', һ: 'h', ӏ: 'l', ɡ: 'g',
  А: 'A', В: 'B', Е: 'E', К: 'K', М: 'M', Н: 'H', О: 'O', Р: 'P', С: 'C', Т: 'T', Х: 'X', І: 'I', Ј: 'J', Ѕ: 'S',
  ο: 'o', ν: 'v', ι: 'i', κ: 'k', τ: 't', υ: 'u', ρ: 'p', α: 'a',
  Α: 'A', Β: 'B', Ε: 'E', Ζ: 'Z', Η: 'H', Ι: 'I', Κ: 'K', Μ: 'M', Ν: 'N', Ο: 'O', Ρ: 'P', Τ: 'T', Υ: 'Y', Χ: 'X',
}

/* ---------- 检测项 ---------- */
// level: 有结果时的级别；warn = 多半是问题，info = 仅提示
export const CHECKS = [
  {
    id: 'invisible', name: '零宽 / 不可见字符', color: '#ff3b3b', level: 'warn', safe: true,
    desc: '零宽空格、零宽连接符、BOM、软连字符、变体选择符等。看不见，但会让比对、搜索、账号密码、接口校验出错',
    fixes: [{ label: '删除', all: true }],
    run(t) {
      return scan(t, /[\u200b-\u200d\u2060-\u2064\ufeff\u00ad\u180e͏ᅟᅠㅤﾠ︀-️\u{E0100}-\u{E01EF}]/gu, m => {
        if (/[\u200d︎️]/.test(m[0]) && inEmoji(t, m.index)) return false // Emoji 组合里的 ZWJ / VS16 是正常的
        return { tip: desc(m[0]), to: '' }
      })
    },
  },
  {
    id: 'tags', name: '隐藏的标签字符', color: '#d1009a', level: 'warn', safe: true,
    desc: 'Unicode 标签字符（U+E0000 段）完全不可见，却能夹带一整段英文，常被用来藏水印或给 AI 的隐藏指令',
    fixes: [{ label: '删除', all: true }],
    run(t) {
      return scan(t, /[\u{E0000}-\u{E007F}]+/gu, m => {
        if (inEmoji(t, m.index)) return false // 英格兰 / 苏格兰旗帜 Emoji 用到标签字符
        const hidden = [...m[0]].map(c => c.codePointAt(0) - 0xE0000).filter(c => c >= 0x20 && c < 0x7F).map(c => String.fromCharCode(c)).join('')
        return { tip: `${[...m[0]].length} 个标签字符` + (hidden ? `，藏着「${hidden}」` : ''), to: '' }
      })
    },
    summary(marks) {
      const s = marks.map(m => m.tip.match(/藏着「(.*)」$/)?.[1]).filter(Boolean)
      return s.length ? '解码出的隐藏内容：' + s.map(x => `「${x}」`).join('、') : ''
    },
  },
  {
    id: 'bidi', name: '文字方向控制符', color: '#ff7a00', level: 'warn', safe: true,
    desc: 'RLO、LRE、RLI 等双向控制符，能让文字倒着显示、让代码看起来和实际不一样（Trojan Source），也常混在文件名里伪装扩展名',
    fixes: [{ label: '删除', all: true }],
    run: t => scan(t, /[\u200e\u200f\u061c\u202a-\u202e\u2066-\u2069]/gu, m => ({ tip: desc(m[0]), to: '' })),
  },
  {
    id: 'control', name: '控制字符', color: '#8a2be2', level: 'warn', safe: true,
    desc: 'NUL、退格、ESC、DEL 等 C0 / C1 控制字符，以及 U+2028 / U+2029 行段分隔符（会让 JSON 嵌进 JS 时报错）',
    fixes: [{ label: '删除', all: true }],
    run: t => scan(t, /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F-\x9F\u2028\u2029]/gu, m => ({ tip: desc(m[0]), to: /[\u2028\u2029]/.test(m[0]) ? '\n' : '' })),
  },
  {
    id: 'spaces', name: '特殊空格', color: '#0098d8', level: 'warn', safe: true,
    desc: '不换行空格 NBSP、全角空格、各种宽度的 Unicode 空格。看着像普通空格，但 trim、split、搜索都认不出来',
    fixes: [{ label: '换成普通空格', all: true }],
    run: t => scan(t, /[\u00a0\u1680\u2000-\u200a\u202f\u205f\u3000]/gu, m => ({ tip: desc(m[0]), to: ' ' })),
  },
  {
    id: 'mixed', name: '中英混排', color: '#2f6bff', level: 'info',
    desc: '标出中文里夹的英文和数字，并检查中英之间有没有空格、是否统一',
    fixes: [{ label: '中英间加空格', key: 'add' }, { label: '去掉中英间空格', key: 'del' }],
    run(t) {
      if (!HAN_RE.test(t)) return []
      const out = scan(t, /[A-Za-z][A-Za-z0-9]*(?:[ '’.\-_/&+][A-Za-z0-9]+)*|\d+(?:[.,:%]\d+)*%?/g, () => ({ tip: '中文里的英文 / 数字', soft: true }))
      const re = new RegExp(`([${CJK}])([A-Za-z0-9])|([A-Za-z0-9])([${CJK}])`, 'gu')
      let m
      while ((m = re.exec(t)) && out.length < LIMIT) {
        const a = m[1] || m[3]
        out.push({ s: m.index, e: m.index + m[0].length, tip: '中英之间没有空格', to: m[0].replace(a, a + ' '), key: 'add' })
        re.lastIndex = m.index + a.length
      }
      const re2 = new RegExp(`([${CJK}]) +([A-Za-z0-9])|([A-Za-z0-9]) +([${CJK}])`, 'gu')
      while ((m = re2.exec(t)) && out.length < LIMIT) {
        const a = m[1] || m[3], b = m[2] || m[4]
        out.push({ s: m.index, e: m.index + m[0].length, tip: '中英之间有空格', to: a + b, key: 'del', soft: true })
        re2.lastIndex = m.index + m[0].length - b.length
      }
      return out
    },
    count: marks => marks.filter(m => m.key === 'add').length,
    summary(marks, t) {
      const runs = marks.filter(m => m.soft && !m.key).length
      if (!runs) return HAN_RE.test(t) ? '纯中文，没有夹英文' : '没有中文'
      const add = marks.filter(m => m.key === 'add').length, del = marks.filter(m => m.key === 'del').length
      return `中英混合：中文里有 ${runs} 段英文 / 数字；中英交界 ${add} 处没空格、${del} 处有空格` + (add && del ? '，间距不统一' : add ? '' : '，间距统一')
    },
    levelOf: marks => (marks.some(m => m.key === 'add') && marks.some(m => m.key === 'del') ? 'warn' : marks.length ? 'info' : 'ok'),
  },
  {
    id: 'punct', name: '中英文标点混用', color: '#e0a100', level: 'warn',
    desc: '中文句子里用了半角 , . ; : ! ? ( )，或英文句子里用了全角，。；：！？',
    fixes: [{ label: '按语境统一', all: true }],
    run(t) {
      // 前面是中文，或后面紧跟中文（如「30%!另外」）
      const a = scan(t, new RegExp(`(?<=[${CJK}])([,;:!?]|\\.(?![\\w./]))[ ]?|[,;:!?](?=[${CJK}])|(?<=[${CJK}])\\(|\\)(?=[${CJK}])`, 'gu'),
        m => ({ tip: `中文里用了半角「${m[0].trim()}」`, to: FW_PUNCT[m[0].trim()] }))
      // 英文后面的全角标点：后面接着英文，或者整行都没有中文（句末的「English。」）
      const cjkLine = new RegExp(`[${CJK}]`, 'u')
      const b = scan(t, /(?<=[A-Za-z0-9])([，。；：！？])( ?)/gu, m => {
        const end = m.index + m[0].length, next = t[end] || ''
        const line = t.slice(t.lastIndexOf('\n', m.index) + 1, (t.indexOf('\n', m.index) + 1 || t.length + 1) - 1)
        if (!/[A-Za-z]/.test(next) && cjkLine.test(line)) return false
        return { tip: `英文里用了全角「${m[1]}」`, to: HW_PUNCT[m[1]] + (/[A-Za-z]/.test(next) ? ' ' : '') }
      })
      return a.concat(b)
    },
  },
  {
    id: 'fullwidth', name: '全角字母数字', color: '#00a884', level: 'warn', safe: true,
    desc: '全角的 ＡＢＣ、１２３，长得像但和半角不是同一个字符，账号、编号、价格里很常见',
    fixes: [{ label: '转半角', all: true }],
    run: t => scan(t, /[０-９Ａ-Ｚａ-ｚ]+/gu, m => ({
      tip: `全角「${m[0]}」`, to: m[0].replace(/./gu, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)),
    })),
  },
  {
    id: 'homoglyph', name: '形近字母混用', color: '#c2410c', level: 'warn', safe: true,
    desc: '英文单词里混进了长得一样的西里尔 / 希腊字母（如 раypal 里的 р、а），常见于钓鱼链接和刷屏绕过',
    fixes: [{ label: '换成英文字母', all: true }],
    run(t) {
      return scan(t, /[\p{L}\p{M}]+/gu, m => {
        const w = m[0]
        if (!/\p{Script=Latin}/u.test(w) || !/[\p{Script=Cyrillic}\p{Script=Greek}]/u.test(w)) return false
        const r = []
        let i = 0
        for (const c of w) {
          if (/[\p{Script=Cyrillic}\p{Script=Greek}]/u.test(c)) {
            const script = /\p{Script=Greek}/u.test(c) ? '希腊' : '西里尔'
            r.push({ s: m.index + i, e: m.index + i + c.length, tip: `「${w}」里的「${c}」是${script}字母 ${hex(c.codePointAt(0))}`, to: HOMO[c] })
          }
          i += c.length
        }
        return r
      })
    },
  },
  {
    id: 'combining', name: '组合字符 / 未规范化', color: '#7c3aed', level: 'warn',
    desc: '分解形式的 é（e + ◌́）和合成的 é 看着一样但不相等；叠了很多附加符的「Zalgo 乱码字」也在这里',
    fixes: [{ label: '规范化（NFC）', all: true }],
    run(t) {
      if (!seg || !/\p{M}/u.test(t)) return []
      const out = []
      for (const g of seg.segment(t)) {
        const s = g.segment
        if (!/\p{M}/u.test(s)) continue
        const marks = s.match(/\p{M}/gu).length, nfc = s.normalize('NFC')
        if (nfc === s && marks <= 3) continue
        let to = nfc
        if (marks > 3) { let k = 0; to = nfc.replace(/\p{M}/gu, c => (++k <= 2 ? c : '')) }
        out.push({ s: g.index, e: g.index + s.length, tip: marks > 3 ? `叠了 ${marks} 个附加符` : '未规范化：' + desc(s), to })
        if (out.length >= LIMIT) break
      }
      return out
    },
  },
  {
    id: 'garbled', name: '乱码 / 无效字符', color: '#b91c1c', level: 'warn',
    desc: '解码失败留下的 �、私用区字符、残缺的代理项，以及「锟斤拷」「烫烫烫」「Ã©」这类典型编码错乱',
    fixes: [{ label: '删除乱码字符', all: true }],
    run(t) {
      const a = scan(t, /�+|[\ue000-\uf8ff﷐-﷯￾￿]|(?:锟斤拷)+|(?:烫){3,}|(?:屯){3,}|(?:Ã[\u0080-¿]|â€[\u0080-¿‘-„™œ˜¦]|Â[\u00a0-¿])+/gu, m => {
        const c = m[0]
        if (c[0] === '�') return { tip: `${c.length} 个替换字符 U+FFFD（解码失败）`, to: '' }
        if (/^[\ue000-\uf8ff]$/.test(c)) return { tip: `私用区字符 ${hex(c.codePointAt(0))}（图标字体或乱码）` }
        if (/^[﷐-﷯￾￿]$/.test(c)) return { tip: `非字符 ${hex(c.codePointAt(0))}`, to: '' }
        if (/^(锟斤拷)+$/.test(c)) return { tip: '「锟斤拷」：UTF-8 的 � 被当成 GBK 解码' }
        if (/^烫+$/.test(c)) return { tip: '「烫烫烫」：未初始化的栈内存（0xCC）' }
        if (/^屯+$/.test(c)) return { tip: '「屯屯屯」：未初始化的堆内存（0xCD）' }
        return { tip: '疑似 UTF-8 被当成 Latin-1 解码' }
      })
      const b = scan(t, /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, m => ({ tip: `落单的代理项 ${hex(m[0].charCodeAt(0))}`, to: '' }))
      return a.concat(b)
    },
  },
  {
    id: 'whitespace', name: '多余空白', color: '#64748b', level: 'info',
    desc: '行尾空格、句中连续空格、开头的空白、连续 2 行以上的空行',
    fixes: [{ label: '清理', all: true }],
    run(t) {
      return [
        ...scan(t, /^[\s\u3000]+/gu, () => ({ tip: '开头的空白', to: '' })),
        ...scan(t, /[ \t\u3000]+(?=\n|$)/g, () => ({ tip: '行尾空格', to: '' })),
        ...scan(t, /(?<=\S) {2,}(?=\S)/g, m => ({ tip: `连续 ${m[0].length} 个空格`, to: ' ' })),
        ...scan(t, /\n(?:[ \t]*\n){2,}/g, m => ({ tip: `连续 ${count(m[0], /\n/g) - 1} 个空行`, to: '\n\n' })),
        ...scan(t, /\s+$/g, m => (m.index === 0 ? false : { tip: '结尾的空白', to: '' })),
      ]
    },
  },
  {
    id: 'emoji', name: 'Emoji 表情', color: '#f59e0b', level: 'info',
    desc: 'Emoji 在很多数据库（utf8 而非 utf8mb4）、短信、旧系统里存不进去或显示成方块',
    fixes: [{ label: '删除 Emoji', all: true }],
    run: t => scan(t, /(?:\p{Emoji_Presentation}|\p{Extended_Pictographic}️|[0-9#*]️?⃣)(?:[\u{1F3FB}-\u{1F3FF}]|️|⃣|\u200d\p{Extended_Pictographic}️?|[\u{E0020}-\u{E007F}])*/gu,
      m => ({ tip: `Emoji ${m[0]}（${[...m[0]].length} 个码点）`, to: '' })),
  },
]

export function runChecks(text) {
  const res = {}
  for (const c of CHECKS) {
    const marks = c.run(text)
    const n = c.count ? c.count(marks) : marks.length
    res[c.id] = {
      marks,
      count: n,
      capped: marks.length >= LIMIT,
      level: c.levelOf ? c.levelOf(marks) : n ? c.level : 'ok',
      summary: c.summary ? c.summary(marks, text) : '',
    }
  }
  return res
}

export function fixText(text, check, marks, key) {
  return applyMarks(text, marks.filter(m => (key ? m.key === key : !m.key || m.key === 'add')))
}

/* ---------- 统计 ---------- */
// 宽字符：汉字、假名、韩文、全角符号、中文引号省略号破折号、Emoji，「中文算 2」时按 2 计
const WIDE = /^(?:[ᄀ-ᅟ⺀-〾ぁ-㏿㐀-䶿一-鿿ꀀ-꓏가-힣豈-﫿︰-﹏！-｠￠-￦‘’“”…—·\u{20000}-\u{3FFFD}]|\p{Emoji_Presentation}|\p{Extended_Pictographic}️)/u
const WS = /^\s+$/u
export function stats(t) {
  const gs = seg ? Array.from(seg.segment(t), g => g.segment) : Array.from(t)
  let c1 = 0, c2 = 0, c1n = 0, c2n = 0
  for (const g of gs) {
    const w = WIDE.test(g) ? 2 : 1
    c1++; c2 += w
    if (!WS.test(g)) { c1n++; c2n += w }
  }
  const han = count(t, /\p{Script=Han}/gu)
  const kana = count(t, /[\p{Script=Hiragana}\p{Script=Katakana}]/gu)
  const words = count(t, /[A-Za-z]+(?:['’][A-Za-z]+)*/g)
  const numbers = count(t, /\d+(?:[.,]\d+)*/g)
  let cp = 0
  for (const _ of t) cp++ // eslint-disable-line no-unused-vars
  const lines = t ? t.split('\n') : []
  return {
    c1, c2, c1n, c2n,
    words: han + kana + count(t, /[\p{Script=Hangul}]+|(?:(?![\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}])[\p{L}\p{N}\p{M}])+(?:['’.\-](?:(?![\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}])[\p{L}\p{N}])+)*/gu),
    han, kana,
    hangul: count(t, /\p{Script=Hangul}/gu),
    latin: count(t, /[A-Za-z]/g),
    enWords: words,
    digits: count(t, /\d/g),
    numbers,
    cnPunct: count(t, /[、-〃〈-】〔-〟！-／：-＠［-｀｛-･‘-‟…—·]/gu),
    enPunct: count(t, /[!-/:-@[-`{-~]/g),
    spaces: count(t, /[^\S\n]/gu),
    newlines: count(t, /\n/g),
    lines: lines.length,
    paras: lines.filter(l => l.trim()).length,
    emoji: count(t, /\p{Emoji_Presentation}|\p{Extended_Pictographic}️/gu),
    utf8: new TextEncoder().encode(t).length,
    utf16: t.length,
    cp,
    graphemes: gs.length,
  }
}

/* ---------- 单个字符信息 ---------- */
export function charInfo(ch) {
  const cp = ch.codePointAt(0)
  const n = nameOf(cp)
  let kind
  if (n) kind = n[1]
  else if (/\p{Script=Han}/u.test(ch)) kind = '汉字'
  else if (/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(ch)) kind = '日文假名'
  else if (/\p{Script=Hangul}/u.test(ch)) kind = '韩文'
  else if (/[A-Za-z]/.test(ch)) kind = '英文字母'
  else if (/\d/.test(ch)) kind = '数字'
  else if (/[！-～]/.test(ch)) kind = '全角字符'
  else if (/\p{Script=Cyrillic}/u.test(ch)) kind = '西里尔字母'
  else if (/\p{Script=Greek}/u.test(ch)) kind = '希腊字母'
  else if (/\p{Extended_Pictographic}/u.test(ch)) kind = 'Emoji'
  else if (/\p{P}/u.test(ch)) kind = '标点'
  else if (/\p{S}/u.test(ch)) kind = '符号'
  else if (/\p{M}/u.test(ch)) kind = '组合附加符'
  else if (/\p{L}/u.test(ch)) kind = '字母'
  else if (/\s/.test(ch)) kind = '空白'
  else kind = '其他'
  const bytes = Array.from(new TextEncoder().encode(ch), b => b.toString(16).toUpperCase().padStart(2, '0')).join(' ')
  return { cps: [...ch].map(c => hex(c.codePointAt(0))).join(' '), kind, bytes, wide: WIDE.test(ch) ? 2 : 1, show: visualize(ch, true) }
}

export function graphemeAt(t, i) {
  if (i >= t.length) return ''
  if (!seg) return String.fromCodePoint(t.codePointAt(i))
  return seg.segment(t).containing(i)?.segment || ''
}
