<script setup>
import { ref, shallowRef, computed, watch, onMounted, onBeforeUnmount } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import PxChips from '@/components/PxChips.vue'
import PxIcon from '@/components/PxIcon.vue'
import JsonTree from '@/components/JsonTree.vue'
import PxTextSearch from '@/components/PxTextSearch.vue'
import { parseJson, stringify, unescapeJson, prettyJson } from '@/shared/json.js'
import { receive } from '@/shared/handoff.js'
import { fmtBytes, saveBlob } from '@/shared/bytes.js'

const SAMPLE = `{"code":0,"msg":"ok","data":{"total":2,"orderId":12345678901234567890,"items":[{"id":1,"name":"像素小方块","price":9.9,"tags":["pixel","box"],"onSale":true,"meta":null},{"id":2,"name":"Neo Brutal Chair","price":1299,"tags":[],"onSale":false,"meta":{"color":"#ffd23f","size":{"w":60,"h":90}}}]}}`
const LS_KEY = 'pixelkit.json.v1'
const route = useRoute(), router = useRouter()

const input = ref('')
const parsed = shallowRef(null) // { root, count, depth }
const error = shallowRef(null)
const view = ref('tree')
const viewOpts = [{ value: 'tree', label: '树形' }, { value: 'text', label: '文本' }]
const tree = ref(null), tsearch = ref(null), pre = ref(null)
const note = ref('')

function parse() {
  const t = input.value
  if (!t.trim()) { parsed.value = null; error.value = null; return }
  try { parsed.value = parseJson(t); error.value = null }
  catch (e) { error.value = e instanceof RangeError ? { message: '嵌套层级太深，无法解析' } : e; parsed.value = null }
}
let pt = 0
watch(input, () => {
  clearTimeout(pt); pt = setTimeout(parse, input.value.length > 2e5 ? 400 : 120)
  if (input.value.length < 1e6) try { localStorage.setItem(LS_KEY, input.value) } catch { /* 超出配额 */ }
})

