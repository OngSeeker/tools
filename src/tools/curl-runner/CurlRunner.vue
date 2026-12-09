<script setup>
import { reactive, ref, shallowRef, computed, watch, onMounted, onBeforeUnmount } from 'vue'
import { useRouter } from 'vue-router'
import PxChips from '@/components/PxChips.vue'
import PxToggle from '@/components/PxToggle.vue'
import PxIcon from '@/components/PxIcon.vue'
import JsonTree from '@/components/JsonTree.vue'
import PxTextSearch from '@/components/PxTextSearch.vue'
import { parseJson } from '@/shared/json.js'
import { handoff } from '@/shared/handoff.js'
import { fmtBytes, saveBlob } from '@/shared/bytes.js'
import { parseCurl, isForbidden, toCurl, toFetch } from './lib/parse.js'
import { detectKind, prettyJson, prettyXml, highlightMarkup, hexDump, decodeText, esc } from './lib/format.js'

const EXAMPLES = [
  { label: 'GET JSON', cmd: "curl 'https://httpbin.org/get?page=1&size=20' -H 'Accept: application/json'" },
  { label: 'POST JSON', cmd: `curl -X POST https://httpbin.org/post \\\n  -H 'Content-Type: application/json' \\\n  -H 'Authorization: Bearer test-token' \\\n  -d '{"name":"pixel","id":12345678901234567890,"tags":["a","b"],"ok":true}'` },
  { label: 'GitHub API', cmd: 'curl https://api.github.com/repos/vuejs/core' },
  { label: 'XML', cmd: 'curl https://httpbin.org/xml' },
  { label: '图片', cmd: 'curl https://httpbin.org/image/png' },
]
const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']
const LS_KEY = 'pixelkit.curl.v1'

/* ---------------- 请求 ---------------- */
const saved = JSON.parse(localStorage.getItem(LS_KEY) || '{}')
const cmd = ref(saved.cmd ?? EXAMPLES[1].cmd)
const req = reactive({ method: 'GET', url: '', headersText: '', body: '', form: null, follow: true, timeout: 30 })
const opt = reactive({ proxy: saved.proxy || '', creds: false })
const parseErr = ref('')
const warnings = ref([])
const reqTab = ref('headers')
const history = ref(saved.history || [])

function applyParse() {
  try {
    const r = parseCurl(cmd.value)
    req.method = r.method; req.url = r.url
    req.headersText = r.headers.map(([k, v]) => `${k}: ${v}`).join('\n')
    req.body = r.body ?? ''
    req.form = r.form ? r.form.map(([k, v, file]) => ({ k, v, file, picked: null })) : null
    if (r.timeout) req.timeout = r.timeout
    warnings.value = r.warnings
    parseErr.value = ''
    reqTab.value = r.form ? 'form' : (r.body != null && reqTab.value === 'headers' && !r.headers.length) ? 'body' : reqTab.value
  } catch (e) { parseErr.value = e.message }
}
let pt = 0
watch(cmd, () => { clearTimeout(pt); pt = setTimeout(applyParse, 250) })
applyParse()

const headers = computed(() => req.headersText.split(/\r?\n/).map(l => {
  const p = l.indexOf(':'); return p > 0 ? [l.slice(0, p).trim(), l.slice(p + 1).trim()] : null
}).filter(Boolean))
const skipped = computed(() => headers.value.filter(([k]) => isForbidden(k) || /^cookie$/i.test(k)).map(([k]) => k))
const bodyAllowed = computed(() => !['GET', 'HEAD'].includes(req.method))
const reqTabs = computed(() => [
  { value: 'headers', label: `请求头 ${headers.value.length}` },
  { value: 'body', label: req.body ? `请求体 ${fmtBytes(new Blob([req.body]).size)}` : '请求体' },
  ...(req.form ? [{ value: 'form', label: `表单 ${req.form.length}` }] : []),
  { value: 'opts', label: '选项' },
])
function prettyBody() {
  const r = prettyJson(req.body)
  if (!r.error) req.body = r.text
}
const mixed = computed(() => location.protocol === 'https:' && /^http:/i.test(req.url) && !/^http:\/\/(localhost|127\.|\[::1\])/i.test(req.url))

