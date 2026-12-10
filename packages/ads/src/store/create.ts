/**
 * Factory: create AdsStore from env / explicit options.
 * Durable adapters: sqlite (default).
 * For local demos/tests without native SQLite, pass `{ adapter: 'memory' }`
 * or call `createMemoryAdsStore()` directly.
 */
import { createRequire } from 'node:module'
import path from 'node:path'
import { createMemoryAdsStore } from './memory.js'
import type { AdsStore } from './types.js'

const require = createRequire(import.meta.url)

export type StoreAdapterId = 'sqlite'

export type CreateStoreOptions = {
  adapter?: StoreAdapterId | 'memory' | string
  dataDir?: string
  sqlitePath?: string
  databaseUrl?: string
}

export function resolveStoreAdapter(raw?: string | null): StoreAdapterId {
  const id = (raw ?? process.env.STORE_ADAPTER ?? 'sqlite').trim().toLowerCase()
  if (id === 'sqlite') return id
  throw new Error(
    `Unknown STORE_ADAPTER="${id}". Only sqlite is supported.`,
  )
}

export function createAdsStore(opts: CreateStoreOptions = {}): AdsStore {
  if (opts.adapter?.trim().toLowerCase() === 'memory') {
    return createMemoryAdsStore()
  }
  resolveStoreAdapter(opts.adapter)
  const dataDir =
    opts.dataDir ?? process.env.DATA_DIR ?? path.join(process.cwd(), 'data')
  const dbPath =
    opts.sqlitePath ||
    process.env.SQLITE_PATH ||
    path.join(dataDir, 'ads.sqlite')
  const { createSqliteAdsStore } =
    require('./sqlite.js') as typeof import('./sqlite.js')
  return createSqliteAdsStore(dbPath)
}
