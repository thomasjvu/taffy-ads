import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
} from 'react'
import {
  normalizePlacement,
  type AdPlacement,
  type Creative,
  type ServePayload,
  type ServeResponse,
} from '../core/types.js'
import {
  adHref,
  assetUrl,
  cleanBase,
  isInternalHref,
  postEvent,
} from '../browser/track.js'
import { useTaffyConfig } from './context.js'
import { adsFetchInit } from './fetch-opts.js'
import { useViewRef } from './useViewRef.js'

export type AdStatus = 'idle' | 'loading' | 'filled' | 'empty' | 'error'

export type UseAdOptions = {
  placement: AdPlacement | string
  /** Publisher appId (inherits from `<TaffyProvider>` when omitted). */
  appId?: string
  /** Base path/URL for ads API (inherits from `<TaffyProvider>` or defaults to `/api/ads`). */
  baseUrl?: string
  /** Set `false` to defer fetching until ready. Default `true`. */
  enabled?: boolean
  /** Optional SSR / pre-fetched payload to render immediately without a client fetch. */
  initialAd?: ServePayload | null
  /** Optional extra request headers (for custom proxies). */
  headers?: Record<string, string>
  /** Called once when a creative is served. */
  onImpression?: (payload: ServePayload) => void
  /** Called when the user clicks the ad. */
  onClick?: (payload: ServePayload) => void
  /** Called when serve returns no creative or fails. */
  onEmpty?: () => void
  /** Called when the serve fetch errors. */
  onError?: (error: Error) => void
}

export type AdLinkProps = {
  /** Records the view once the link is on screen. Required for CPM billing. */
  ref: (element: HTMLAnchorElement | null) => void
  href: string
  target?: '_blank'
  rel?: string
  onClick: (e: MouseEvent<HTMLAnchorElement>) => void
}

export type UseAdResult = {
  creative: Creative | null
  campaignId: string | null
  impressionId: string | null
  house: boolean
  status: AdStatus
  error: Error | null
  /** Re-fetch a fresh creative from `/v1/serve`. */
  reload: () => void
  /** Record a click when your UI navigates without `linkProps.href`. */
  trackClick: () => void
  /** Spread onto an `<a>`: it tracks the view and the click for you. */
  linkProps: AdLinkProps | null
}

type DedupeEntry = {
  promise: Promise<ServeResponse>
  at: number
}

// Short-window dedupe prevents React 18/19 StrictMode double-mount from burning
// two CPM impressions for the same slot within the same mount frame.
const inFlightServes = new Map<string, DedupeEntry>()
const STRICT_MODE_DEDUPE_MS = 1_000

/**
 * Headless React hook for serving and tracking Taffy ads.
 * Gives full control over markup while handling StrictMode deduplication,
 * stable callbacks, SSR hydration, and popup-safe click beacons.
 */
