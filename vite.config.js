import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { fileURLToPath, URL } from 'node:url'

// base: './' 让打包结果放在任意子路径（如 GitHub Pages 的 /仓库名/）都能直接打开
export default defineConfig({
  base: './',
  plugins: [vue()],
  // 字体按 unicode-range 切片后很多文件很小，不内联才能做到“用到哪块才下载哪块”
  build: { assetsInlineLimit: 0 },
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
})
