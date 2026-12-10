import { embedBundle } from './script.generated.js'

/**
 * The self-contained browser script served at `GET /v1/embed.js`.
 *
 * ```html
 * <script async src="https://ads.example.com/api/ads/v1/embed.js" data-app="my-app"></script>
 * <taffy-ad placement="sidebar" variant="strip"></taffy-ad>
 * ```
 */
export function adEmbedScript(defaults?: {
  defaultAppId?: string
  defaultBaseUrl?: string
}): string {
  const values = JSON.stringify({
    appId: defaults?.defaultAppId,
    baseUrl: defaults?.defaultBaseUrl,
  })
  return `globalThis.__taffyDefaults=${values};\n${embedBundle}`
}
