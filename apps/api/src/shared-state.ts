/**
 * Shared operational state for auth, API keys, and rate limits, kept in the
 * same SQLite database as the ledger so it survives restarts.
 */
import { createRequire } from 'node:module'
import fs from 'node:fs'
import path from 'node:path'
import type { ApiKeyScope } from './api-keys.js'

const require = createRequire(import.meta.url)
type SqliteDatabase = import('better-sqlite3').Database

export type SharedSession = {
  address: string
  chainId: number
  expiresAt: number
}

export type SharedChallenge = {
  address: string
  nonce: string
  message: string
  issuedAt: string
  expiresAt: number
}

export type SharedApiKey = {
  id: string
  hash: string
  prefix: string
  wallet: string
  scope: ApiKeyScope
  createdAt: string
  revokedAt?: string
}

export type SharedStateStore = {
  adapter: 'sqlite'
  getSession(hash: string): Promise<SharedSession | null>
  putSession(hash: string, session: SharedSession): Promise<void>
  deleteSession(hash: string): Promise<void>
  getChallenge(nonce: string): Promise<SharedChallenge | null>
  putChallenge(challenge: SharedChallenge): Promise<void>
  consumeChallenge(nonce: string, now: number): Promise<boolean>
  putApiKey(record: SharedApiKey): Promise<void>
  revokeApiKey(id: string, wallet: string, revokedAt: string): Promise<boolean>
  listApiKeys(wallet: string): Promise<SharedApiKey[]>
  resolveApiKey(hash: string): Promise<SharedApiKey | null>
  allowRateLimit(key: string, limit: number, windowMs: number): Promise<boolean>
  ping(): Promise<void>
  close(): Promise<void>
}

