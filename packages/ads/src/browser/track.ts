/**
 * Browser view and click tracking, shared by the React hooks and the
 * `<taffy-ad>` element so they cannot drift apart.
 */
import type { ServePayload } from '../core/types.js'

/** An ad counts as seen after half of it is on screen for this long. */
export const VIEW_MS = 1_000
export const VIEW_RATIO = 0.5

export function cleanBase(raw: string): string {
  return raw.trim().replace(/\/+$/, '').replace(/\/v1$/, '')
}

export function isInternalHref(href: string): boolean {
  return href.startsWith('/') && !href.startsWith('//')
}

/** Images the ad server hosts are relative to its API, not to the publisher. */
export function assetUrl(baseUrl: string, url: string): string {
  return url.startsWith('/v1/media/') ? `${cleanBase(baseUrl)}${url}` : url
}

/** External ads link through the click redirect; in-app links stay direct. */
export function adHref(baseUrl: string, ad: ServePayload): string {
  const { href } = ad.creative
  if (isInternalHref(href) || !ad.impressionId) return href
  return `${cleanBase(baseUrl)}/v1/r/${encodeURIComponent(ad.impressionId)}`
}

export function postEvent(
  url: string,
  body: object,
  fetchImpl: typeof fetch = globalThis.fetch,
): void {
  // text/plain needs no CORS preflight, so the request survives page unload.
  void fetchImpl(url, {
    method: 'POST',
    keepalive: true,
    credentials: 'omit',
    headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
    body: JSON.stringify(body),
  }).catch(() => undefined)
}

export function observeView(element: Element, onView: () => void): () => void {
  if (typeof IntersectionObserver === 'undefined') return () => undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let onScreen = false
  let done = false

  const stopTimer = () => {
    clearTimeout(timer)
    timer = undefined
  }
  const update = () => {
    if (done) return
    if (!onScreen || document.visibilityState !== 'visible') return stopTimer()
    timer ??= setTimeout(() => {
      done = true
      cleanup()
      onView()
    }, VIEW_MS)
  }
  const observer = new IntersectionObserver(
    (entries) => {
      const last = entries[entries.length - 1]
      onScreen = Boolean(last && last.intersectionRatio >= VIEW_RATIO)
      update()
    },
    { threshold: VIEW_RATIO },
  )
  const cleanup = () => {
    stopTimer()
    observer.disconnect()
    document.removeEventListener('visibilitychange', update)
  }
  observer.observe(element)
  document.addEventListener('visibilitychange', update)
  return cleanup
}

const reportedViews = new Set<string>()

/** Report one view per impression once `element` has really been seen. */
export function trackView(
  element: Element,
  baseUrl: string,
  impressionId: string,
  fetchImpl?: typeof fetch,
): () => void {
  if (!impressionId || reportedViews.has(impressionId)) return () => undefined
  return observeView(element, () => {
    if (reportedViews.has(impressionId)) return
    if (reportedViews.size > 1_000) reportedViews.clear()
    reportedViews.add(impressionId)
    postEvent(`${cleanBase(baseUrl)}/v1/view`, { impressionId }, fetchImpl)
  })
}