export function useAd(options: UseAdOptions): UseAdResult {
  const ctx = useTaffyConfig()
  const appId = options.appId ?? ctx.appId
  const baseUrl = cleanBase(options.baseUrl ?? ctx.baseUrl ?? '/api/ads')
  const placement = normalizePlacement(options.placement)
  const enabled = options.enabled ?? true
  const fetchImpl = ctx.fetchImpl
  const credentials = ctx.credentials

  const [payload, setPayload] = useState<ServePayload | null>(
    options.initialAd ?? null,
  )
  const [status, setStatus] = useState<AdStatus>(
    options.initialAd ? 'filled' : enabled ? 'loading' : 'idle',
  )
  const [error, setError] = useState<Error | null>(null)
  const [reloadTick, setReloadTick] = useState(0)

  // Stabilize callbacks in refs so inline arrows never cause re-fetches / CPM burn
  const callbacksRef = useRef({
    onImpression: options.onImpression,
    onClick: options.onClick,
    onEmpty: options.onEmpty,
    onError: options.onError,
  })
  callbacksRef.current = {
    onImpression: options.onImpression,
    onClick: options.onClick,
    onEmpty: options.onEmpty,
    onError: options.onError,
  }

  const headersKey = JSON.stringify({
    ...(ctx.headers ?? {}),
    ...(options.headers ?? {}),
  })
  const initialUsedRef = useRef(Boolean(options.initialAd))

  const reload = useCallback(() => {
    initialUsedRef.current = false
    setReloadTick((t) => t + 1)
  }, [])

  useEffect(() => {
    if (!enabled) {
      setStatus('idle')
      return
    }
    if (!appId) {
      if (
        typeof process !== 'undefined' &&
        process.env?.NODE_ENV !== 'production'
      ) {
        console.warn(
          '[taffy-ads/react] Missing `appId`. Pass `appId` to <TaffyProvider> or directly to <AdSlot> / useAd().',
        )
      }
      setPayload(null)
      setStatus('empty')
      callbacksRef.current.onEmpty?.()
      return
    }
    if (initialUsedRef.current && reloadTick === 0 && options.initialAd) {
      callbacksRef.current.onImpression?.(options.initialAd)
      return
    }

    let cancelled = false
    setStatus('loading')
    setError(null)

    const mergedHeaders: Record<string, string> = headersKey
      ? (JSON.parse(headersKey) as Record<string, string>)
      : {}
    const q = new URLSearchParams({ placement, appId })
    const url = `${baseUrl}/v1/serve?${q}`
    const dedupeKey = `${url}|${headersKey}|${reloadTick}`

    const now = Date.now()
    const existing = inFlightServes.get(dedupeKey)
    let promise: Promise<ServeResponse>
    if (existing && now - existing.at < STRICT_MODE_DEDUPE_MS) {
      promise = existing.promise
    } else {
      const f = fetchImpl ?? globalThis.fetch
      promise = f(
        url,
        adsFetchInit(baseUrl, {
          headers: mergedHeaders,
          ...(credentials ? { credentials } : {}),
        }),
      ).then(async (res) => {
        const body = (await res.json().catch(() => ({
          creative: null,
        }))) as ServeResponse
        if (!res.ok) {
          throw new Error(
            ('error' in body && body.error) || `Serve failed (${res.status})`,
          )
        }
        return body
      })
      inFlightServes.set(dedupeKey, { promise, at: now })
      void promise.finally(() => {
        setTimeout(() => {
          const cur = inFlightServes.get(dedupeKey)
          if (cur && cur.promise === promise) {
            inFlightServes.delete(dedupeKey)
          }
        }, STRICT_MODE_DEDUPE_MS)
      })
    }

    promise
      .then((data) => {
        if (cancelled) return
        if (data && data.creative) {
          const served: ServePayload = {
            creative: data.creative,
            campaignId: data.campaignId,
            house: Boolean(data.house),
            impressionId: data.impressionId,
          }
          setPayload(served)
          setStatus('filled')
          callbacksRef.current.onImpression?.(served)
        } else {
          setPayload(null)
          setStatus('empty')
          callbacksRef.current.onEmpty?.()
        }
      })
      .catch((err) => {
        if (cancelled) return
        const e = err instanceof Error ? err : new Error(String(err))
        setPayload(null)
        setError(e)
        setStatus('error')
        callbacksRef.current.onError?.(e)
        callbacksRef.current.onEmpty?.()
      })

    return () => {
      cancelled = true
    }
  }, [
    enabled,
    appId,
    baseUrl,
    placement,
    headersKey,
    reloadTick,
    fetchImpl,
    credentials,
    options.initialAd,
  ])

  const trackClick = useCallback(() => {
    if (!payload?.creative) return
    postEvent(`${baseUrl}/v1/click`, { impressionId: payload.impressionId }, fetchImpl)
    callbacksRef.current.onClick?.(payload)
  }, [payload, baseUrl, fetchImpl])

  const viewRef = useViewRef(baseUrl, payload?.impressionId, fetchImpl)

  const linkProps = useMemo<AdLinkProps | null>(() => {
    if (!payload?.creative) return null
    const internal = isInternalHref(payload.creative.href)
    return {
      ref: viewRef,
      href: adHref(baseUrl, payload),
      ...(internal ? {} : { target: '_blank' as const }),
      rel: internal ? 'sponsored' : 'sponsored noopener noreferrer',
      // The redirect link records external clicks itself.
      onClick: () => {
        if (internal) trackClick()
        else callbacksRef.current.onClick?.(payload)
      },
    }
  }, [payload, baseUrl, viewRef, trackClick])

  const creative = useMemo(() => {
    const raw = payload?.creative
    if (!raw?.imageUrl) return raw ?? null
    return { ...raw, imageUrl: assetUrl(baseUrl, raw.imageUrl) }
  }, [payload, baseUrl])

  return {
    creative,
    campaignId: payload?.campaignId ?? null,
    impressionId: payload?.impressionId ?? null,
    house: payload?.house ?? false,
    status,
    error,
    reload,
    trackClick,
    linkProps,
  }
}