/* ---------------- 发送 ---------------- */
const busy = ref(false)
const res = ref(null) // { status, statusText, ok, ms, size, headers: [[k,v]], ct, bytes, url, redirected, kind }
const err = ref('')
let ctl = null

async function send() {
  if (busy.value) { ctl?.abort('cancel'); return }
  if (parseErr.value && !req.url) return
  err.value = ''; res.value = null; busy.value = true
  ctl = new AbortController()
  const timer = req.timeout > 0 ? setTimeout(() => ctl.abort('timeout'), req.timeout * 1000) : 0
  const h = new Headers()
  for (const [k, v] of headers.value) if (!isForbidden(k) && !/^cookie$/i.test(k)) { try { h.append(k, v) } catch { /* 非法字符 */ } }
  let body
  if (bodyAllowed.value) {
    if (req.form) {
      body = new FormData()
      for (const f of req.form) {
        if (f.file) { if (f.picked) body.append(f.k, f.picked, f.picked.name) }
        else body.append(f.k, f.v)
      }
      h.delete('content-type') // 让浏览器自动加 boundary
    } else if (req.body !== '') body = req.body
  }
  let target = req.url
  if (opt.proxy.trim()) target = opt.proxy.includes('{url}') ? opt.proxy.replace('{url}', encodeURIComponent(req.url)) : opt.proxy.trim() + req.url
  const t0 = performance.now()
  try {
    const r = await fetch(target, {
      method: req.method, headers: h, body, signal: ctl.signal,
      redirect: req.follow ? 'follow' : 'manual',
      credentials: opt.creds ? 'include' : 'omit', cache: 'no-store',
    })
    const ttfb = performance.now() - t0
    const bytes = new Uint8Array(await r.arrayBuffer())
    const ms = performance.now() - t0
    const ct = r.headers.get('content-type') || ''
    res.value = {
      status: r.status, statusText: r.statusText, ok: r.ok, type: r.type, ms, ttfb, size: bytes.length,
      headers: [...r.headers.entries()], ct, bytes, url: r.url, redirected: r.redirected,
      kind: r.type === 'opaqueredirect' ? 'text' : detectKind(ct, bytes),
    }
    resTab.value = 'pretty'
    pushHistory()
  } catch (e) {
    const reason = ctl.signal.reason
    if (reason === 'timeout') err.value = `超时：${req.timeout} 秒内没有完成`
    else if (reason === 'cancel') err.value = '已取消'
    else err.value = String(e.message || e)
  } finally {
    clearTimeout(timer); busy.value = false; ctl = null
  }
}
function pushHistory() {
  const item = { m: req.method, u: req.url, cmd: cmd.value, t: Date.now(), s: res.value?.status }
  history.value = [item, ...history.value.filter(x => x.cmd !== cmd.value)].slice(0, 20)
}
watch([cmd, () => opt.proxy, history], () => {
  try { localStorage.setItem(LS_KEY, JSON.stringify({ cmd: cmd.value, proxy: opt.proxy, history: history.value })) } catch { /* 超出配额 */ }
}, { deep: true })
const histOpts = computed(() => history.value.map((x, i) => ({ i, label: `${x.s ?? '—'} ${x.m} ${x.u.replace(/^https?:\/\//, '').slice(0, 60)}` })))
function loadHistory(e) { const x = history.value[+e.target.value]; if (x) cmd.value = x.cmd; e.target.value = '' }

function onKey(e) {
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); send() }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f' && res.value) {
    e.preventDefault()
    if (showTree.value) jtree.value?.focusSearch(); else tsearch.value?.focus()
  }
}
onMounted(() => window.addEventListener('keydown', onKey))
onBeforeUnmount(() => { window.removeEventListener('keydown', onKey); ctl?.abort('cancel'); if (imgUrl) URL.revokeObjectURL(imgUrl) })

