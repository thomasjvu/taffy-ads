import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react'
import type { Creative, ServePayload } from '../core/types.js'
import { useTaffyConfig } from './context.js'
import { adsFetchInit } from './fetch-opts.js'
import { adHref, cleanBase, isInternalHref, postEvent } from '../browser/track.js'
import { type AdLinkProps } from './useAd.js'
import { useViewRef } from './useViewRef.js'

export type UseThinkingAdOptions = {
  /** True while waiting for first assistant token. */
  active: boolean
  /** Publisher appId (inherits from `<TaffyProvider>` when omitted). */
  appId?: string
  /** Base path/URL for ads API (inherits from `<TaffyProvider>` or defaults to `/api/ads`). */
  baseUrl?: string
  /** Cache fill this long (ms) across consecutive waits (default 30s). */
  cacheMs?: number
  headers?: Record<string, string>
  onImpression?: (payload: ServePayload) => void
  onClick?: (payload: ServePayload) => void
  onError?: (error: Error) => void
}

export type UseThinkingAdResult = {
  creative: Creative | null
  impressionId: string | null
  line: string | null
  trackClick: () => void
  linkProps: AdLinkProps | null
}

type CacheEntry = { payload: ServePayload; at: number }

const fillCache = new Map<string, CacheEntry>()

export function useThinkingAd({
  active,
  appId: appIdProp,
  baseUrl: baseUrlProp,
  cacheMs = 30_000,
  headers,
  onImpression,
  onClick,
  onError,
}: UseThinkingAdOptions): UseThinkingAdResult {
  const ctx = useTaffyConfig()
  const appId = appIdProp ?? ctx.appId
  const baseUrl = cleanBase(baseUrlProp ?? ctx.baseUrl ?? '/api/ads')
  const fetchImpl = ctx.fetchImpl
  const credentials = ctx.credentials

  const [payload, setPayload] = useState<ServePayload | null>(null)
  const fetchedForActive = useRef(false)
  const callbacksRef = useRef({ onImpression, onClick, onError })
  callbacksRef.current = { onImpression, onClick, onError }

  const headersKey = JSON.stringify({
    ...(ctx.headers ?? {}),
    ...(headers ?? {}),
  })
  const cacheKey = appId ? `${baseUrl}|${appId}:llm_thinking` : ''

  useEffect(() => {
    if (!active) {
      fetchedForActive.current = false
      setPayload(null)
      return
    }
    if (!appId) return
    if (fetchedForActive.current) return
    fetchedForActive.current = true

    const cached = fillCache.get(cacheKey)
    if (cached && Date.now() - cached.at < cacheMs) {
      setPayload(cached.payload)
      return
    }

    let cancelled = false
    const mergedHeaders: Record<string, string> = headersKey
      ? (JSON.parse(headersKey) as Record<string, string>)
      : {}
    const q = new URLSearchParams({
      placement: 'llm_thinking',
      appId,
    })
    const f = fetchImpl ?? globalThis.fetch
    f(
      `${baseUrl}/v1/serve?${q}`,
      adsFetchInit(baseUrl, {
        headers: mergedHeaders,
        ...(credentials ? { credentials } : {}),
      }),
    )
      .then((r) => r.json() as Promise<Partial<ServePayload>>)
      .then((d) => {
        if (cancelled || !d.creative) return
        const served: ServePayload = {
          creative: d.creative,
          campaignId: d.campaignId ?? d.creative.campaignId,
          house: Boolean(d.house),
          impressionId: typeof d.impressionId === 'string' ? d.impressionId : '',
        }
        fillCache.set(cacheKey, { payload: served, at: Date.now() })
        setPayload(served)
        callbacksRef.current.onImpression?.(served)
      })
      .catch((err) => {
        if (cancelled) return
        callbacksRef.current.onError?.(
          err instanceof Error ? err : new Error(String(err)),
        )
      })

    return () => {
      cancelled = true
    }
  }, [active, appId, baseUrl, cacheMs, cacheKey, headersKey, fetchImpl, credentials])

  const trackClick = useCallback(() => {
    if (!payload?.creative) return
    // A clicked impression is used up; the next wait needs a fresh one.
    if (cacheKey) fillCache.delete(cacheKey)
    postEvent(`${baseUrl}/v1/click`, { impressionId: payload.impressionId }, fetchImpl)
    callbacksRef.current.onClick?.(payload)
  }, [payload, baseUrl, cacheKey, fetchImpl])

  const viewRef = useViewRef(baseUrl, payload?.impressionId, fetchImpl)

  const line = payload?.creative
    ? payload.creative.thinkingText?.trim() ||
      payload.creative.title ||
      payload.creative.body ||
      'Sponsored'
    : null

  const linkProps = useMemo<AdLinkProps | null>(() => {
    if (!payload?.creative) return null
    const internal = isInternalHref(payload.creative.href)
    return {
      ref: viewRef,
      href: adHref(baseUrl, payload),
      ...(internal ? {} : { target: '_blank' as const }),
      rel: internal ? 'sponsored' : 'sponsored noopener noreferrer',
      onClick: (e) => {
        e.stopPropagation()
        if (internal) return trackClick()
        if (cacheKey) fillCache.delete(cacheKey)
        callbacksRef.current.onClick?.(payload)
      },
    }
  }, [payload, baseUrl, cacheKey, viewRef, trackClick])

  return {
    creative: payload?.creative ?? null,
    impressionId: payload?.impressionId ?? null,
    line,
    trackClick,
    linkProps,
  }
}

