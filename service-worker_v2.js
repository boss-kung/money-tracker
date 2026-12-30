// The query is this worker's release id: a fresh URL per release, so an HTTP
// cache can never hand a new worker the previous manifest.
importScripts(`./release_manifest.js${self.location.search || ''}`)

const APP_VERSION = self.MT_RELEASE.version
const CACHE_PREFIX = 'money-tracker-v2'
const CACHE_NAME = `${CACHE_PREFIX}-${self.MT_RELEASE.id || APP_VERSION}`

// Every file of a release comes from that release's own cache, filled as a
// whole at install. Files of two releases never meet in one page: a new
// release is only used after its worker takes over (see activate).
const STATIC_ASSETS = self.MT_RELEASE.coreAssets
const CORE_PATHS = new Set(STATIC_ASSETS.map(asset => new URL(asset, self.location.href).pathname))

self.addEventListener('push', event => {
  let payload = {}
  try { payload = event.data?.json() || {} } catch (_) {}
  const title = payload.title || 'Financial Tracker'
  event.waitUntil(
    self.registration.showNotification(title, {
      body: payload.body || '',
      icon: payload.icon || './assets/icon.svg',
      badge: payload.badge || './assets/icon.svg',
      tag: payload.tag || 'money-tracker',
      renotify: payload.renotify || false,
      data: payload.data || {},
      actions: payload.actions || [{ action: 'open', title: 'เปิดแอป' }],
    })
  )
})

function isSameOrigin(request) {
  try { return new URL(request.url).origin === self.location.origin } catch (_) { return false }
}

async function putIfUsable(cache, request, response) {
  if (!response || !response.ok) return null  // null so callers fall back to cache on 5xx/4xx
  const type = response.type
  if (type && type !== 'basic' && type !== 'default') return null
  await cache.put(request, response.clone())
  return response
}

async function fetchAsset(cache, asset) {
  const url = new URL(asset, self.location.href)
  url.searchParams.set('v', self.MT_RELEASE.id || APP_VERSION)
  const response = await fetch(new Request(url.href, { cache: 'reload' }))
  if (!(await putIfUsable(cache, asset, response))) throw new Error(`${asset}: ${response?.status || 'unusable response'}`)
}

// Every coreAsset is needed to start offline. If one cannot be cached the
// install fails: the browser keeps the current worker and its complete cache
// (activate would otherwise delete it) and tries the update again later.
async function precache() {
  // Asked for a newer release than the manifest that arrived (a stale copy on
  // the way here): installing now would pass the old files off as the new ones.
  const wanted = new URL(self.location.href).searchParams.get('v') || ''
  if (wanted && wanted !== self.MT_RELEASE.id && APP_VERSION < wanted) throw new Error(`release ${wanted} is not served yet`)
  const cache = await caches.open(CACHE_NAME)
  // The files of a release never change, so a complete set is used as it is.
  const present = await Promise.all(STATIC_ASSETS.map(asset => cache.match(asset)))
  if (present.length && present.every(Boolean)) return
  const failed = []
  await Promise.all(STATIC_ASSETS.map(async asset => {
    try { await fetchAsset(cache, asset) } catch (_) {
      try { await fetchAsset(cache, asset) } catch (error) { failed.push(String(error?.message || asset)) }
    }
  }))
  if (!failed.length && !(await cacheHoldsThisRelease(cache))) failed.push('files of another release')
  if (failed.length) {
    await caches.delete(CACHE_NAME).catch(() => false)
    throw new Error(`precache incomplete: ${failed.join(', ')}`)
  }
}

// A deploy can happen while the files are being fetched. The manifest and the
// HTML both name their release, so a mixed set is refused and fetched again.
async function cacheHoldsThisRelease(cache) {
  const text = async asset => {
    if (!STATIC_ASSETS.includes(asset)) return null
    return (await (await cache.match(asset))?.text()) || ''
  }
  const manifest = await text('./release_manifest.js')
  const html = await text('./index.html')
  return (manifest === null || (manifest.includes(`'${APP_VERSION}'`) && manifest.includes(`const build = '${self.MT_RELEASE.build || ''}'`)))
    && (html === null || html.includes(`?v=${APP_VERSION}"`))
}

async function matchCached(request, fallbackUrl = '') {
  const cache = await caches.open(CACHE_NAME)
  return (await cache.match(request, { ignoreSearch: true })) ||
    (fallbackUrl ? await cache.match(fallbackUrl, { ignoreSearch: true }) : null)
}

// The browser may evict a cache. The page then loads from the network, and
// the whole set is stored again in the background (never a single file, which
// could belong to a newer release).
let repairing = null
function repairCache() {
  repairing ||= precache().catch(() => {}).finally(() => { repairing = null })
  return repairing
}