const textView = computed(() => view.value === 'text' && parsed.value ? prettyJson(input.value) : null)
const stats = computed(() => parsed.value ? [
  ['大小', fmtBytes(new Blob([input.value]).size)], ['节点', parsed.value.count.toLocaleString()], ['深度', parsed.value.depth],
  ['类型', { obj: '对象', arr: '数组', str: '字符串', num: '数字', bool: '布尔', null: 'null' }[parsed.value.root.t]],
] : [])
const strInside = computed(() => parsed.value?.root.t === 'str' && /^\s*[[{]/.test(parsed.value.root.v))

function format(indent) { if (parsed.value) input.value = stringify(parsed.value.root, indent) }
function unescape() {
  const r = unescapeJson(input.value)
  if (r == null) flash('无法去转义：内容不是被转义的字符串')
  else input.value = r
}
function flash(t) { note.value = t; setTimeout(() => { note.value = '' }, 2200) }
async function paste() {
  try { input.value = await navigator.clipboard.readText() } catch { flash('浏览器不允许读取剪贴板，请直接 Ctrl+V') }
}
function download() { saveBlob(new Blob([parsed.value ? stringify(parsed.value.root, 2) : input.value], { type: 'application/json' }), 'data.json') }
async function copyAll(indent) {
  const t = stringify(parsed.value.root, indent)
  try { await navigator.clipboard.writeText(t); flash(indent ? '已复制格式化 JSON' : '已复制压缩 JSON') } catch { flash('复制失败') }
}

function onKey(e) {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f' && parsed.value) {
    e.preventDefault()
    view.value === 'tree' ? tree.value?.focusSearch() : tsearch.value?.focus()
  }
}
onMounted(() => {
  window.addEventListener('keydown', onKey)
  if (route.query.from === 'handoff') {
    const d = receive('json-viewer')
    if (d != null) input.value = d
    router.replace({ query: {} })
  }
  if (!input.value) input.value = localStorage.getItem(LS_KEY) || SAMPLE
  parse()
})
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
</script>

<template>
  <main class="jv">
    <!-- 左：输入 -->
    <section class="box col-l">
      <div class="box-h">
        <span class="title"><span class="en">INPUT</span>输入 JSON</span>
        <span class="dots"><i /><i /><i /></span>
      </div>
      <div class="tools">
        <button type="button" class="btn mini" :disabled="!parsed" @click="format(2)">格式化</button>
        <button type="button" class="btn mini" :disabled="!parsed" @click="format(0)">压缩</button>
        <button type="button" class="btn mini" @click="unescape">去转义</button>
        <span class="sp" />
        <button type="button" class="btn mini" @click="paste">粘贴</button>
        <button type="button" class="btn mini" @click="input = SAMPLE">示例</button>
        <button type="button" class="btn mini icon" title="清空" @click="input = ''"><PxIcon name="trash" :size="12" /></button>
      </div>
      <textarea v-model="input" class="src" spellcheck="false" placeholder="把 JSON 粘贴到这里" />
      <div v-if="error" class="err">
        <b>{{ error.message }}</b>
        <pre v-if="error.snippet != null">{{ error.snippet }}
{{ ' '.repeat(error.caret) }}^</pre>
      </div>
      <div v-else-if="strInside" class="tipbox">
        这是一个被转义成字符串的 JSON
        <button type="button" class="btn mini" @click="input = parsed.root.v">展开解析</button>
      </div>
      <div v-else-if="parsed" class="stats">
        <div v-for="[k, v] in stats" :key="k"><span>{{ k }}</span><b class="en">{{ v }}</b></div>
      </div>
    </section>

    <!-- 右：结果 -->
    <section class="box col-r">
      <div class="box-h" style="background: var(--green)">
        <span class="title"><span class="en">VIEWER</span>解析结果</span>
        <PxChips v-model="view" :options="viewOpts" class="vt" />
        <span v-if="note" class="note">{{ note }}</span>
        <template v-if="parsed">
          <button type="button" class="btn mini" @click="copyAll(2)"><PxIcon name="copy" :size="10" />复制</button>
          <button type="button" class="btn mini" @click="copyAll(0)">复制压缩</button>
          <button type="button" class="btn mini" @click="download"><PxIcon name="download" :size="10" />下载</button>
        </template>
      </div>

      <template v-if="parsed">
        <JsonTree v-if="view === 'tree'" ref="tree" :root="parsed.root" :count="parsed.count" />
        <div v-else class="txt">
          <div class="txt-bar">
            <PxTextSearch ref="tsearch" :target="() => pre" :scroller="() => pre?.parentElement" :watch-key="textView?.text" />
          </div>
          <div class="txt-sc"><pre ref="pre" class="hl" v-html="textView?.html" /></div>
        </div>
      </template>
      <div v-else class="empty">
        <PxIcon name="braces" :size="56" />
        <p>{{ error ? '左边的 JSON 有语法错误，修正后自动解析' : '在左边粘贴 JSON，自动解析' }}</p>
        <p class="hint">支持超大整数不丢精度 · 树形折叠 · 关键字搜索（Ctrl+F）· 复制节点路径</p>
      </div>
    </section>
  </main>
</template>

<style scoped>
.jv {
  height: calc(100dvh - var(--hdr));
  display: grid;
  grid-template-columns: minmax(320px, 2fr) minmax(0, 3fr);
  gap: 20px;
  padding: 18px 24px 24px 18px;
}
.tools { display: flex; gap: 6px; padding: 8px 10px; border-bottom: var(--bd2); flex-wrap: wrap; flex: none }
.sp { flex: 1 }
.btn.mini { height: 26px; padding: 0 8px; box-shadow: 2px 2px 0 var(--ink); gap: 6px; font-size: 12px }
.btn.mini.icon { width: 26px; padding: 0 }
.btn.mini:disabled { opacity: .4; cursor: default }
.src { flex: 1; min-height: 0; border: 0; outline: none; resize: none; padding: 10px 12px; font: 12.5px/1.6 ui-monospace, "SF Mono", Menlo, Consolas, monospace; background: #fffdf5; white-space: pre; tab-size: 2 }
.err { border-top: var(--bd); background: var(--orange); padding: 8px 12px; flex: none }
.err pre { margin: 6px 0 0; padding: 6px 8px; background: var(--white); border: var(--bd2); font: 12px/1.4 ui-monospace, Menlo, Consolas, monospace; overflow-x: auto }
.tipbox { border-top: var(--bd); background: var(--yellow); padding: 8px 12px; display: flex; align-items: center; gap: 10px; flex: none }
.stats { display: flex; border-top: var(--bd); flex: none }
.stats div { flex: 1; display: flex; flex-direction: column; gap: 2px; padding: 6px 12px; border-right: var(--bd2) }
.stats div:last-child { border-right: 0 }
.stats span { color: var(--muted) }
.stats b { font-weight: 400; font-size: 10px }

.col-r .box-h { gap: 8px }
.vt { margin-left: 8px }
.vt :deep(.chip) { height: 24px }
.note { margin-left: auto; background: var(--ink); color: var(--yellow); padding: 2px 8px }
.note + .btn, .vt + .btn { margin-left: auto }
.txt { flex: 1; min-height: 0; display: flex; flex-direction: column }
.txt-bar { padding: 8px 12px; border-bottom: var(--bd2); flex: none; display: flex }
.txt-sc { flex: 1; min-height: 0; overflow: auto; background: #fffdf5; scrollbar-width: thin }
pre.hl { margin: 0; padding: 12px 16px; font: 12.5px/1.6 ui-monospace, "SF Mono", Menlo, Consolas, monospace; white-space: pre }
.hl :deep(.k) { color: #6b2fd6 }
.hl :deep(.s) { color: #0b7a4b }
.hl :deep(.d) { color: #c2410c }
.hl :deep(.b) { color: #1d4ed8; font-weight: 700 }
.hl :deep(.n), .hl :deep(.p) { color: #8a8577 }
.empty { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; color: var(--muted); text-align: center; padding: 20px }
.empty p { margin: 0 }

@media (max-width: 900px) {
  .jv { height: auto; grid-template-columns: minmax(0, 1fr) }
  .col-l { height: 50vh }
  .col-r { height: 80vh }
}
</style>
