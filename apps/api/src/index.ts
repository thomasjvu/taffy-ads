/** Boot the server: settings, stores, background sweep, graceful shutdown. */
import './env.js'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { serve } from '@hono/node-server'
import { createAdsStore } from 'taffy-ads/store'
import { createApp } from './app.js'
import { loadConfig } from './config.js'
import { createSqliteOrderBook } from './orders.js'
import { payoutHoldDays } from './routes/publishers.js'
import { seedHouseForPublishers } from './seed-house.js'
import { getSettlementAdapter, settlementAdapterId } from './settlement.js'
import { createSharedStateStore, setSharedStateStore } from './shared-state.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const config = loadConfig(root)
payoutHoldDays() // fail at boot on a bad value

// Resolve the adapter during boot so unsafe payment settings cannot leave a
// process looking healthy until its first claim.
const settlement = getSettlementAdapter()
if (config.isProd && !settlement.treasury) {
  throw new Error('ADS_TREASURY_ADDRESS is required in production')
}

const storeOptions = {
  adapter: config.storeAdapter,
  dataDir: config.dataDir,
  sqlitePath: config.sqlitePath,
}
const store = createAdsStore(storeOptions)
const sharedState = await createSharedStateStore(storeOptions)
setSharedStateStore(sharedState)
console.log(`[ads] store: ${config.storeAdapter}, shared state: ${sharedState.adapter}`)

const app = createApp({
  root,
  config,
  store,
  sharedState,
  orders: createSqliteOrderBook(config.sqlitePath),
})

function sweepOldEvents() {
  const cutoff = new Date(Date.now() - config.eventRetentionDays * 864e5).toISOString()
  store
    .pruneEvents(cutoff)
    .then((removed) => {
      if (removed.impressions || removed.clicks) {
        console.log(
          `[ads] retention sweep: ${removed.impressions} impressions, ${removed.clicks} clicks removed`,
        )
      }
    })
    .catch((error) => console.warn('[ads] retention sweep failed:', error))
}
sweepOldEvents()
const retentionTimer = setInterval(sweepOldEvents, 864e5)
retentionTimer.unref?.()

void seedHouseForPublishers(store, config.ads.publisherAppIds)
  .then(() => console.log('[ads] house seed ok for', config.ads.publisherAppIds.join(',')))
  .catch((error) => console.error('[ads] house seed failed', error))

if (settlementAdapterId() === 'mock') {
  console.warn('[ads] SETTLEMENT_ADAPTER=mock — free ledger credits; never use on public deploys')
}

const server = serve({ fetch: app.fetch, port: config.port, hostname: config.host })
console.log(`[ads] listening on http://${config.host}:${config.port}`)

async function shutdown(signal: string): Promise<void> {
  console.log(`[ads] ${signal} received; draining HTTP and database resources`)
  clearInterval(retentionTimer)
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()))
  })
  const results = await Promise.allSettled([store.close?.(), sharedState.close()])
  const failure = results.find((r): r is PromiseRejectedResult => r.status === 'rejected')
  if (failure) throw failure.reason
  setSharedStateStore(null)
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    shutdown(signal)
      .then(() => process.exit(0))
      .catch((error) => {
        console.error('[ads] graceful shutdown failed', error)
        process.exit(1)
      })
  })
}
