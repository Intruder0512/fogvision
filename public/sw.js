// Makes the site work offline. Pages come from the network first, so updates show at once.
// Built files, the detector and the models never change under the same name, so the saved copy wins.
const CACHE = 'fogvision-v1'

self.addEventListener('install', () => self.skipWaiting())

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key)
    await self.clients.claim()
    // The first visit loaded its files before this worker was in charge. Fetch them again to save them.
    for (const client of await self.clients.matchAll()) client.postMessage('save-loaded-files')
  })())
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== location.origin || request.headers.has('range')) return
  event.respondWith(/\/(assets|models)\//.test(url.pathname) ? savedFirst(request) : networkFirst(event))
})

async function savedFirst(request) {
  const cache = await caches.open(CACHE)
  const saved = await cache.match(request.url)
  if (saved) return saved
  const response = await fetch(request)
  if (response.status === 200) await cache.put(request.url, response.clone()).catch(() => {})
  return response
}

async function networkFirst(event) {
  const { request } = event
  const cache = await caches.open(CACHE)
  const key = request.mode === 'navigate' ? new URL('./', location.href).href : request.url
  try {
    const response = await fetch(request)
    if (response.status === 200) event.waitUntil(cache.put(key, response.clone()).catch(() => {}))
    return response
  } catch (error) {
    const saved = await cache.match(key)
    if (saved) return saved
    throw error
  }
}