const SQLITE_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS auth_sessions (
    token_hash TEXT PRIMARY KEY,
    address TEXT NOT NULL,
    chain_id INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_auth_sessions_expiry
    ON auth_sessions(expires_at)`,
  `CREATE TABLE IF NOT EXISTS auth_challenges (
    nonce TEXT PRIMARY KEY,
    address TEXT NOT NULL,
    message TEXT NOT NULL,
    issued_at TEXT NOT NULL,
    expires_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_auth_challenges_expiry
    ON auth_challenges(expires_at)`,
  `CREATE TABLE IF NOT EXISTS auth_api_keys (
    id TEXT PRIMARY KEY,
    hash TEXT NOT NULL UNIQUE,
    prefix TEXT NOT NULL,
    wallet TEXT NOT NULL,
    scope TEXT NOT NULL,
    created_at TEXT NOT NULL,
    revoked_at TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS idx_auth_api_keys_wallet
    ON auth_api_keys(wallet)`,
  `CREATE TABLE IF NOT EXISTS rate_limit_buckets (
    bucket_key TEXT PRIMARY KEY,
    window_started_at INTEGER NOT NULL,
    count INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_rate_limit_buckets_updated
    ON rate_limit_buckets(updated_at)`,
]

function storedText(value: unknown): string {
  return value instanceof Date ? value.toISOString() : String(value)
}

function createSqliteState(dbPath: string): SharedStateStore {
  const Database = require('better-sqlite3') as typeof import('better-sqlite3')
  const dir = path.dirname(dbPath)
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
  const db = new Database(dbPath)
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
  db.pragma('busy_timeout = 5000')
  for (const statement of SQLITE_SCHEMA) db.exec(statement)
  let rateLimitCalls = 0

  const store: SharedStateStore = {
    adapter: 'sqlite',
    async getSession(hash) {
      const row = db
        .prepare(
          'SELECT address, chain_id, expires_at FROM auth_sessions WHERE token_hash = ?',
        )
        .get(hash) as
        | { address: string; chain_id: number; expires_at: number }
        | undefined
      if (!row) return null
      if (row.expires_at <= Date.now()) {
        db.prepare('DELETE FROM auth_sessions WHERE token_hash = ?').run(hash)
        return null
      }
      return {
        address: row.address,
        chainId: Number(row.chain_id),
        expiresAt: Number(row.expires_at),
      }
    },
    async putSession(hash, session) {
      db.prepare(
        `INSERT INTO auth_sessions (token_hash, address, chain_id, expires_at, created_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT DO NOTHING`,
      ).run(
        hash,
        session.address,
        session.chainId,
        session.expiresAt,
        new Date().toISOString(),
      )
    },
    async deleteSession(hash) {
      db.prepare('DELETE FROM auth_sessions WHERE token_hash = ?').run(hash)
    },
    async getChallenge(nonce) {
      const row = db
        .prepare(
          'SELECT address, nonce, message, issued_at, expires_at FROM auth_challenges WHERE nonce = ?',
        )
        .get(nonce) as
        | {
            address: string
            nonce: string
            message: string
            issued_at: string
            expires_at: number
          }
        | undefined
      if (!row) return null
      if (row.expires_at <= Date.now()) {
        db.prepare('DELETE FROM auth_challenges WHERE nonce = ?').run(nonce)
        return null
      }
      return {
        address: row.address,
        nonce: row.nonce,
        message: row.message,
        issuedAt: storedText(row.issued_at),
        expiresAt: Number(row.expires_at),
      }
    },
    async putChallenge(challenge) {
      db.prepare(
        `INSERT INTO auth_challenges (nonce, address, message, issued_at, expires_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT DO NOTHING`,
      ).run(
        challenge.nonce,
        challenge.address,
        challenge.message,
        challenge.issuedAt,
        challenge.expiresAt,
      )
    },
    async consumeChallenge(nonce, now) {
      const result = db
        .prepare(
          'DELETE FROM auth_challenges WHERE nonce = ? AND expires_at > ?',
        )
        .run(nonce, now)
      return result.changes > 0
    },
    async putApiKey(record) {
      db.prepare(
        `INSERT INTO auth_api_keys (id, hash, prefix, wallet, scope, created_at, revoked_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT DO NOTHING`,
      ).run(
        record.id,
        record.hash,
        record.prefix,
        record.wallet.toLowerCase(),
        record.scope,
        record.createdAt,
        record.revokedAt ?? null,
      )
    },
    async revokeApiKey(id, wallet, revokedAt) {
      const result = db
        .prepare(
          `UPDATE auth_api_keys SET revoked_at = ?
           WHERE id = ? AND wallet = ? AND revoked_at IS NULL`,
        )
        .run(revokedAt, id, wallet.toLowerCase())
      return result.changes > 0
    },
    async listApiKeys(wallet) {
      const rows = db
        .prepare(
          `SELECT id, hash, prefix, wallet, scope, created_at, revoked_at
           FROM auth_api_keys WHERE wallet = ? ORDER BY created_at DESC`,
        )
        .all(wallet.toLowerCase()) as Array<{
        id: string
        hash: string
        prefix: string
        wallet: string
        scope: ApiKeyScope
        created_at: string
        revoked_at: string | null
      }>
      return rows.map((row) => ({
        id: row.id,
        hash: row.hash,
        prefix: row.prefix,
        wallet: row.wallet,
        scope: row.scope,
        createdAt: storedText(row.created_at),
        ...(row.revoked_at ? { revokedAt: storedText(row.revoked_at) } : {}),
      }))
    },
    async resolveApiKey(hash) {
      const row = db
        .prepare(
          `SELECT id, hash, prefix, wallet, scope, created_at, revoked_at
           FROM auth_api_keys WHERE hash = ? AND revoked_at IS NULL`,
        )
        .get(hash) as
        | {
            id: string
            hash: string
            prefix: string
            wallet: string
            scope: ApiKeyScope
            created_at: string
            revoked_at: string | null
          }
        | undefined
      if (!row) return null
      return {
        id: row.id,
        hash: row.hash,
        prefix: row.prefix,
        wallet: row.wallet,
        scope: row.scope,
        createdAt: storedText(row.created_at),
        ...(row.revoked_at ? { revokedAt: storedText(row.revoked_at) } : {}),
      }
    },
    async allowRateLimit(key, limit, windowMs) {
      const now = Date.now()
      rateLimitCalls += 1
      const run = db.transaction(() => {
        const row = db
          .prepare(
            'SELECT window_started_at, count FROM rate_limit_buckets WHERE bucket_key = ?',
          )
          .get(key) as { window_started_at: number; count: number } | undefined
        if (!row || row.window_started_at + windowMs <= now) {
          db.prepare(
            `INSERT INTO rate_limit_buckets (bucket_key, window_started_at, count, updated_at)
             VALUES (?, ?, 1, ?)
             ON CONFLICT(bucket_key) DO UPDATE SET
               window_started_at=excluded.window_started_at,
               count=1, updated_at=excluded.updated_at`,
          ).run(key, now, now)
          return true
        }
        if (row.count >= limit) {
          db.prepare(
            'UPDATE rate_limit_buckets SET updated_at = ? WHERE bucket_key = ?',
          ).run(now, key)
          return false
        }
        db.prepare(
          'UPDATE rate_limit_buckets SET count = count + 1, updated_at = ? WHERE bucket_key = ?',
        ).run(now, key)
        return true
      })
      const allowed = run()
      if (rateLimitCalls % 100 === 0) {
        db.prepare('DELETE FROM rate_limit_buckets WHERE updated_at < ?').run(
          now - 3_600_000,
        )
      }
      return allowed
    },
    async ping() {
      db.prepare('SELECT 1').get()
    },
    async close() {
      db.close()
    },
  }
  return store
}

export async function createSharedStateStore(args: {
  adapter: 'sqlite'
  sqlitePath?: string
  dataDir: string
}): Promise<SharedStateStore> {
  return createSqliteState(args.sqlitePath ?? path.join(args.dataDir, 'ads.sqlite'))
}

let activeSharedState: SharedStateStore | null = null
let inMemory: SharedStateStore | null = null

export function setSharedStateStore(store: SharedStateStore | null) {
  activeSharedState = store
}

/** The store set at boot, or a private in-memory database for tests and embeds. */
export function getSharedStateStore(): SharedStateStore {
  return activeSharedState ?? (inMemory ??= createSqliteState(':memory:'))
}
