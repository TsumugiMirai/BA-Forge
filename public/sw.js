// BA Forge service worker: keeps the site's files (code, game data, game
// pictures) in the browser, so a second visit opens without downloading
// them again. The build stamps BUILD (vite.config.ts); a new deploy has a new
// stamp, and the files kept for the old one are dropped. The page itself is
// always asked from the network first, so a new deploy shows at once.
// To switch this off for everyone, publish a sw.js that only unregisters.

const BUILD = '__BUILD__'
const CACHE = `forge-${BUILD}`
const BASE = new URL('./', self.registration.scope).pathname

self.addEventListener('install', () => {
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (key.startsWith('forge-') && key !== CACHE) await caches.delete(key)
      await self.clients.claim()
    })(),
  )
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  // only this site's own files (the online library's server is never kept)
  if (url.origin !== self.location.origin || !url.pathname.startsWith(BASE)) return

  if (req.mode === 'navigate') {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE)
        try {
          const res = await fetch(req)
          // the site's page itself (not …/tier/, which only forwards to it)
          if (res.ok && (url.pathname === BASE || url.pathname === `${BASE}index.html`)) await cache.put(BASE, res.clone())
          return res
        } catch (e) {
          // offline: the page kept from the last visit
          const kept = await cache.match(BASE)
          if (kept) return kept
          throw e
        }
      })(),
    )
    return
  }

  const path = url.pathname.slice(BASE.length)
  if (!path.startsWith('assets/') && !path.startsWith('data/')) return
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE)
      // kept by address without the query (the PNG export adds one)
      const key = url.origin + url.pathname
      const kept = await cache.match(key)
      if (kept) return kept
      const res = await fetch(req)
      if (res.ok && res.type === 'basic') await cache.put(key, res.clone())
      return res
    })(),
  )
})
