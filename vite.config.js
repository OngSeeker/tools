import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { fileURLToPath, URL } from 'node:url'

// base: './' 让打包结果放在任意子路径（如 GitHub Pages 的 /仓库名/）都能直接打开
export default defineConfig({
  base: './',
  plugins: [vue()],
  // 字体按 unicode-range 切片后很多文件很小，不内联才能做到“用到哪块才下载哪块”
  build: { assetsInlineLimit: 0 },
  // jSquash 的编码器是 WASM，靠 new URL(..., import.meta.url) 找 .wasm 文件，不能被预构建
  optimizeDeps: {
    exclude: ['@jsquash/avif', '@jsquash/jpeg', '@jsquash/webp', '@jsquash/oxipng', 'onnxruntime-web'],
    include: ['upng-js', 'utif2', 'gifenc'], // CommonJS 包，Worker 里用到，提前转成 ESM
  },
  worker: { format: 'es' },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
})
