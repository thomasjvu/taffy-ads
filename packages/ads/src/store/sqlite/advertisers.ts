/** Advertiser balances and one-time top-up claims. */
import type { Advertiser } from '../../core/types.js'
import {
  addMoney,
  moneyAtLeast,
  normalizeLimit,
  round6,
  rowToAdvertiser,
  subtractMoney,
} from '../sql-shared.js'
import type { SqliteContext } from './db.js'
import type { SqliteRecords } from './records.js'
import type { AdsStore } from '../types.js'

export function advertiserMethods({ db, prep }: SqliteContext, { getAdv }: SqliteRecords): Pick<
  AdsStore,
  'getAdvertiser' | 'listAdvertisers' | 'upsertAdvertiser' | 'creditAdvertiser' | 'claimAndCredit' | 'isTxClaimed' | 'importClaimedTopup' | 'debitAdvertiser'
> {
  return {
    async getAdvertiser(wallet) {
      return getAdv(wallet)
    },

    async listAdvertisers(limit) {
      const bounded = normalizeLimit(limit)
      const query = `SELECT wallet, balance_usdc, created_at FROM advertisers ORDER BY created_at${bounded == null ? '' : ' LIMIT ?'}`
      const rows = db
        .prepare(query)
        .all(...(bounded == null ? [] : [bounded])) as {
        wallet: string
        balance_usdc: number
        created_at: string
      }[]
      return rows.map(rowToAdvertiser)
    },

    async upsertAdvertiser(wallet) {
      const w = wallet.toLowerCase()
      const existing = getAdv(w)
      if (existing) return existing
      const created: Advertiser = {
        wallet: w,
        balanceUsdc: 0,
        createdAt: new Date().toISOString(),
      }
      prep(
        'INSERT INTO advertisers (wallet, balance_usdc, created_at) VALUES (?, 0, ?)',
      ).run(w, created.createdAt)
      return created
    },

    async creditAdvertiser(wallet, usdc) {
      let amount: number
      try {
        amount = round6(usdc)
      } catch {
        amount = 0
      }
      if (amount <= 0) {
        throw new Error('credit amount must be positive')
      }
      const w = wallet.toLowerCase()
      const run = db.transaction(() => {
        let a = getAdv(w)
        if (!a) {
          a = { wallet: w, balanceUsdc: 0, createdAt: new Date().toISOString() }
          prep(
            'INSERT INTO advertisers (wallet, balance_usdc, created_at) VALUES (?, 0, ?)',
          ).run(w, a.createdAt)
        }
        const next = addMoney(a.balanceUsdc, amount)
        prep('UPDATE advertisers SET balance_usdc = ? WHERE wallet = ?').run(
          next,
          w,
        )
        return { ...a, balanceUsdc: next }
      })
      return run()
    },

    async claimAndCredit(args) {
      let amountUsd: number
      try {
        amountUsd = round6(args.amountUsd)
      } catch {
        amountUsd = 0
      }
      if (amountUsd <= 0) {
        return { ok: false as const, reason: 'invalid_amount' as const }
      }
      const w = args.wallet.toLowerCase()
      const txHash = args.txHash.toLowerCase()
      const run = db.transaction(() => {
        // INSERT OR IGNORE + changes: unique PK enforces one claim without throwing
        const info = db
          .prepare(
            `INSERT OR IGNORE INTO claimed_topups (tx_hash, wallet, amount_usd, at)
             VALUES (?, ?, ?, ?)`,
          )
          .run(txHash, w, amountUsd, new Date().toISOString())
        if (info.changes === 0) {
          return { ok: false as const, reason: 'already_claimed' as const }
        }
        let a = getAdv(w)
        if (!a) {
          a = { wallet: w, balanceUsdc: 0, createdAt: new Date().toISOString() }
          prep(
            'INSERT INTO advertisers (wallet, balance_usdc, created_at) VALUES (?, 0, ?)',
          ).run(w, a.createdAt)
        }
        const next = addMoney(a.balanceUsdc, amountUsd)
        prep('UPDATE advertisers SET balance_usdc = ? WHERE wallet = ?').run(
          next,
          w,
        )
        return { ok: true as const, advertiser: { ...a, balanceUsdc: next } }
      })
      return run()
    },

    async isTxClaimed(txHash) {
      const r = db
        .prepare('SELECT 1 AS ok FROM claimed_topups WHERE tx_hash = ?')
        .get(txHash.toLowerCase()) as { ok: number } | undefined
      return Boolean(r)
    },

    async importClaimedTopup(args) {
      const amountUsd = round6(args.amountUsd)
      if (amountUsd <= 0) throw new Error('top-up amount must be positive')
      const txHash = args.txHash.toLowerCase()
      const w = args.wallet.toLowerCase()
      const info = db
        .prepare(
          `INSERT OR IGNORE INTO claimed_topups (tx_hash, wallet, amount_usd, at)
           VALUES (?, ?, ?, ?)`,
        )
        .run(
          txHash,
          w,
          amountUsd,
          args.at ?? new Date().toISOString(),
        )
      return info.changes > 0
    },

    async debitAdvertiser(wallet, usdc) {
      let amount: number
      try {
        amount = round6(usdc)
      } catch {
        throw new Error('invalid amount')
      }
      const w = wallet.toLowerCase()
      const run = db.transaction(() => {
        const a = getAdv(w)
        if (!a) throw new Error('advertiser not found')
        if (!moneyAtLeast(a.balanceUsdc, amount)) throw new Error('insufficient balance')
        const next = subtractMoney(a.balanceUsdc, amount)
        prep('UPDATE advertisers SET balance_usdc = ? WHERE wallet = ?').run(
          next,
          w,
        )
        return { ...a, balanceUsdc: next }
      })
      return run()
    },
  }
}