/* ---------------- 响应展示 ---------------- */
const resTab = ref('pretty')
const router = useRouter()
const jtree = ref(null), tsearch = ref(null), outEl = ref(null)
// JSON 响应用共用的树形视图（带搜索），其他内容用文本搜索
const jsonParsed = shallowRef(null)
watch(res, r => {
  jsonParsed.value = null
  if (r?.kind !== 'json' || r.size > 30 * 1024 * 1024) return
  try { jsonParsed.value = parseJson(decodeText(r.bytes, r.ct)) } catch { /* 不是合法 JSON，按文本显示 */ }
})
const showTree = computed(() => resTab.value === 'pretty' && !!jsonParsed.value)
const canSearch = computed(() => res.value && !showTree.value && resTab.value !== 'preview' && !(resTab.value === 'pretty' && res.value.kind === 'image'))
function openJsonTool() { handoff(router, 'json-viewer', decodeText(res.value.bytes, res.value.ct)) }
const wrap = ref(true)
const MAX_HL = 2 * 1024 * 1024
const text = computed(() => res.value && res.value.kind !== 'binary' && res.value.kind !== 'image' ? decodeText(res.value.bytes, res.value.ct) : '')
const pretty = computed(() => {
  const r = res.value
  if (!r) return { html: '' }
  if (r.kind === 'binary') return { html: esc(hexDump(r.bytes)), note: '二进制内容 · 十六进制预览' }
  if (r.kind === 'image') return { html: '' }
  const t = text.value
  if (!t) return { html: '', note: r.status === 204 || r.size === 0 ? '响应体为空' : '' }
  if (t.length > MAX_HL) return { html: esc(t.slice(0, MAX_HL)), note: `内容较大，仅显示前 ${fmtBytes(MAX_HL)}，完整内容请下载` }
  if (r.kind === 'json') {
    const j = prettyJson(t)
    return j.error ? { html: esc(t), note: 'JSON 解析失败：' + j.error } : { html: j.html, copy: j.text, note: 'JSON' }
  }
  if (r.kind === 'xml') { const x = prettyXml(t); return { html: x.html, copy: x.text, note: 'XML' } }
  if (r.kind === 'html') return { html: highlightMarkup(t), note: 'HTML' }
  return { html: esc(t), note: '文本' }
})
let imgUrl = ''
const imageUrl = computed(() => {
  if (imgUrl) { URL.revokeObjectURL(imgUrl); imgUrl = '' }
  if (res.value?.kind !== 'image') return ''
  imgUrl = URL.createObjectURL(new Blob([res.value.bytes], { type: res.value.ct || 'image/png' }))
  return imgUrl
})
const resTabs = computed(() => {
  const r = res.value
  const list = [{ value: 'pretty', label: '格式化' }, { value: 'raw', label: '原始' }, { value: 'headers', label: `响应头 ${r ? r.headers.length : ''}` }, { value: 'code', label: '代码' }]
  if (r?.kind === 'html') list.splice(1, 0, { value: 'preview', label: '网页预览' })
  return list
})
const rawText = computed(() => {
  const r = res.value
  if (!r) return ''
  if (r.kind === 'binary' || r.kind === 'image') return hexDump(r.bytes)
  return text.value.length > MAX_HL ? text.value.slice(0, MAX_HL) : text.value
})
const codeText = computed(() => {
  const r = { method: req.method, url: req.url, headers: headers.value, body: bodyAllowed.value && !req.form ? req.body : null, follow: req.follow }
  return `# curl\n${toCurl(r)}\n\n// fetch\n${toFetch(r)}`
})
const statusTone = computed(() => {
  const s = res.value?.status
  return !s ? 'var(--purple)' : s < 300 ? 'var(--green)' : s < 400 ? 'var(--blue)' : s < 500 ? 'var(--orange)' : 'var(--pink)'
})

