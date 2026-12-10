import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = await import('taffy-ads')
const core = await import('taffy-ads/core')
const client = await import('taffy-ads/client')
const clientAdmin = await import('taffy-ads/client/admin')
const cryptoMod = await import('taffy-ads/crypto')
const embed = await import('taffy-ads/embed')
const server = await import('taffy-ads/server')
const store = await import('taffy-ads/store')
const storeMem = await import('taffy-ads/store/memory')
const storeSqlite = await import('taffy-ads/store/sqlite')
const hono = await import('taffy-ads/hono')
const react = await import('taffy-ads/react')
const agent = await import('taffy-ads/agent')

assert.equal(typeof root.createTaffyClient, 'function')
assert.equal(typeof root.signPublisherRequest, 'function')
assert.equal(core.normalizePlacement('sidebar'), 'sidebar')
assert.equal(core.normalizePlacement('hero_banner'), 'hero_banner')
assert.equal(typeof client.createTaffyClient, 'function')
assert.equal(typeof client.TaffyApiError, 'function')
assert.equal(typeof clientAdmin.createAdminClient, 'function')
assert.equal(typeof cryptoMod.signPublisherRequest, 'function')
assert.equal(typeof embed.adEmbedScript, 'function')
assert.equal(typeof embed.registerTaffyAdElement, 'function')
assert.equal(typeof server.createTaffyHandler, 'function')
assert.equal(typeof server.createTaffyProxyHandler, 'function')
assert.equal(typeof store.createAdsStore, 'function')
assert.equal(typeof store.createMemoryAdsStore, 'function')
assert.equal(typeof storeMem.createMemoryAdsStore, 'function')
assert.equal(typeof storeSqlite.createSqliteAdsStore, 'function')
assert.equal(typeof hono.createAdsService, 'function')
assert.equal(typeof react.TaffyProvider, 'function')
assert.equal(typeof react.useAd, 'function')
assert.equal(typeof react.AdSlot, 'function')
assert.equal(typeof react.ThinkingAd, 'function')
assert.equal(typeof agent.createAdsAgentClient, 'function')

const pkgDir = path.dirname(fileURLToPath(import.meta.url))
assert.equal(
  fs.existsSync(path.join(pkgDir, 'dist/react/styles.css')),
  true,
  'dist/react/styles.css must be shipped in build output',
)
assert.equal(
  fs.existsSync(path.join(pkgDir, 'dist/store/postgres.js')),
  false,
  'stale dist/store/postgres.js must not linger after clean build',
)

console.log('package smoke test passed (all 15 subpaths + CSS)')
