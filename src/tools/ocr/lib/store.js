// 识别记录存在 IndexedDB（图片原件比较大，localStorage 放不下）
const DB = 'pixelkit-ocr', ST = 'records'
let dbp = null

function open() {
  dbp ||= new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1)
    r.onupgradeneeded = () => r.result.createObjectStore(ST, { keyPath: 'id' })
    r.onsuccess = () => res(r.result)
    r.onerror = () => rej(r.error)
  })
  return dbp
}

async function tx(mode, fn) {
  const db = await open()
  return new Promise((res, rej) => {
    const t = db.transaction(ST, mode), s = t.objectStore(ST)
    const out = fn(s)
    t.oncomplete = () => res(out?.result)
    t.onerror = () => rej(t.error)
    t.onabort = () => rej(t.error || new Error('存储失败'))
  })
}

export const all = async () => ((await tx('readonly', s => s.getAll())) || []).sort((a, b) => b.time - a.time)
export const put = rec => tx('readwrite', s => s.put(rec))
export const del = id => tx('readwrite', s => s.delete(id))
export const clear = () => tx('readwrite', s => s.clear())
