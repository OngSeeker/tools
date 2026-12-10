# PIXEL·KIT 像素工具箱

一组纯前端小工具，Vue 3 + Vite 构建，打包后是纯静态网页。所有计算都在浏览器本地完成，不经过任何服务器。

## 已有工具

| 工具 | 说明 |
| --- | --- |
| 测试素材生成器 | 生成任意格式（PNG / JPEG / WebP / AVIF / GIF / BMP / TIFF / ICO / SVG）、任意像素、宽高比、**精确文件大小**的测试图片；录制 MP4 / WebM / MKV 测试视频（带时间码、帧号、音画同步提示音），或导出 GIF 动图 / PNG 序列；支持按数字 / 字母 / 自定义序号批量生成 |
| cURL 调试台 | 粘贴 curl 命令（bash 或 Chrome「复制为 cURL」）直接在浏览器发请求；JSON / XML / HTML 自动格式化高亮、图片预览、二进制十六进制查看、响应头、等价 fetch 代码；响应支持关键字搜索，JSON 可一键转到 JSON 解析器。受浏览器 CORS 限制，可配置代理前缀 |
| JSON 解析器 | 格式化 / 压缩 / 去转义，语法错误定位到行列；树形折叠浏览（虚拟滚动，十几万节点不卡）、关键字搜索、复制节点路径和值，大整数不丢精度 |
| 图片格式转换 | JPG / PNG / WebP / AVIF / GIF / BMP / ICO（多尺寸）/ TIFF / SVG 互转，输入还支持 HEIC（Safari）；透明背景填充、按比例或尺寸缩放；Base64 / Data URL 导入和复制；批量转换打包 ZIP |
| 图片压缩 | 批量压缩：JPG 用 mozjpeg，WebP / AVIF 用 libwebp / libavif，PNG 可选减色（类似 TinyPNG）或 oxipng 无损；可限制文件大小（自动找质量）和最长边；拖动分割线对比前后效果 |
| 二维码生成 | 输入文本 / 网址生成二维码；码制（QR / Data Matrix / PDF417 / Aztec / Code 128 / EAN-13）、容错率、码版本、掩码、边距、尺寸可调；前景 / 背景色、透明背景、码点和码眼样式、中间 Logo、底部文字；下载 PNG / SVG、复制图片；生成记录保存在本地，可放大查看、单个或打包下载 |
| 条码生成 | Code 128 / Code 39 / Code 93 / EAN-13 / EAN-8 / UPC-A / UPC-E / ISBN / ITF-14 / 交叉 25 / GS1-128 / Codabar / MSI / Pharmacode；每行一个批量生成，或按「前缀 + 序号」自动生成；条宽、条高、文字、校验位、留白、旋转、颜色、中文说明文字可调；下载 PNG / SVG，全部打包 ZIP |
| 小模型合集 | 能在浏览器里本地跑的小 AI 模型，首次打开时下载、之后离线可用，数据不上传：<br>**图片文字识别**：PaddleOCR PP-OCRv6，可选 small（31MB，准确，支持简繁中英日等 50 种语言）/ tiny（6MB，快）；拖入 / 选择 / Ctrl+V 粘贴，支持批量；原图上标出文字框，点框复制单行；全文可编辑，可选保留换行或合并段落；三档识别精度；导出 TXT / 带坐标的 JSON；记录存在 IndexedDB<br>**手写体生成**：PenGPT 手写模型（5.8MB），英文文字用 1192 种真人笔迹逐笔写出，可调工整到潦草、随机种子、墨色、粗细、行宽、行距、横线，书写动画可暂停，导出 SVG / PNG<br>**简笔画**：PenGPT 绘画模型 + TinyCLIP 文字编码（共 76MB），按英文描述一次画 1–9 张，可调贴合描述、墨量、笔画数（画的过程中拖动即时生效）、随机度、10 种画风来源，单张导出 SVG / PNG 或全部打包 ZIP |
| 字符检测 | 检测零宽 / 不可见字符、隐藏的 Unicode 标签字符（并解码出藏的内容）、文字方向控制符、控制字符、特殊空格、中英混排及间距、中英文标点混用、全角字母数字、形近的西里尔 / 希腊字母、未规范化的组合字符、乱码（�、锟斤拷、Ã©）、多余空白、Emoji；问题直接标在原文上，点一处定位，按项修复或一键清理（可 Ctrl+Z 撤销）；字数统计：中文算 2 / 算 1 的字符数、Word 口径字数、汉字、单词、标点、行数、UTF-8 / GBK 字节、UTF-16 长度、码点数，选中文字时只统计选中部分 |

## 本地开发

```bash
npm install
npm run dev      # 开发服务器
npm run build    # 打包到 dist/
npm run preview  # 预览打包结果
```

## 部署到 GitHub Pages

仓库里已经带了 `.github/workflows/deploy.yml`：

1. 把代码推到 GitHub 的 `main` 分支
2. 仓库 **Settings → Pages → Source** 选 **GitHub Actions**
3. 之后每次 push 都会自动构建发布

项目使用 hash 路由 + 相对路径（`base: './'`），放在任何子路径下都能直接用。

## 新增一个小工具

1. 在 `src/tools/` 下新建文件夹，例如 `src/tools/color-picker/ColorPicker.vue`
2. 在 `src/tools/registry.js` 里加一项：

