import { createRequire } from 'node:module'
import fs from 'node:fs'
import path from 'node:path'
import { SCHEMA_INDEXES, SCHEMA_MIGRATIONS, SCHEMA_STATEMENTS } from '../sql-shared.js'

const require = createRequire(import.meta.url)
export type Database = import('better-sqlite3').Database
export type Statement = import('better-sqlite3').Statement

export interface SqliteContext {
  db: Database
  /** Prepared statements, cached by SQL text. */
  prep(sql: string): Statement
}

function openDb(dbPath: string): Database {
  const Database = require('better-sqlite3') as typeof import('better-sqlite3')
  const dir = path.dirname(dbPath)
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
  const db = new Database(dbPath)
  db.pragma('journal_mode = WAL')
  db.pragma('synchronous = NORMAL')
  db.pragma('temp_store = MEMORY')
  db.pragma('cache_size = -64000')
  db.pragma('mmap_size = 268435456')
  db.pragma('foreign_keys = ON')
  db.pragma('busy_timeout = 5000')
  for (const stmt of SCHEMA_STATEMENTS) db.exec(stmt)
  for (const { alter, backfill } of SCHEMA_MIGRATIONS) {
    try {
      db.transaction(() => {
        db.exec(alter)
        if (backfill) db.exec(backfill)
      })()
    } catch (error) {
      if (!/duplicate column/i.test(String(error))) throw error
    }
  }
  for (const stmt of SCHEMA_INDEXES) db.exec(stmt)
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_creatives_placement_active ON creatives(placement, active);
    CREATE INDEX IF NOT EXISTS idx_campaigns_status_house ON campaigns(status, house);
    CREATE INDEX IF NOT EXISTS idx_impressions_campaign_id ON impressions(campaign_id);
    CREATE INDEX IF NOT EXISTS idx_clicks_campaign_id ON clicks(campaign_id);
  `)
  return db
}

export function openContext(dbPath: string): SqliteContext {
  const db = openDb(dbPath)
  const cache = new Map<string, Statement>()
  return {
    db,
    prep(sql) {
      let statement = cache.get(sql)
      if (!statement) {
        statement = db.prepare(sql)
        cache.set(sql, statement)
      }
      return statement
    },
  }
}
