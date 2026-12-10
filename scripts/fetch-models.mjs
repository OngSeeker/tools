// 下载「小模型合集」用到的模型文件（文件较大，不进 git）。npm run dev / build 之前会自动执行；已下载且大小对得上就跳过
// - 图片文字识别：PaddleOCR PP-OCRv6 ONNX → public/ocr-models/
//   国内访问 huggingface.co 不通时自动换 hf-mirror.com，也可以用环境变量 HF_ENDPOINT 指定镜像
// - 手写体生成 / 简笔画：PenGPT 权重（GitHub Release）→ public/pen-models/
//   github.com 下载慢可以设置 GITHUB_MIRROR 为加速前缀，例如 GITHUB_MIRROR=https://你的加速域名/
import { mkdir, stat, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const PUBLIC = fileURLToPath(new URL('../public/', import.meta.url))
const HF = [...new Set([process.env.HF_ENDPOINT, 'https://huggingface.co', 'https://hf-mirror.com'].filter(Boolean))]
const PEN = 'https://github.com/greydanus/pengpt/releases/download/models-2026-11-16/'
const GH = [...new Set([process.env.GITHUB_MIRROR && process.env.GITHUB_MIRROR.replace(/\/?$/, '/') + PEN, PEN].filter(Boolean))]

const hf = (repo, file) => HF.map(h => `${h}/PaddlePaddle/${repo}/resolve/main/${file}`)

// 与 src/tools/models/ocr/lib/ocr.js 的 MODELS、src/tools/models/pen/lib/pen.js 的 FILES 对应
const FILES = [
  { tool: '图片文字识别', urls: hf('PP-OCRv6_tiny_det_onnx', 'inference.onnx'), out: 'ocr-models/v6-tiny-det.onnx', size: 1780590 },
  { tool: '图片文字识别', urls: hf('PP-OCRv6_tiny_rec_onnx', 'inference.onnx'), out: 'ocr-models/v6-tiny-rec.onnx', size: 4462639 },
  { tool: '图片文字识别', urls: hf('PP-OCRv6_tiny_rec_onnx', 'inference.yml'), out: 'ocr-models/v6-tiny-dict.json', dict: true },
  { tool: '图片文字识别', urls: hf('PP-OCRv6_small_det_onnx', 'inference.onnx'), out: 'ocr-models/v6-small-det.onnx', size: 9880512 },
  { tool: '图片文字识别', urls: hf('PP-OCRv6_small_rec_onnx', 'inference.onnx'), out: 'ocr-models/v6-small-rec.onnx', size: 21159378 },
  { tool: '图片文字识别', urls: hf('PP-OCRv6_small_rec_onnx', 'inference.yml'), out: 'ocr-models/v6-small-dict.json', dict: true },
  { tool: '手写体生成', urls: GH.map(u => u + 'hand.npz'), out: 'pen-models/hand.npz', size: 5800624 },
  { tool: '简笔画', urls: GH.map(u => u + 'sketch.npz'), out: 'pen-models/sketch.npz', size: 49845522 },
  { tool: '简笔画', urls: GH.map(u => u + 'words.npz'), out: 'pen-models/words.npz', size: 25875536 },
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

async function get(urls) {
  let last
  for (const u of urls) {
    try {
      const r = await fetch(u, { signal: AbortSignal.timeout(600_000) })
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      return new Uint8Array(await r.arrayBuffer())
    } catch (e) { last = e; console.warn(`  ${new URL(u).host} 下载失败：${e.message}`) }
  }
  throw last
}

const failed = new Set()
for (const f of FILES) {
  const dest = PUBLIC + f.out
  const have = await stat(dest).then(s => s.size, () => -1)
  if (have > 0 && (!f.size || have === f.size)) continue
  console.log(`[models] 下载 ${f.out}`)
  try {
    const buf = await get(f.urls)
    await mkdir(PUBLIC + f.out.split('/')[0], { recursive: true })
    if (f.dict) await writeFile(dest, JSON.stringify(parseDict(new TextDecoder().decode(buf))))
    else {
      if (f.size && buf.length !== f.size) console.warn(`  大小 ${buf.length} 与预期 ${f.size} 不同，模型可能更新过`)
      await writeFile(dest, buf)
    }
  } catch (e) {
    failed.add(f.tool)
    console.error(`[models] ${f.out} 下载失败：${e.message}`)
  }
}
if (failed.size) {
  console.error(`[models] 有模型没下载成功，${[...failed].join('、')}暂时不能用，其他工具不受影响。可以设置 HF_ENDPOINT / GITHUB_MIRROR 换镜像后重试：npm run models`)
  if (process.env.CI || process.env.VERCEL) process.exit(1) // 线上构建缺模型直接失败，免得部署一个用不了的版本
}