```js
{
  id: 'color-picker',            // 路由地址 #/color-picker
  name: '取色器',
  en: 'COLOR PICK',
  desc: '一句话介绍',
  tags: ['HEX', 'RGB'],
  icon: 'image',                 // src/components/PxIcon.vue 里的图标名，可自行添加
  color: 'var(--pink)',          // 首页卡片底色
  component: () => import('./color-picker/ColorPicker.vue'),
}
```

首页卡片、顶部导航、路由都会自动生成。

### 可复用的东西

- `src/styles/theme.css`：主题变量与通用类（`.box` 窗口、`.box-h` 标题栏、`.btn`、`.btn-big`、`.chip`、`.field`、`.lbl`、`.pbar` 分段进度条……）
- `src/components/`：`PxIcon` 像素图标、`PxChips` 单选/多选标签组、`PxToggle` 开关
- `src/shared/bytes.js`：字节格式化、CRC32、ZIP 打包、触发下载

## 目录

```
src/
  App.vue                 顶栏 + 路由出口
  router.js               由 registry 自动生成路由
  views/Home.vue          工具列表首页
  components/             通用像素风组件（JsonTree 树形视图、PxSearchBox / PxTextSearch 搜索等）
  shared/                 通用工具函数（json.js 无损 JSON 解析、handoff.js 工具间传数据）
    image/                图片编解码：Worker 池、格式识别、批处理（转换 / 压缩共用）
  styles/theme.css        新粗野主义 × 像素风主题
  tools/
    registry.js           工具注册表
    media-generator/      测试素材生成器
      MediaGenerator.vue
      lib/                画面绘制、编码器、格式检测、生成流程、批量序号
    json-viewer/          JSON 解析器
    curl-runner/          cURL 调试台
      CurlRunner.vue
      lib/                curl 命令解析、响应格式化
    image-convert/        图片格式转换
    image-compress/       图片压缩
    qr-code/              二维码生成
      QrCode.vue
      lib/code.js         码生成（qrcode / bwip-js）与 Canvas、SVG 绘制
    barcode/              条码生成
      BarcodeGen.vue
      lib/barcode.js      bwip-js 出条码，叠加说明文字和旋转
    models/               小模型合集
      catalog.js          合集里的模型列表（新增模型在这里加一项）
      ModelHub.vue        合集首页
      ocr/                图片文字识别
        OcrTool.vue
        lib/ocr.worker.js PaddleOCR 推理：DB 文字检测 + CTC 识别（onnxruntime-web）
        lib/ocr.js        模型列表、Worker 调度、下载进度、按版面拼文本
      pen/                手写体生成 / 简笔画
        HandWrite.vue
        SketchDraw.vue
        lib/engine.js     PenGPT 推理引擎（摘自原作者的浏览器版，纯 JS + WebAssembly SIMD）
        lib/pen.worker.js 模型下载缓存、后台逐笔生成
        lib/pen.js        Worker 调度、笔迹转 SVG、书写动画、导出
    char-check/           字符检测
      CharCheck.vue
      lib/checks.js       各检测项（标记区间 + 修复规则）和字数统计
```

## 第三方编码库

图片转换 / 压缩用到：[jSquash](https://github.com/jamsinclair/jSquash)（mozjpeg、libwebp、libavif、oxipng 的 WASM 版，Apache-2.0）、[UPNG.js](https://github.com/photopea/UPNG.js)（MIT）、[UTIF.js](https://github.com/photopea/UTIF.js)（MIT）、[gifenc](https://github.com/mattdesl/gifenc)（MIT）。WASM 只在用到对应格式时才下载。

二维码生成用到：[node-qrcode](https://github.com/soldair/node-qrcode)（MIT）、[bwip-js](https://github.com/metafloor/bwip-js)（MIT，选了 QR 以外的码制才加载；条码生成也用它）。

小模型合集用到：

- 图片文字识别：[ONNX Runtime Web](https://github.com/microsoft/onnxruntime)（MIT）、[PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR) PP-OCRv6 检测 / 识别模型（Apache-2.0，官方 ONNX 版，[Hugging Face](https://huggingface.co/collections/PaddlePaddle/pp-ocrv6)）。
- 手写体生成 / 简笔画：[PenGPT](https://github.com/greydanus/pengpt)（Sam Greydanus，Apache-2.0）的模型权重和浏览器推理代码（`src/tools/models/pen/lib/engine.js`，许可证见同目录 `LICENSE`）；简笔画的文字编码器基于 TinyCLIP（MIT）。

模型文件比较大，不进 git：`npm run dev` / `npm run build` 前会自动执行 `npm run models`（`scripts/fetch-models.mjs`），把 OCR 模型下载到 `public/ocr-models/`、PenGPT 权重下载到 `public/pen-models/`（已下载的跳过）。huggingface.co 连不上时自动改用 hf-mirror.com，也可以设置 `HF_ENDPOINT` 指定镜像；github.com 慢可以设置 `GITHUB_MIRROR` 为下载加速前缀。打开对应页面时浏览器才下载所需模型，下载后存在浏览器缓存里。

## 字体

- 中文像素字体：[Fusion Pixel Font](https://github.com/TakWolf/fusion-pixel-font)（OFL-1.1），按 Unicode 区块切片，只加载页面用到的字
- 英文像素字体：Press Start 2P（OFL-1.1）
