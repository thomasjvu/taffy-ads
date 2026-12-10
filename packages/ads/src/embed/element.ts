/**
 * Framework-agnostic `<taffy-ad>` Web Component for plain HTML, Vue, Svelte,
 * Astro, Angular, or any DOM environment.
 */
import {
  adHref,
  assetUrl,
  cleanBase,
  isInternalHref,
  postEvent,
  trackView,
} from '../browser/track.js'
import type { ServePayload, ServeResponse } from '../core/types.js'

export type RegisterTaffyAdOptions = {
  /** Custom tag name (default `'taffy-ad'`). */
  tagName?: string
  /** Default publisher appId when omitted on `<taffy-ad app-id="...">`. */
  defaultAppId?: string
  /** Default API base URL when omitted on `<taffy-ad base-url="...">`. */
  defaultBaseUrl?: string
}

const STYLES = `
:host{display:block;color-scheme:light dark;font-family:var(--taffy-font,system-ui,-apple-system,sans-serif)}
*{box-sizing:border-box}
a.slot{display:flex;flex-direction:column;text-decoration:none;overflow:hidden;border-radius:var(--taffy-radius,12px);border:1px solid var(--taffy-border,rgba(127,127,127,.28));background:var(--taffy-bg,Canvas);color:var(--taffy-text,CanvasText);transition:border-color 140ms ease}
a.slot:hover{border-color:var(--taffy-border-hover,rgba(127,127,127,.55))}
a.strip{min-height:5.25rem;justify-content:center;padding:12px 14px;gap:4px}
a.card{border-style:dashed}
.media{position:relative;aspect-ratio:3/4;background:var(--taffy-surface,rgba(127,127,127,.1));overflow:hidden}
.media img{display:block;width:100%;height:100%;object-fit:cover}
.placeholder{display:flex;align-items:center;justify-content:center;height:100%;padding:16px;text-align:center;font-size:12px;color:var(--taffy-muted,GrayText)}
.badge{font-size:9px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:var(--taffy-muted,GrayText)}
.badge.over{position:absolute;top:8px;left:8px;padding:2px 6px;border-radius:4px;background:rgba(0,0,0,.65);color:rgba(255,255,255,.9)}
.content{padding:12px}
.title{margin:0;font-size:14px;font-weight:600;line-height:1.3;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
a.strip .title{font-size:13px}
.body{margin:4px 0 0;font-size:12px;line-height:1.4;color:var(--taffy-muted,GrayText);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
`

function node<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag)
  if (className) element.className = className
  // Strings become text nodes, so creative copy is never parsed as HTML.
  element.append(...children)
  return element
}

function render(
  base: string,
  ad: ServePayload,
  variant: string,
  badge: string,
): HTMLAnchorElement {
  const { creative } = ad
  const anchor = node('a', `slot ${variant === 'strip' ? 'strip' : 'card'}`)
  anchor.href = adHref(base, ad)
  const internal = isInternalHref(creative.href)
  if (!internal) anchor.target = '_blank'
  anchor.rel = internal ? 'sponsored' : 'sponsored noopener noreferrer'
  const body = creative.body ? [node('p', 'body', creative.body)] : []

  if (variant === 'strip') {
    anchor.append(node('span', 'badge', badge), node('span', 'title', creative.title), ...body)
    return anchor
  }
  let media: Node = node('div', 'placeholder', creative.body || creative.title)
  if (creative.imageUrl) {
    const image = node('img', '')
    image.src = assetUrl(base, creative.imageUrl)
    image.alt = creative.title
    image.loading = 'lazy'
    media = image
  }
  anchor.append(
    node('div', 'media', media, node('span', 'badge over', badge)),
    node('div', 'content', node('p', 'title', creative.title), ...body),
  )
  return anchor
}

/**
 * Register the element. Safe to call twice and under a strict CSP.
 * Returns false outside a DOM.
 */
export function defineTaffyAdElement(opts: RegisterTaffyAdOptions = {}): boolean {
  if (typeof window === 'undefined' || !window.customElements) return false
  const tagName = opts.tagName ?? 'taffy-ad'
  if (window.customElements.get(tagName)) return true

  class TaffyAdElement extends HTMLElement {
    static observedAttributes = ['app-id', 'placement', 'base-url', 'variant', 'badge']
    private root = this.attachShadow({ mode: 'open' })
    private loadedKey = ''
    private stopTracking: () => void = () => undefined

    connectedCallback() {
      this.load()
    }
    disconnectedCallback() {
      this.stopTracking()
      this.loadedKey = ''
    }
    attributeChangedCallback() {
      if (this.isConnected) this.load()
    }
    reload() {
      this.loadedKey = ''
      this.load()
    }

    private emit(name: string, detail?: unknown) {
      this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }))
    }

    private show(...children: Node[]) {
      this.stopTracking()
      this.root.replaceChildren(...children)
    }

    private load() {
      const appId = (this.getAttribute('app-id') || opts.defaultAppId || '').trim()
      const placement = (this.getAttribute('placement') || 'native_feed').trim()
      const base = cleanBase(this.getAttribute('base-url') || opts.defaultBaseUrl || '/api/ads')
      const variant = (this.getAttribute('variant') || 'card').trim()
      const badge = this.getAttribute('badge') || 'Ad'
      if (!appId) return this.show()
      const key = [base, appId, placement, variant, badge].join('|')
      if (key === this.loadedKey) return
      this.loadedKey = key

      const query = new URLSearchParams({ appId, placement })
      fetch(`${base}/v1/serve?${query}`, {
        credentials: /^https?:\/\//i.test(base) ? 'omit' : 'include',
      })
        .then((r) => (r.ok ? (r.json() as Promise<ServeResponse>) : { creative: null }))
        .then((data) => {
          if (this.loadedKey !== key) return
          if (!data.creative) {
            this.show()
            this.emit('taffy:empty')
            return
          }
          const ad = data as ServePayload
          const anchor = render(base, ad, variant, badge)
          anchor.addEventListener('click', () => {
            // The redirect link records external clicks itself.
            if (isInternalHref(ad.creative.href)) {
              postEvent(`${base}/v1/click`, { impressionId: ad.impressionId })
            }
            this.emit('taffy:click', ad)
          })
          this.show(node('style', '', STYLES), anchor)
          this.stopTracking = trackView(anchor, base, ad.impressionId)
          this.emit('taffy:impression', ad)
        })
        .catch((error: unknown) => {
          if (this.loadedKey !== key) return
          this.show()
          this.emit('taffy:error', error)
        })
    }
  }

  window.customElements.define(tagName, TaffyAdElement)
  return true
}
