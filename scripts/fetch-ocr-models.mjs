// 下载 OCR 用的 PaddleOCR PP-OCRv6 ONNX 模型到 public/ocr-models/（文件较大，不进 git）
// npm run dev / build 之前会自动执行；已下载且大小对得上就跳过
// 国内访问 huggingface.co 不通时自动换 hf-mirror.com，也可以用环境变量 HF_ENDPOINT 指定镜像
import { mkdir, stat, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const OUT = fileURLToPath(new URL('../public/ocr-models/', import.meta.url))
const HOSTS = [...new Set([process.env.HF_ENDPOINT, 'https://huggingface.co', 'https://hf-mirror.com'].filter(Boolean))]

// 与 src/tools/ocr/lib/ocr.js 里的 MODELS 对应
const FILES = [
  { repo: 'PP-OCRv6_tiny_det_onnx', file: 'inference.onnx', out: 'v6-tiny-det.onnx', size: 1780590 },
  { repo: 'PP-OCRv6_tiny_rec_onnx', file: 'inference.onnx', out: 'v6-tiny-rec.onnx', size: 4462639 },
  { repo: 'PP-OCRv6_tiny_rec_onnx', file: 'inference.yml', out: 'v6-tiny-dict.json', dict: true },
  { repo: 'PP-OCRv6_small_det_onnx', file: 'inference.onnx', out: 'v6-small-det.onnx', size: 9880512 },
  { repo: 'PP-OCRv6_small_rec_onnx', file: 'inference.onnx', out: 'v6-small-rec.onnx', size: 21159378 },
  { repo: 'PP-OCRv6_small_rec_onnx', file: 'inference.yml', out: 'v6-small-dict.json', dict: true },
]

// inference.yml 里 PostProcess.character_dict 是一个 YAML 列表，取出来存成 JSON 数组
function parseDict(yml) {
  const lines = yml.split(/\r?\n/)
  const i = lines.findIndex(l => /^\s*character_dict:\s*$/.test(l))
  if (i < 0) throw new Error('inference.yml 里没找到 character_dict')
  const out = []
  for (const l of lines.slice(i + 1)) {
    const m = /^\s*- (.*)$/.exec(l)
    if (!m) { if (l.trim() === '') continue; break }
    let v = m[1]
    if (v.startsWith("'") && v.endsWith("'") && v.length >= 2) v = v.slice(1, -1).replace(/''/g, "'")
    else if (v.startsWith('"') && v.endsWith('"') && v.length >= 2) v = JSON.parse(v)
    out.push(v)
  }
  if (out.length < 100) throw new Error(`字典只有 ${out.length} 项，格式可能变了`)
  return out
}

async function get(repo, file) {
  let last
  for (const h of HOSTS) {
    try {
      const r = await fetch(`${h}/PaddlePaddle/${repo}/resolve/main/${file}`, { signal: AbortSignal.timeout(300_000) })
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      return new Uint8Array(await r.arrayBuffer())
    } catch (e) { last = e; console.warn(`  ${h} 下载失败：${e.message}`) }
  }
  throw last
}

await mkdir(OUT, { recursive: true })
let failed = 0
for (const f of FILES) {
  const dest = OUT + f.out
  const have = await stat(dest).then(s => s.size, () => -1)
  if (have > 0 && (!f.size || have === f.size)) continue
  console.log(`[ocr-models] 下载 ${f.repo}/${f.file}`)
  try {
    const buf = await get(f.repo, f.file)
    if (f.dict) await writeFile(dest, JSON.stringify(parseDict(new TextDecoder().decode(buf))))
    else {
      if (f.size && buf.length !== f.size) console.warn(`  大小 ${buf.length} 与预期 ${f.size} 不同，模型可能更新过`)
      await writeFile(dest, buf)
    }
  } catch (e) {
    failed++
    console.error(`[ocr-models] ${f.out} 下载失败：${e.message}`)
  }
}
if (failed) {
  console.error('[ocr-models] 有模型没下载成功，图片文字识别工具暂时不能用，其他工具不受影响。可以设置 HF_ENDPOINT 换镜像后重试：npm run models')
  if (process.env.CI || process.env.VERCEL) process.exit(1) // 线上构建缺模型直接失败，免得部署一个用不了的版本
}
