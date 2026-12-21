const SHELL_CACHE = `hostdeck-shell-${"__SHELL_VERSION__"}`
const SHELL_URLS = ["__SHELL_URLS__"]

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) => cache.addAll(SHELL_URLS))
  )
})

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter(
              (key) => key.startsWith("hostdeck-shell-") && key !== SHELL_CACHE
            )
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  )
})

self.addEventListener("message", (event) => {
  if (event.data?.type === "SKIP_WAITING") self.skipWaiting()
})

self.addEventListener("fetch", (event) => {
  const request = event.request
  const url = new URL(request.url)
  if (
    request.method !== "GET" ||
    url.origin !== self.location.origin ||
    url.pathname.startsWith("/api/")
  )
    return
  const isDocument = request.destination === "document"
  const shellUrl = isDocument ? "/index.html" : url.pathname
  if (!SHELL_URLS.includes(shellUrl)) return
  if (isDocument) {
    // 入口 HTML 走 Network First：在线刷新直取最新版本，离线或网络失败再回退缓存壳。
    // 不回写旧版本 SHELL_CACHE，避免旧缓存里混入不同版本的 index.html 与 hashed 资源。
    event.respondWith(
      fetch(request, { cache: "no-store" }).catch(async () => {
        const cache = await caches.open(SHELL_CACHE)
        const cached = await cache.match(shellUrl)
        return cached ?? Response.error()
      })
    )
    return
  }
  event.respondWith(
    caches
      .open(SHELL_CACHE)
      .then(async (cache) => (await cache.match(shellUrl)) ?? fetch(request))
  )
})
