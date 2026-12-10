/**
 * `taffy-ads` — root entrypoint.
 *
 * Exports the unified runtime-agnostic client (`createTaffyClient`),
 * Web Crypto signing/verification helpers (`signPublisherRequest`,
 * `verifyPublisherSignature`), and core types.
 *
 * Subpath exports for targeted bundles:
 * - `taffy-ads/react`  — React provider, headless hooks, and UI slots
 * - `taffy-ads/embed`  — Zero-build `<taffy-ad>` Web Component
 * - `taffy-ads/server` — Web-Standard Fetch handler, proxy, and server helpers
 * - `taffy-ads/hono`   — Hono router (`createAdsService`)
 * - `taffy-ads/store`  — `AdsStore` adapters (SQLite + in-memory)
 * - `taffy-ads/agent`  — Agent client convenience wrapper
 */
export * from './core/index.js'
export * from './crypto/index.js'
export * from './client/index.js'
