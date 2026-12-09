import { createRouter, createWebHashHistory } from 'vue-router'
import Home from './views/Home.vue'
import { tools } from './tools/registry.js'

// 使用 hash 路由：部署到 GitHub Pages 等纯静态托管时刷新不会 404
export const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', component: Home, meta: { title: '像素工具箱' } },
    ...tools.map(t => ({ path: '/' + t.id, component: t.component, meta: { title: t.name, fullscreen: true, network: !!t.network } })),
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
})

router.afterEach(to => { document.title = `${to.meta.title} · PIXEL·KIT` })
