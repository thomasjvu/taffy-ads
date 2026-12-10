import type { CSSProperties, ReactNode } from 'react'
import type { AdPlacement, ServePayload } from '../core/types.js'
import { useAd, type UseAdResult } from './useAd.js'

export type AdSlotProps = {
  placement: AdPlacement | string
  /** Publisher appId (inherits from `<TaffyProvider>` when omitted). */
  appId?: string
  /** Base path or URL for ads API (inherits from `<TaffyProvider>` or defaults to `/api/ads`). */
  baseUrl?: string
  className?: string
  style?: CSSProperties
  /** Card grid vs compact sidebar strip. Default `'card'`. */
  variant?: 'card' | 'strip'
  /** Remove default inline fallback styling (use your own classes or `taffy-ads/react/styles.css`). */
  unstyled?: boolean
  /** Custom disclosure label (default `'Ad'`). */
  badge?: ReactNode
  /** Rendered when no creative is available (default `null`). */
  fallback?: ReactNode
  /** Rendered while the initial request is loading (default `null`). */
  loading?: ReactNode
  /** Pre-fetched SSR payload to render immediately without a client round-trip. */
  initialAd?: ServePayload | null
  /** Optional extra headers for custom proxy endpoints. */
  headers?: Record<string, string>
  /** Full custom renderer for headless layout control. */
  render?: (ad: UseAdResult) => ReactNode
  onImpression?: (payload: ServePayload) => void
  onClick?: (payload: ServePayload) => void
  onEmpty?: () => void
  onError?: (error: Error) => void
}

const stripFallbackStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  justifyContent: 'center',
  minHeight: '5.25rem',
  padding: '12px 14px',
  gap: 4,
  borderRadius: 'var(--taffy-radius, 12px)',
  border: '1px solid var(--taffy-border, rgba(127,127,127,0.28))',
  background: 'var(--taffy-bg, transparent)',
  color: 'var(--taffy-text, inherit)',
  textDecoration: 'none',
  fontFamily: 'var(--taffy-font, system-ui, sans-serif)',
}

const cardFallbackStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  overflow: 'hidden',
  borderRadius: 'var(--taffy-radius, 12px)',
  border: '1px dashed var(--taffy-border, rgba(127,127,127,0.32))',
  background: 'var(--taffy-bg, transparent)',
  color: 'var(--taffy-text, inherit)',
  textDecoration: 'none',
  fontFamily: 'var(--taffy-font, system-ui, sans-serif)',
}

export function AdSlot({
  placement,
  appId,
  baseUrl,
  className = '',
  style,
  variant = 'card',
  unstyled = false,
  badge = 'Ad',
  fallback = null,
  loading = null,
  initialAd,
  headers,
  render,
  onImpression,
  onClick,
  onEmpty,
  onError,
}: AdSlotProps) {
  const ad = useAd({
    placement,
    appId,
    baseUrl,
    initialAd,
    headers,
    onImpression,
    onClick,
    onEmpty,
    onError,
  })

  if (render) {
    return <>{render(ad)}</>
  }

  if (ad.status === 'loading') {
    return <>{loading}</>
  }

  if (!ad.creative || !ad.linkProps) {
    return <>{fallback}</>
  }

  const { creative, linkProps } = ad

  if (variant === 'strip') {
    return (
      <a
        {...linkProps}
        data-taffy-slot="strip"
        data-taffy-placement={creative.placement}
        className={`taffy-slot taffy-slot--strip ${className}`.trim()}
        style={unstyled ? style : { ...stripFallbackStyle, ...style }}
      >
        <span
          className="taffy-slot__badge"
          style={
            unstyled
              ? undefined
              : {
                  fontSize: 9,
                  fontWeight: 600,
                  letterSpacing: '0.08em',
                  textTransform: 'uppercase',
                  opacity: 0.65,
                }
          }
        >
          {badge}
        </span>
        <span
          className="taffy-slot__title"
          style={
            unstyled
              ? undefined
              : { fontSize: 13, fontWeight: 600, lineHeight: 1.3 }
          }
        >
          {creative.title}
        </span>
        {creative.body && (
          <span
            className="taffy-slot__body"
            style={
              unstyled
                ? undefined
                : {
                    fontSize: 11,
                    lineHeight: 1.4,
                    color: 'var(--taffy-muted, inherit)',
                    opacity: 0.8,
                  }
            }
          >
            {creative.body}
          </span>
        )}
      </a>
    )
  }

  return (
    <a
      {...linkProps}
      data-taffy-slot="card"
      data-taffy-placement={creative.placement}
      className={`taffy-slot taffy-slot--card ${className}`.trim()}
      style={unstyled ? style : { ...cardFallbackStyle, ...style }}
    >
      <div
        className="taffy-slot__media"
        style={
          unstyled
            ? undefined
            : {
                position: 'relative',
                aspectRatio: '3 / 4',
                background: 'var(--taffy-surface, rgba(127,127,127,0.1))',
                overflow: 'hidden',
              }
        }
      >
        {creative.imageUrl ? (
          <img
            src={creative.imageUrl}
            alt={creative.title}
            loading="lazy"
            className="taffy-slot__img"
            style={
              unstyled
                ? undefined
                : {
                    display: 'block',
                    width: '100%',
                    height: '100%',
                    objectFit: 'cover',
                  }
            }
          />
        ) : (
          <div
            className="taffy-slot__placeholder"
            style={
              unstyled
                ? undefined
                : {
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    height: '100%',
                    padding: 16,
                    textAlign: 'center',
                    fontSize: 12,
                    color: 'var(--taffy-muted, inherit)',
                    opacity: 0.8,
                  }
            }
          >
            {creative.body ?? creative.title}
          </div>
        )}
        <span
          className="taffy-slot__badge taffy-slot__badge--overlay"
          style={
            unstyled
              ? undefined
              : {
                  position: 'absolute',
                  top: 8,
                  left: 8,
                  padding: '2px 6px',
                  borderRadius: 4,
                  background: 'rgba(0,0,0,0.65)',
                  color: 'rgba(255,255,255,0.9)',
                  fontSize: 9,
                  fontWeight: 600,
                  letterSpacing: '0.08em',
                  textTransform: 'uppercase',
                }
          }
        >
          {badge}
        </span>
      </div>
      <div
        className="taffy-slot__content"
        style={unstyled ? undefined : { padding: 12 }}
      >
        <p
          className="taffy-slot__title"
          style={
            unstyled
              ? undefined
              : {
                  margin: 0,
                  fontSize: 14,
                  fontWeight: 600,
                  lineHeight: 1.3,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }
          }
        >
          {creative.title}
        </p>
        {creative.body && (
          <p
            className="taffy-slot__body"
            style={
              unstyled
                ? undefined
                : {
                    margin: '4px 0 0',
                    fontSize: 12,
                    lineHeight: 1.4,
                    color: 'var(--taffy-muted, inherit)',
                    opacity: 0.8,
                  }
            }
          >
            {creative.body}
          </p>
        )}
      </div>
    </a>
  )
}