const copied = ref('')
async function copy(what) {
  const t = what === 'code' ? codeText.value
    : what === 'headers' ? res.value.headers.map(([k, v]) => `${k}: ${v}`).join('\n')
    : what === 'raw' ? rawText.value
    : (pretty.value.copy ?? text.value)
  try { await navigator.clipboard.writeText(t) } catch {
    const ta = document.createElement('textarea'); ta.value = t; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove()
  }
  copied.value = what; setTimeout(() => { copied.value = '' }, 1200)
}
function download() {
  const r = res.value
  const ext = { json: 'json', xml: 'xml', html: 'html', text: 'txt' }[r.kind] || (r.ct.split('/')[1] || 'bin').split(/[;+]/)[0]
  const name = (new URL(r.url || req.url).pathname.split('/').pop() || 'response').replace(/\.\w+$/, '') + '.' + ext
  saveBlob(new Blob([r.bytes], { type: r.ct || 'application/octet-stream' }), name)
}
</script>

<template>
  <main class="cr">
    <!-- 左：请求 -->
    <section class="box col-l">
      <div class="box-h">
        <span class="title"><span class="en">cURL</span>命令</span>
        <select class="hist field" :disabled="!history.length" @change="loadHistory">
          <option value="">{{ history.length ? `历史 ${history.length}` : '暂无历史' }}</option>
          <option v-for="h in histOpts" :key="h.i" :value="h.i">{{ h.label }}</option>
        </select>
      </div>
      <div class="box-b req">
        <textarea v-model="cmd" class="field cmd" spellcheck="false" placeholder="粘贴 curl 命令，支持 bash 写法和 Chrome「复制为 cURL」" />
        <div class="ex">
          <span>示例</span>
          <button v-for="e in EXAMPLES" :key="e.label" type="button" class="chip" @click="cmd = e.cmd">{{ e.label }}</button>
        </div>
        <p v-if="parseErr" class="msg bad">解析失败：{{ parseErr }}</p>

        <div class="line">
          <select v-model="req.method" class="field m">
            <option v-for="m in METHODS" :key="m">{{ m }}</option>
          </select>
          <input v-model="req.url" class="field url" spellcheck="false" placeholder="https://">
        </div>

        <PxChips v-model="reqTab" :options="reqTabs" class="rtabs" />
        <div class="pane">
          <textarea v-if="reqTab === 'headers'" v-model="req.headersText" class="field code" spellcheck="false" placeholder="Key: Value，一行一个" />
          <template v-else-if="reqTab === 'body'">
            <textarea v-model="req.body" class="field code" spellcheck="false" :placeholder="bodyAllowed ? '请求体' : `${req.method} 请求不发送请求体`" :disabled="!bodyAllowed" />
            <button type="button" class="btn mini fmt" :disabled="!req.body" @click="prettyBody">格式化 JSON</button>
          </template>
          <div v-else-if="reqTab === 'form'" class="form">
            <div v-for="(f, i) in req.form" :key="i" class="frow">
              <input v-model="f.k" class="field">
              <label v-if="f.file" class="file btn"><input type="file" @change="e => f.picked = e.target.files[0] || null">{{ f.picked ? f.picked.name : '选择文件（' + f.v + '）' }}</label>
              <input v-else v-model="f.v" class="field">
            </div>
          </div>
          <div v-else class="opts">
            <PxToggle v-model="req.follow">自动跟随重定向（-L）</PxToggle>
            <PxToggle v-model="opt.creds">携带该站点在浏览器里的 Cookie</PxToggle>
            <div class="lbl">超时 <small>秒，0 = 不限</small></div>
            <input v-model.number="req.timeout" class="field" type="number" min="0">
            <div class="lbl">CORS 代理前缀 <small>可选</small></div>
            <input v-model="opt.proxy" class="field" spellcheck="false" placeholder="如 http://localhost:8080/ 或 https://x.com/?url={url}">
            <p class="hint">目标接口没开 CORS 时可走代理。注意：代理能看到你的请求内容，建议用自己部署的。</p>
          </div>
        </div>

        <ul v-if="warnings.length || skipped.length || mixed" class="warns">
          <li v-if="skipped.length">浏览器禁止网页设置这些请求头，发送时会跳过：{{ skipped.join('、') }}</li>
          <li v-if="mixed">当前页面是 https，浏览器会拦截 http 地址（混合内容）</li>
          <li v-for="w in warnings" :key="w">{{ w }}</li>
        </ul>
      </div>
      <div class="go">
        <button class="btn-big" type="button" :class="{ stop: busy }" :disabled="!req.url" @click="send">
          <PxIcon :name="busy ? 'stop' : 'play'" :size="16" />
          <span class="zh">{{ busy ? '请求中… 点击取消' : '发送请求' }}</span>
          <span v-if="!busy" class="kbd en">CTRL+↵</span>
        </button>
      </div>
    </section>

    <!-- 右：响应 -->
    <section class="box col-r">
      <div class="box-h" style="background: var(--blue)">
        <span class="title"><span class="en">RESPONSE</span>响应</span>
        <span class="dots"><i /><i /><i /></span>
      </div>

      <div v-if="res" class="stat">
        <span class="code en" :style="{ background: statusTone }">{{ res.type === 'opaqueredirect' ? '3XX' : res.status }}</span>
        <span class="st">{{ res.type === 'opaqueredirect' ? '重定向（未跟随）' : res.statusText || (res.ok ? 'OK' : '') }}</span>
        <span class="kv"><small>耗时</small><b class="en">{{ Math.round(res.ms) }}ms</b></span>
        <span class="kv"><small>首字节</small><b class="en">{{ Math.round(res.ttfb) }}ms</b></span>
        <span class="kv"><small>大小</small><b class="en">{{ fmtBytes(res.size) }}</b></span>
        <span class="kv grow"><small>类型</small><b>{{ res.ct || '—' }}</b></span>
      </div>
      <div v-if="res && res.redirected" class="redir">已重定向到 {{ res.url }}</div>

      <div v-if="res" class="bar">
        <PxChips v-model="resTab" :options="resTabs" />
        <PxTextSearch v-if="canSearch" ref="tsearch" :target="() => outEl" :watch-key="resTab + (res && res.ms)" />
        <span class="sp" />
        <button v-if="res.kind === 'json'" type="button" class="btn mini jt-go" title="在 JSON 解析器中打开" @click="openJsonTool"><PxIcon name="braces" :size="12" />JSON 解析器<PxIcon name="link" :size="9" /></button>
        <PxToggle v-if="['pretty', 'raw'].includes(resTab) && !showTree" v-model="wrap" class="wr">换行</PxToggle>
        <button type="button" class="btn mini" @click="copy(resTab)"><PxIcon name="copy" :size="12" />{{ copied === resTab ? '已复制' : '复制' }}</button>
        <button type="button" class="btn mini" @click="download"><PxIcon name="download" :size="12" />下载</button>
      </div>

      <JsonTree v-if="res && showTree" ref="jtree" :root="jsonParsed.root" :count="jsonParsed.count" />
      <div v-else ref="outEl" class="out" :class="{ nowrap: !wrap }">
        <template v-if="res">
          <template v-if="resTab === 'pretty'">
            <div v-if="res.kind === 'image'" class="img"><img :src="imageUrl" alt=""><span class="en">{{ fmtBytes(res.size) }}</span></div>
            <template v-else>
              <p v-if="pretty.note" class="note">{{ pretty.note }}</p>
              <pre class="hl" v-html="pretty.html" />
            </template>
          </template>
          <iframe v-else-if="resTab === 'preview'" class="frame" sandbox="" :srcdoc="text" title="网页预览" />
          <pre v-else-if="resTab === 'raw'">{{ rawText }}</pre>
          <div v-else-if="resTab === 'headers'" class="hdrs">
            <p class="note">跨域请求只能读到服务器通过 Access-Control-Expose-Headers 公开的响应头</p>
            <table>
              <tr v-for="[k, v] in res.headers" :key="k"><th>{{ k }}</th><td>{{ v }}</td></tr>
            </table>
          </div>
          <pre v-else class="hl">{{ codeText }}</pre>
        </template>

        <div v-else-if="err" class="fail">
          <b class="en">ERROR</b>
          <p>{{ err }}</p>
          <ul v-if="!/超时|取消/.test(err)">
            <li>最常见原因：目标接口没有开启 CORS，浏览器拦截了响应（按 F12 看控制台可确认）。可在「选项」里填 CORS 代理前缀</li>
            <li>地址写错、无法访问，或证书无效</li>
            <li>https 页面访问 http 地址会被拦截</li>
          </ul>
        </div>
        <div v-else-if="busy" class="wait"><div class="pbar"><i class="run" /></div><span>请求中…</span></div>
        <div v-else class="empty">
          <PxIcon name="terminal" :size="48" />
          <p>粘贴 curl 命令，点「发送请求」或按 <span class="en">Ctrl+Enter</span></p>
          <p class="hint">请求直接从你的浏览器发往目标地址，不经过本站服务器</p>
        </div>
      </div>
    </section>
  </main>
