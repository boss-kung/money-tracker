/* Ordered, coalesced loader for optional feature modules. */
;(function (root) {
  'use strict'
  const release = root.MT_RELEASE || { version: '', deferredAssets: [] }
  const baseHref = /\/demo(?:\/|$)/.test(root.location?.pathname || '')
    ? new URL('../', root.location.href)
    : new URL('./', root.location.href)
  const assetByName = new Map((release.deferredAssets || []).map(asset => [String(asset).split('/').pop(), asset]))
  const groups = {
    notifications: ['notification_snapshot.js', 'notification_sync.js', 'notification_device_lifecycle.js', 'notifications_v2.js'],
    advanced: ['split_bill.js', 'loans_v2.js'],
    capture: ['quick_capture.js', 'shortcut_capture_core.js', 'shortcut_profile_core.js', 'shortcut_capture.js', 'shortcut_profiles.js'],
    onboarding: ['onboarding.js'],
    statement: ['statement_import_core.js', 'statement_import.js'],
  }
  const states = new Map()
  const pending = new Map()
  const loadedAssets = new Set()
  const timeoutMs = 12000

  function groupAssets(group) {
    const names = groups[group]
    if (!names) throw new Error(`Unknown feature group: ${group}`)
    return names.map(name => assetByName.get(name) || `./${name}`)
  }

  function loadScript(asset) {
    if (loadedAssets.has(asset)) return Promise.resolve(asset)
    return new Promise((resolve, reject) => {
      const script = document.createElement('script')
      const url = new URL(asset.replace(/^\.\//, ''), baseHref)
      if (release.version) url.searchParams.set('v', release.version)
      script.async = false
      script.src = url.href
      const timer = setTimeout(() => {
        script.remove()
        reject(new Error(`Timed out loading ${asset}`))
      }, timeoutMs)
      script.onload = () => { clearTimeout(timer); loadedAssets.add(asset); resolve(asset) }
      script.onerror = () => { clearTimeout(timer); script.remove(); reject(new Error(`Failed loading ${asset}`)) }
      ;(document.head || document.documentElement).appendChild(script)
    })
  }

  function load(group, options = {}) {
    const shouldRender = options.render !== false
    if (states.get(group) === 'ready') return Promise.resolve(true)
    if (pending.get(group)) {
      const inflight = pending.get(group)
      if (!shouldRender) return inflight
      return inflight.then(res => {
        try { root.App?.requestRender?.(`feature-ready:${group}`) } catch (_) {}
        return res
      })
    }
    states.set(group, 'loading')
    const promise = groupAssets(group)
      .reduce((chain, asset) => chain.then(() => loadScript(asset)), Promise.resolve())
      .then(() => {
        states.set(group, 'ready')
        if (shouldRender) {
          try { root.App?.requestRender?.(`feature-ready:${group}`) } catch (_) {}
        }
        return true
      })
      .catch(error => { states.set(group, 'error'); throw error })
      .finally(() => pending.delete(group))
    pending.set(group, promise)
    return promise
  }

  function ready(group) {
    return states.get(group) === 'ready'
  }

  function schedule(groupsToLoad = Object.keys(groups)) {
    const run = () => groupsToLoad
      .reduce((chain, group) => chain.then(() => load(group, { render:false }).catch(() => false)), Promise.resolve())
      .then(() => {
        if (groupsToLoad.length) {
          try { root.App?.requestRender?.('optional-features-ready') } catch (_) {}
        }
        return true
      })
    if (typeof root.requestIdleCallback === 'function') return root.requestIdleCallback(run, { timeout: 2500 })
    return root.setTimeout(run, 0)
  }

  root.MTFeatureLoader = Object.freeze({ load, ready, schedule, groups: Object.freeze(groups) })
})(typeof window !== 'undefined' ? window : globalThis)
