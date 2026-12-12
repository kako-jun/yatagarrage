// Build date is stamped into CACHE_NAME at build time (in the output, not this source file)
const CACHE_NAME = 'yatagarrage-__BUILD_DATE__'

const PRECACHE_URLS = ['/', '/manifest.webmanifest']

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting())
  )
})

self.addEventListener('activate', (event) => {
  // clients.claim() stays inside waitUntil so activation does not
  // complete before the claim settles
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(names.filter((name) => name !== CACHE_NAME).map((name) => caches.delete(name)))
      )
      .then(() => self.clients.claim())
  )
})

// Network-first strategy: always try network, fall back to cache when offline
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return
  // Don't intercept blob: or data: URLs
  const url = event.request.url
  if (url.startsWith('blob:') || url.startsWith('data:')) return
  // Don't intercept cross-origin requests (API calls etc.)
  if (!url.startsWith(self.location.origin)) return

  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (response.ok) {
          const clone = response.clone()
          // cache.put can reject (e.g. 206 responses); caching is
          // best-effort, so swallow rejections instead of leaking them
          caches
            .open(CACHE_NAME)
            .then((cache) => cache.put(event.request, clone).catch(() => {}))
        }
        return response
      })
      .catch(() =>
        caches
          .match(event.request)
          .then((cached) => cached || new Response('Offline', { status: 503 }))
      )
  )
})
