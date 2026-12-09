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
]
