// 工具之间传数据：A 工具把内容交给 B 工具并跳转过去（如 cURL 响应 → JSON 解析器）
// 先放内存，同时写 sessionStorage，刷新页面也不丢

const mem = new Map()
const KEY = id => 'pixelkit.handoff.' + id

export function handoff(router, toolId, data) {
  mem.set(toolId, data)
  // 只有文本才写 sessionStorage（图片文件等对象只放内存）
  if (typeof data === 'string') try { sessionStorage.setItem(KEY(toolId), data) } catch { /* 太大存不下就只放内存 */ }
  router.push({ path: '/' + toolId, query: { from: 'handoff' } })
}

export function receive(toolId) {
  let d = mem.get(toolId)
  if (d == null) { try { d = sessionStorage.getItem(KEY(toolId)) } catch { d = null } }
  mem.delete(toolId)
  try { sessionStorage.removeItem(KEY(toolId)) } catch { /* ignore */ }
  return d
}
