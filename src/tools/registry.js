// 工具注册表：新增一个小工具 = 在 src/tools/ 下建文件夹 + 在这里加一项
export const tools = [
  {
    id: 'media-generator',
    name: '测试素材生成器',
    en: 'TEST MEDIA',
    desc: '生成任意格式、像素、宽高比、文件大小的测试图片与视频',
    tags: ['PNG', 'JPEG', 'WebP', 'GIF', 'SVG', 'MP4', 'WebM'],
    icon: 'image',
    color: 'var(--yellow)',
    component: () => import('./media-generator/MediaGenerator.vue'),
  },
  {
    id: 'curl-runner',
    name: 'cURL 调试台',
    en: 'CURL RUNNER',
    desc: '粘贴 curl 命令直接在浏览器里发请求，响应自动格式化高亮',
    tags: ['cURL', 'JSON', 'XML', 'HTML', 'HEADERS'],
    icon: 'terminal',
    color: 'var(--blue)',
    network: true, // 会向用户填写的地址发请求
    component: () => import('./curl-runner/CurlRunner.vue'),
  },
  {
    id: 'json-viewer',
    name: 'JSON 解析器',
    en: 'JSON VIEWER',
    desc: '格式化 / 压缩 / 去转义，树形折叠浏览，关键字搜索，复制节点路径，大整数不丢精度',
    tags: ['JSON', '树形', '搜索', '路径'],
    icon: 'braces',
    color: 'var(--green)',
    component: () => import('./json-viewer/JsonViewer.vue'),
  },
]
