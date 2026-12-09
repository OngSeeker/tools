# PIXEL·KIT 像素工具箱

一组纯前端小工具，Vue 3 + Vite 构建，打包后是纯静态网页。所有计算都在浏览器本地完成，不上传任何数据。

## 已有工具

| 工具 | 说明 |
| --- | --- |
| 测试素材生成器 | 生成任意格式（PNG / JPEG / WebP / AVIF / GIF / BMP / TIFF / ICO / SVG）、任意像素、宽高比、**精确文件大小**的测试图片；录制 MP4 / WebM / MKV 测试视频（带时间码、帧号、音画同步提示音），或导出 GIF 动图 / PNG 序列 |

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
  components/             通用像素风组件
  shared/                 通用工具函数
  styles/theme.css        新粗野主义 × 像素风主题
  tools/
    registry.js           工具注册表
    media-generator/      测试素材生成器
      MediaGenerator.vue
      lib/                画面绘制、编码器、格式检测、生成流程
```

## 字体

- 中文像素字体：[Fusion Pixel Font](https://github.com/TakWolf/fusion-pixel-font)（OFL-1.1），按 Unicode 区块切片，只加载页面用到的字
- 英文像素字体：Press Start 2P（OFL-1.1）