export type ThinkingAdProps = UseThinkingAdOptions & {
  className?: string
  style?: CSSProperties
  unstyled?: boolean
  /** Disclosure badge (default `'Ad · Sponsored'`). */
  badge?: ReactNode
  /** Shown while `active` is true before an ad loads (default `'…'`). */
  idleFallback?: ReactNode
  /** Custom renderer for full layout control. */
  render?: (result: UseThinkingAdResult) => ReactNode
}

const thinkingFallbackStyle: CSSProperties = {
  display: 'inline-flex',
  flexDirection: 'column',
  maxWidth: '100%',
  gap: 2,
  padding: '6px 10px',
  borderRadius: 8,
  border: '1px solid var(--taffy-border, rgba(127,127,127,0.28))',
  background: 'var(--taffy-bg, transparent)',
  color: 'var(--taffy-text, inherit)',
  textDecoration: 'none',
  fontFamily: 'var(--taffy-font, system-ui, sans-serif)',
}

/**
 * Inline sponsored line shown instead of "…" while an LLM/agent is generating.
 * Hides immediately when `active` becomes false.
 */
export function ThinkingAd({
  active,
  appId,
  baseUrl,
  cacheMs,
  headers,
  className = '',
  style,
  unstyled = false,
  badge = 'Ad · Sponsored',
  idleFallback = '…',
  render,
  onImpression,
  onClick,
  onError,
}: ThinkingAdProps) {
  const result = useThinkingAd({
    active,
    appId,
    baseUrl,
    cacheMs,
    headers,
    onImpression,
    onClick,
    onError,
  })

  if (!active) return null
  if (render) return <>{render(result)}</>

  if (!result.creative || !result.linkProps) {
    return (
      <span
        className={`taffy-thinking__idle ${className}`.trim()}
        style={unstyled ? style : { opacity: 0.65, ...style }}
      >
        {idleFallback}
      </span>
    )
  }

  return (
    <a
      {...result.linkProps}
      data-taffy-slot="thinking"
      className={`taffy-thinking ${className}`.trim()}
      style={unstyled ? style : { ...thinkingFallbackStyle, ...style }}
    >
      <span
        className="taffy-thinking__badge"
        style={
          unstyled
            ? undefined
            : {
                fontSize: 9,
                fontWeight: 600,
                letterSpacing: '0.06em',
                textTransform: 'uppercase',
                opacity: 0.65,
              }
        }
      >
        {badge}
      </span>
      <span
        className="taffy-thinking__line"
        style={unstyled ? undefined : { fontSize: 12, lineHeight: 1.35 }}
      >
        {result.line}
      </span>
    </a>
  )
}

/**
 * @deprecated Application-specific credit gating helper; gate `<ThinkingAd active={...} />`
 * directly with your own entitlement logic. Kept for backwards compatibility.
 */
export function shouldShowThinkingAds(args: {
  paymentsRequired: boolean
  credits: number | null
  liteThreshold?: number
}): boolean {
  const threshold = args.liteThreshold ?? 100
  if (!args.paymentsRequired) return true
  if (args.credits === null) return true
  return args.credits <= threshold
}
