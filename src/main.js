import { createApp } from 'vue'
import '@fontsource/press-start-2p/400.css'
import '@vp-tw/cjk-web-fonts-fusion-pixel-font/dist/12px/proportional/zh_hans/Fusion-Pixel-12px-Proportional-Simplified-Chinese.css'
import './styles/theme.css'
import App from './App.vue'
import { router } from './router.js'

createApp(App).use(router).mount('#app')
