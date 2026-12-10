/** Entry point bundled into `GET /v1/embed.js`. */
import { defineTaffyAdElement } from './element.js'

const defaults = (globalThis as { __taffyDefaults?: { appId?: string; baseUrl?: string } })
  .__taffyDefaults
const script = document.currentScript as HTMLScriptElement | null
let baseUrl = script?.dataset.baseUrl || script?.dataset.api || defaults?.baseUrl
if (!baseUrl && script?.src) {
  const src = new URL(script.src)
  baseUrl = src.origin + src.pathname.replace(/\/v1\/embed\.js$/, '')
}
defineTaffyAdElement({
  defaultAppId: script?.dataset.app || defaults?.appId,
  defaultBaseUrl: baseUrl,
})
