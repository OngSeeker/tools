// 预设、格式列表与浏览器能力检测

export const PRESETS = [
  ['图标', [[16, 16], [32, 32], [48, 48], [64, 64], [128, 128], [256, 256], [512, 512], [1024, 1024]]],
  ['横屏 / 视频标准', [[320, 240, 'QVGA'], [640, 480, 'VGA'], [854, 480, '480p'], [1280, 720, 'HD 720p'], [1920, 1080, 'Full HD 1080p'], [2560, 1440, 'QHD 1440p'], [3840, 2160, '4K UHD'], [4096, 2160, 'DCI 4K'], [7680, 4320, '8K UHD']]],
  ['竖屏 / 移动端', [[720, 1280, '竖屏 720p'], [1080, 1920, '竖屏 1080p'], [1080, 1350, 'Instagram 4:5'], [1170, 2532, 'iPhone 屏幕'], [1440, 3200, 'Android 2K 屏']]],
  ['其它', [[1200, 630, 'Open Graph 分享图'], [1500, 500, '横幅 Banner'], [2480, 3508, 'A4 @300dpi'], [2560, 1080, '超宽 21:9'], [100, 100], [1, 1, '1×1 像素']]],
]

export const RATIOS = ['自由', '1:1', '4:3', '3:2', '16:9', '21:9', '2:1', '3:4', '2:3', '4:5', '9:16', '9:21']

export const PATTERNS = [
  { id: 'gradient', label: '渐变' }, { id: 'bars', label: '彩条' }, { id: 'checker', label: '棋盘格' },
  { id: 'grid', label: '网格标尺' }, { id: 'noise', label: '噪点' }, { id: 'solid', label: '纯色' },
]

export const IMG = [
  { id: 'png', label: 'PNG', mime: 'image/png', ext: 'png' },
  { id: 'jpeg', label: 'JPEG', mime: 'image/jpeg', ext: 'jpg', lossy: true },
  { id: 'webp', label: 'WebP', mime: 'image/webp', ext: 'webp', lossy: true },
  { id: 'avif', label: 'AVIF', mime: 'image/avif', ext: 'avif', lossy: true },
  { id: 'gif', label: 'GIF', mime: 'image/gif', ext: 'gif' },
  { id: 'bmp', label: 'BMP', mime: 'image/bmp', ext: 'bmp' },
  { id: 'tiff', label: 'TIFF', mime: 'image/tiff', ext: 'tiff' },
  { id: 'ico', label: 'ICO', mime: 'image/x-icon', ext: 'ico' },
  { id: 'svg', label: 'SVG', mime: 'image/svg+xml', ext: 'svg' },
]

const VCANDS = [
  { id: 'mp4-h264', label: 'MP4 · H.264', ext: 'mp4', box: 'mp4', v: ['video/mp4;codecs=avc1.640028', 'video/mp4;codecs=avc1.4d0028', 'video/mp4;codecs=avc1.42E01E', 'video/mp4;codecs=avc1'], a: ['mp4a.40.2', 'opus'] },
  { id: 'mp4-hevc', label: 'MP4 · H.265', ext: 'mp4', box: 'mp4', v: ['video/mp4;codecs=hvc1.1.6.L120.90', 'video/mp4;codecs=hev1.1.6.L120.90'], a: ['mp4a.40.2', 'opus'] },
  { id: 'mp4-av1', label: 'MP4 · AV1', ext: 'mp4', box: 'mp4', v: ['video/mp4;codecs=av01.0.08M.08', 'video/mp4;codecs=av01'], a: ['opus', 'mp4a.40.2'] },
  { id: 'mp4-vp9', label: 'MP4 · VP9', ext: 'mp4', box: 'mp4', v: ['video/mp4;codecs=vp09.00.40.08', 'video/mp4;codecs=vp9'], a: ['opus'] },
  { id: 'webm-vp9', label: 'WebM · VP9', ext: 'webm', box: 'ebml', v: ['video/webm;codecs=vp9'], a: ['opus'] },
  { id: 'webm-vp8', label: 'WebM · VP8', ext: 'webm', box: 'ebml', v: ['video/webm;codecs=vp8'], a: ['opus', 'vorbis'] },
  { id: 'webm-av1', label: 'WebM · AV1', ext: 'webm', box: 'ebml', v: ['video/webm;codecs=av01', 'video/webm;codecs=av1'], a: ['opus'] },
  { id: 'mkv-h264', label: 'MKV · H.264', ext: 'mkv', box: 'ebml', v: ['video/x-matroska;codecs=avc1'], a: ['opus'] },
]

/** 检测浏览器能编码哪些图片 / 视频格式 */
export async function detectFormats() {
  const img = {}
  for (const f of IMG) img[f.id] = true
  for (const id of ['webp', 'avif']) {
    const f = IMG.find(x => x.id === id)
    const c = document.createElement('canvas'); c.width = c.height = 2
    const b = await new Promise(r => c.toBlob(r, f.mime, 0.8))
    img[id] = !!b && b.type === f.mime
  }
  const video = []
  const MR = window.MediaRecorder
  if (MR && HTMLCanvasElement.prototype.captureStream) {
    for (const v of VCANDS) {
      const vm = v.v.find(m => MR.isTypeSupported(m))
      if (!vm) continue
      const am = v.a.map(a => vm.replace(/codecs=([^;]+)$/, `codecs=$1,${a}`)).find(m => MR.isTypeSupported(m))
      video.push({ id: v.id, label: v.label, ext: v.ext, box: v.box, mime: vm, amime: am })
    }
  }
  video.push({ id: 'gif', label: 'GIF 动图', ext: 'gif' }, { id: 'pngseq', label: 'PNG 序列 ZIP', ext: 'zip' })
  return { img, video }
}