async function coreFromCache(request, event, fallbackUrl = '') {
  const cached = await matchCached(request, fallbackUrl)
  if (cached) return cached
  const response = await fetch(request).catch(() => null)
  if (response?.ok) event?.waitUntil?.(repairCache())
  return response || Response.error()
}

// Only the app itself (scope root or index.html) may be answered straight
// from the cached shell. rescue.html, privacy.html and demo/index.html are
// their own documents: answering them with index.html showed the app instead
// (and, for the demo, broke its relative CSS) until a second visit. They get
// their last copy or the network, and fall back to the shell only when offline
// and never cached.
function isAppShellNavigation(request) {
  const scope = new URL('./', self.location.href).pathname
  const path = new URL(request.url).pathname
  return path === scope || path === `${scope}index.html`
}

async function pageOutsideShell(request, event) {
  const cache = await caches.open(CACHE_NAME)
  const cached = await matchCached(request)
  const fresh = fetch(request, { cache: 'reload' })
    .then(response => putIfUsable(cache, request, response))
    .catch(() => null)
  if (cached) {
    if (event?.waitUntil) event.waitUntil(fresh)
    else fresh.catch(() => null)
    return cached
  }
  return (await fresh) || (await matchCached('./index.html')) || Response.error()
}

async function staleWhileRevalidate(request, event) {
  const cache = await caches.open(CACHE_NAME)
  const cached = await matchCached(request)
  const fresh = fetch(request)
    .then(response => putIfUsable(cache, request, response))
    .catch(() => null)
  if (cached) {
    if (event?.waitUntil) event.waitUntil(fresh)
    else fresh.catch(() => null)
    return cached
  }
  return (await fresh) || Response.error()
}

self.addEventListener('install', event => {
  event.waitUntil(precache())
})

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys
          .filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
          .map(key => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  )
})

self.addEventListener('message', event => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting()
  }
})

function routeHash(route = '') {
  const map = {
    dashboard: '#dashboard',
    addTx: '#dashboard?open=addTx',
    transactions: '#transactions',
    wallets: '#wallets',
    reports: '#reports',
    plan: '#plan',
    more: '#more',
    upcomingBills: '#plan?open=upcomingBills',
    creditCards: '#wallets?open=creditCards',
    goals: '#plan?open=goals',
    recurring: '#plan?open=recurring',
    budgets: '#plan?open=budgets',
    privileges: '#wallets?open=privileges',
    open: '#dashboard',
  }
  return map[route] || '#dashboard'
}

function notificationRoute(data = {}, action = '') {
  return (action && action !== 'open') ? action : (data.route || 'dashboard')
}

function notificationTargetUrl(data = {}, action = '') {
  const route = notificationRoute(data, action)
  return new URL(`./index.html${routeHash(route)}`, self.location.href).href
}

self.addEventListener('notificationclick', event => {
  event.notification?.close()
  const data = event.notification?.data || {}
  const action = event.action || ''
  const route = notificationRoute(data, action)
  const targetUrl = notificationTargetUrl(data, action)
  event.waitUntil((async () => {
    const windowClients = await clients.matchAll({ type: 'window', includeUncontrolled: true })
    const scopePath = new URL('./', self.location.href).pathname
    const target = new URL(targetUrl)
    for (const client of windowClients) {
      const url = new URL(client.url)
      const sameAppShell = url.pathname === target.pathname || url.pathname === scopePath || url.pathname === `${scopePath}index.html`
      if (url.origin === target.origin && sameAppShell) {
        await client.focus()
        // postMessage is reliable on iOS PWA; client.navigate() often fails silently
        try { client.postMessage({ type: 'NOTIFICATION_NAVIGATE', route }) } catch (_) {}
        return
      }
    }
    await clients.openWindow(targetUrl)
  })())
})

self.addEventListener('fetch', event => {
  const request = event.request
  if (request.method !== 'GET' || !isSameOrigin(request)) return

  const url = new URL(request.url)
  // The app asks the server itself which release is current.
  if (url.searchParams.has('mt_release_check')) return
  const acceptsHtml = request.mode === 'navigate' || (request.headers.get('accept') || '').includes('text/html')

  if (acceptsHtml && !isAppShellNavigation(request)) {
    event.respondWith(pageOutsideShell(request, event))
    return
  }

  if (acceptsHtml) {
    event.respondWith(coreFromCache(request, event, './index.html'))
    return
  }

  if (CORE_PATHS.has(url.pathname)) {
    event.respondWith(coreFromCache(request, event))
    return
  }

  event.respondWith(staleWhileRevalidate(request, event))
})
