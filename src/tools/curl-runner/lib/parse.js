// curl 命令解析：支持 bash / zsh 写法与 Chrome「复制为 cURL (cmd)」的 Windows 写法

/** 把命令行切成参数数组（单引号、双引号、$'…'、反斜杠续行、^ 转义） */
export function tokenize(src) {
  let s = String(src).trim()
  const isCmd = /\^\s*\r?\n/.test(s) || /\^"/.test(s)
  if (isCmd) {
    // Windows cmd：^ 是转义符，行尾 ^ 是续行
    s = s.replace(/\^\s*\r?\n/g, ' ').replace(/\^(.)/g, '$1')
  }
  s = s.replace(/\\\r?\n/g, ' ') // bash 续行
  const out = []
  let i = 0, cur = '', has = false
  const push = () => { if (has) out.push(cur); cur = ''; has = false }
  while (i < s.length) {
    const c = s[i]
    if (/\s/.test(c)) { push(); i++; continue }
    has = true
    if (c === "'") {
      const j = s.indexOf("'", i + 1)
      if (j < 0) throw new Error('单引号没有闭合')
      cur += s.slice(i + 1, j); i = j + 1; continue
    }
    if (c === '$' && s[i + 1] === "'") {
      i += 2
      while (i < s.length && s[i] !== "'") {
        if (s[i] === '\\') {
          const n = s[i + 1]
          const map = { n: '\n', t: '\t', r: '\r', '\\': '\\', "'": "'", '"': '"', '0': '\0' }
          if (n === 'x') { cur += String.fromCharCode(parseInt(s.substr(i + 2, 2), 16)); i += 4; continue }
          if (n === 'u') { cur += String.fromCharCode(parseInt(s.substr(i + 2, 4), 16)); i += 6; continue }
          cur += map[n] ?? n; i += 2; continue
        }
        cur += s[i++]
      }
      if (i >= s.length) throw new Error("$'…' 没有闭合")
      i++; continue
    }
    if (c === '"') {
      i++
      while (i < s.length && s[i] !== '"') {
        if (s[i] === '\\' && (isCmd ? s[i + 1] === '"' : '"\\$`'.includes(s[i + 1]))) { cur += s[i + 1]; i += 2; continue }
        cur += s[i++]
      }
      if (i >= s.length) throw new Error('双引号没有闭合')
      i++; continue
    }
    if (c === '\\' && !isCmd && i + 1 < s.length) { cur += s[i + 1]; i += 2; continue }
    cur += c; i++
  }
  push()
  return out
}

// 需要一个参数值的选项
const WITH_ARG = new Set([
  '-X', '--request', '-H', '--header', '-d', '--data', '--data-raw', '--data-binary', '--data-ascii', '--data-urlencode', '--json',
  '-F', '--form', '--form-string', '-u', '--user', '-A', '--user-agent', '-b', '--cookie', '-e', '--referer', '--url',
  '-o', '--output', '-m', '--max-time', '--connect-timeout', '-x', '--proxy', '-c', '--cookie-jar', '-w', '--write-out',
  '--retry', '-T', '--upload-file', '-K', '--config', '--cacert', '--cert', '--key', '-E', '--resolve', '--limit-rate', '-r', '--range',
  '--oauth2-bearer', '--max-redirs', '-U', '--proxy-user', '--interface',
])
const SHORT_WITH_ARG = new Set([...WITH_ARG].filter(o => /^-\w$/.test(o)).map(o => o[1]))

/**
 * 返回 { method, url, headers: [[k, v]], body: string|null, form: [[k, v, isFile]]|null, follow, timeout, warnings: [] }
 */