</template>

<style scoped>
.cr {
  height: calc(100dvh - var(--hdr));
  display: grid;
  grid-template-columns: minmax(360px, 440px) minmax(0, 1fr);
  gap: 20px;
  padding: 18px 24px 24px 18px;
}
.hist { margin-left: auto; width: 150px; height: 26px; font-size: 12px }

/* 左 */
.req { flex: 1; display: flex; flex-direction: column; gap: 8px; overflow: auto; scrollbar-width: thin }
.cmd { height: 30%; min-height: 96px; flex: none; padding: 8px; resize: none; line-height: 1.5 }
.field.code, .cmd { font-family: ui-monospace, "SF Mono", Menlo, Consolas, monospace; font-size: 12px }
.ex { display: flex; flex-wrap: wrap; gap: 6px; align-items: center }
.ex span { color: var(--muted) }
.ex .chip { height: 22px; padding: 0 6px }
.msg.bad { margin: 0; padding: 6px 8px; background: var(--orange); border: var(--bd2) }
.line { display: flex; gap: 8px }
.m { flex: 0 0 104px; font-family: var(--px-en); font-size: 10px }
.url { flex: 1; font-family: ui-monospace, Menlo, Consolas, monospace }
.rtabs .chip { height: 24px }
.pane { flex: 1; min-height: 120px; display: flex; flex-direction: column; position: relative }
.pane .code { flex: 1; height: auto; padding: 8px; resize: none; white-space: pre; line-height: 1.5 }
.pane .code:disabled { background: #eee }
.fmt { position: absolute; right: 8px; bottom: 8px }
.form { display: flex; flex-direction: column; gap: 6px; overflow: auto }
.frow { display: grid; grid-template-columns: 1fr 1.6fr; gap: 6px }
.file { position: relative; overflow: hidden; justify-content: flex-start; font-size: 12px }
.file input { position: absolute; inset: 0; opacity: 0; cursor: pointer }
.opts .px-toggle:first-child { margin-top: 0 }
.warns { margin: 0; padding: 6px 8px 6px 22px; background: #fff3e6; border: var(--bd2); color: #8a3a00 }
.go { padding: 14px 20px 20px 14px; border-top: var(--bd); background: var(--paper); flex: none }
.btn-big.stop { background: var(--orange); cursor: pointer; transform: none; box-shadow: var(--sh) }
.kbd { font-size: 8px; padding: 3px 5px; border: var(--bd2); background: var(--white) }
.btn.mini { height: 26px; padding: 0 8px; box-shadow: 2px 2px 0 var(--ink); gap: 6px }
.btn.mini:disabled { opacity: .4; cursor: default }

/* 右 */
.col-r { min-width: 0 }
.stat { display: flex; align-items: stretch; border-bottom: var(--bd); flex: none; overflow-x: auto }
.stat .code { display: flex; align-items: center; padding: 0 16px; font-size: 16px; border-right: var(--bd) }
.st { display: flex; align-items: center; padding: 0 14px; border-right: var(--bd2); white-space: nowrap }
.kv { display: flex; flex-direction: column; justify-content: center; padding: 6px 14px; border-right: var(--bd2); white-space: nowrap }
.kv small { color: var(--muted) }
.kv b { font-weight: 400; font-size: 10px }
.kv.grow { flex: 1; border-right: 0 }
.kv.grow b { font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 12px; overflow: hidden; text-overflow: ellipsis }
.redir { padding: 4px 14px; background: #e6eeff; border-bottom: var(--bd2); font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: none }
.bar { display: flex; align-items: center; gap: 8px; padding: 8px 12px; border-bottom: var(--bd2); flex: none; flex-wrap: wrap }
.bar .chip { height: 24px }
.sp { flex: 1 }
.wr { margin: 0 }
.jt-go { background: var(--green) }

.out { flex: 1; min-height: 0; overflow: auto; background: #fffdf5; position: relative; scrollbar-width: thin }
pre { margin: 0; padding: 12px 16px; font: 12.5px/1.6 ui-monospace, "SF Mono", Menlo, Consolas, monospace; white-space: pre-wrap; word-break: break-all; tab-size: 2 }
.nowrap pre { white-space: pre; word-break: normal }
.hl :deep(.k) { color: #6b2fd6 }
.hl :deep(.s) { color: #0b7a4b }
.hl :deep(.d) { color: #c2410c }
.hl :deep(.b) { color: #1d4ed8; font-weight: 700 }
.hl :deep(.n) { color: #8a8577 }
.hl :deep(.p) { color: #8a8577 }
.note { margin: 0; padding: 6px 16px; font-size: 12px; color: var(--muted); border-bottom: 2px dashed #e6dfc6; position: sticky; top: 0; background: #fffdf5 }
.img { min-height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; padding: 20px;
  background-color: #eee; background-image: conic-gradient(#d8d8d8 25%, transparent 0 50%, #d8d8d8 0 75%, transparent 0); background-size: 16px 16px }
.img img { max-width: 100%; max-height: 70vh; border: var(--bd2); box-shadow: var(--sh-s); image-rendering: auto; background: #fff }
.img span { font-size: 8px }
.frame { width: 100%; height: 100%; border: 0; background: #fff; display: block }
.hdrs table { border-collapse: collapse; width: 100%; font: 12px/1.5 ui-monospace, Menlo, Consolas, monospace }
.hdrs th, .hdrs td { text-align: left; vertical-align: top; padding: 5px 16px; border-bottom: 1px solid #eee2bd; word-break: break-all }
.hdrs th { width: 30%; color: #6b2fd6; font-weight: 400; white-space: nowrap }
.fail { margin: 20px; padding: 16px 18px; border: var(--bd); background: var(--orange); box-shadow: var(--sh) }
.fail b { font-size: 12px }
.fail p { margin: 8px 0; font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 13px }
.fail ul { margin: 0; padding-left: 18px; background: var(--white); border: var(--bd2); padding: 8px 8px 8px 26px }
.wait, .empty { height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px; color: var(--muted); text-align: center; padding: 20px }
.empty p { margin: 0 }
.wait .pbar { width: 240px }
.run { width: 40%; animation: run 1s steps(10) infinite }
@keyframes run { from { transform: translateX(-100%) } to { transform: translateX(250%) } }

@media (max-width: 960px) {
  .cr { height: auto; grid-template-columns: minmax(0, 1fr); padding-bottom: 110px }
  .col-l { min-height: 70vh }
  .col-r { height: 80vh }
  .go { position: fixed; left: 0; right: 0; bottom: 0; z-index: 5; padding: 12px 22px 18px 16px }
}
</style>