export function parseCurl(src) {
  const argv = tokenize(src)
  if (!argv.length) throw new Error('请输入 curl 命令')
  if (!/^curl(\.exe)?$/i.test(argv[0].split(/[\\/]/).pop())) {
    // 允许只粘贴一个 URL
    if (argv.length === 1 && /^https?:\/\//i.test(argv[0])) argv.unshift('curl')
    else throw new Error('命令需要以 curl 开头')
  }
  const r = { method: null, url: '', headers: [], data: [], form: null, follow: false, head: false, get: false, timeout: 0, warnings: [], isJson: false }
  const warn = m => { if (!r.warnings.includes(m)) r.warnings.push(m) }
  const header = (k, v) => r.headers.push([k, v])

  // 展开 -sSL 这类组合短选项、-XPOST 这类贴在一起的值
  const args = []
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i]
    if (/^-[a-zA-Z]{2,}$/.test(a) || /^-[a-zA-Z].+/.test(a) && !a.startsWith('--')) {
      let k = 1
      while (k < a.length) {
        const ch = a[k]
        if (SHORT_WITH_ARG.has(ch)) {
          const rest = a.slice(k + 1)
          args.push('-' + ch)
          if (rest) args.push(rest); else if (i + 1 < argv.length) args.push(argv[++i])
          k = a.length; break
        }
        args.push('-' + ch); k++
      }
      continue
    }
    if (a.startsWith('--') && a.includes('=') && WITH_ARG.has(a.slice(0, a.indexOf('=')))) {
      args.push(a.slice(0, a.indexOf('=')), a.slice(a.indexOf('=') + 1)); continue
    }
    args.push(a)
    if (WITH_ARG.has(a) && i + 1 < argv.length) args.push(argv[++i])
  }

  for (let i = 0; i < args.length; i++) {
    const a = args[i], v = () => args[++i] ?? ''
    switch (a) {
      case '-X': case '--request': r.method = v().toUpperCase(); break
      case '-H': case '--header': {
        const h = v(), p = h.indexOf(':')
        if (p > 0) {
          const val = h.slice(p + 1).trim()
          if (val || !h.endsWith(';')) header(h.slice(0, p).trim(), val)
        } else if (h.endsWith(';')) header(h.slice(0, -1).trim(), '')
        break
      }
      case '-d': case '--data': case '--data-ascii': case '--data-binary': case '--data-raw': {
        let d = v()
        if (a !== '--data-raw' && d.startsWith('@')) { warn(`无法读取本地文件 ${d}，已按原文发送`) }
        if (a === '-d' || a === '--data' || a === '--data-ascii') d = d.replace(/\r?\n/g, '')
        r.data.push(d); break
      }
      case '--data-urlencode': {
        const d = v(), p = d.indexOf('=')
        if (d.startsWith('@') || (p > 0 && d[p + 1] === '@')) warn('无法读取本地文件，--data-urlencode @文件 已忽略')
        else r.data.push(p < 0 ? encodeURIComponent(d) : (p === 0 ? encodeURIComponent(d.slice(1)) : d.slice(0, p) + '=' + encodeURIComponent(d.slice(p + 1))))
        break
      }
      case '--json': r.data.push(v()); r.isJson = true; break
      case '-F': case '--form': case '--form-string': {
        const f = v(), p = f.indexOf('=')
        r.form = r.form || []
        if (p < 0) break
        const k = f.slice(0, p), val = f.slice(p + 1)
        if (a !== '--form-string' && /^[@<]/.test(val)) { r.form.push([k, val.slice(1).split(';')[0], true]); warn(`表单文件字段「${k}」需要在下方手动选择文件`) }
        else r.form.push([k, a === '--form-string' ? val : val.replace(/;type=[^;]*$/, ''), false])
        break
      }
      case '-u': case '--user': header('Authorization', 'Basic ' + btoa(unescape(encodeURIComponent(v())))); break
      case '--oauth2-bearer': header('Authorization', 'Bearer ' + v()); break
      case '-A': case '--user-agent': header('User-Agent', v()); break
      case '-b': case '--cookie': { const c = v(); if (c.includes('=')) header('Cookie', c); else warn('无法读取 cookie 文件 ' + c); break }
      case '-e': case '--referer': header('Referer', v().replace(/;auto$/, '')); break
      case '--url': r.url = v(); break
      case '-I': case '--head': r.head = true; break
      case '-G': case '--get': r.get = true; break
      case '-L': case '--location': r.follow = true; break
      case '-m': case '--max-time': r.timeout = +v() || 0; break
      case '--compressed': break
      case '-k': case '--insecure': warn('浏览器不能跳过证书校验，-k 无效'); break
      case '-x': case '--proxy': v(); warn('浏览器内无法使用 curl 代理，-x 已忽略'); break
      case '-T': case '--upload-file': v(); warn('无法读取本地文件，-T 已忽略'); break
      default:
        if (WITH_ARG.has(a)) { i++; break }
        if (!a.startsWith('-') && !r.url) r.url = a
        else if (!a.startsWith('-')) warn('多余的参数：' + a)
    }
  }
  if (!r.url) throw new Error('没有找到 URL')
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(r.url)) r.url = 'http://' + r.url

  // 组装
  let body = r.data.length ? r.data.join('&') : null
  let url = r.url
  if (r.get && body != null) { url += (url.includes('?') ? '&' : '?') + body; body = null }
  let method = r.method || (r.head ? 'HEAD' : (body != null || r.form) ? 'POST' : 'GET')
  const has = k => r.headers.some(([h]) => h.toLowerCase() === k)
  if (r.isJson) {
    if (!has('content-type')) header('Content-Type', 'application/json')
    if (!has('accept')) header('Accept', 'application/json')
  } else if (body != null && !has('content-type')) header('Content-Type', 'application/x-www-form-urlencoded')
  return { method, url, headers: r.headers, body, form: r.form, follow: r.follow, timeout: r.timeout, warnings: r.warnings }
}

// 浏览器禁止脚本设置的请求头
const FORBIDDEN = /^(accept-charset|accept-encoding|access-control-request-\w+|connection|content-length|cookie2?|date|dnt|expect|host|keep-alive|origin|referer|te|trailer|transfer-encoding|upgrade|via|user-agent|sec-[\w-]+|proxy-[\w-]+)$/i
export const isForbidden = k => FORBIDDEN.test(k)
// cookie 也禁止（document 级别），单独提示
export const isCookie = k => /^cookie$/i.test(k)

/** 把解析结果再输出成 curl 命令（方便复制） */
export function toCurl(req) {
  const q = s => "'" + String(s).replace(/'/g, "'\\''") + "'"
  const parts = ['curl']
  const hasBody = req.body != null && req.body !== ''
  if (!(req.method === 'GET' && !hasBody) && !(req.method === 'POST' && hasBody)) parts.push('-X ' + req.method)
  parts.push(q(req.url))
  for (const [k, v] of req.headers) if (k) parts.push('-H ' + q(`${k}: ${v}`))
  if (req.body != null && req.body !== '') parts.push('--data-raw ' + q(req.body))
  if (req.follow) parts.push('-L')
  return parts.join(' \\\n  ')
}

/** 生成等价的 fetch 代码 */
export function toFetch(req) {
  const h = Object.fromEntries(req.headers.filter(([k]) => k))
  const opt = { method: req.method }
  if (Object.keys(h).length) opt.headers = h
  if (req.body != null && req.body !== '') opt.body = req.body
  return `const res = await fetch(${JSON.stringify(req.url)}, ${JSON.stringify(opt, null, 2)})\nconst text = await res.text()`
}
