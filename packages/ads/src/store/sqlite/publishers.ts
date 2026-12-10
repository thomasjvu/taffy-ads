/** Third-party publishers, their earnings and payouts. */
import type { EarningsRow } from '../../core/types.js'
import { addMoney, assertPastDay, round6, subtractMoney } from '../sql-shared.js'
import type { SqliteContext } from './db.js'
import { toPublisher, type PublisherRow, type SqliteRecords } from './records.js'
import type { AdsStore } from '../types.js'

export function publisherMethods(
  { db, prep }: SqliteContext,
  { getAdv, getCamp, getPub }: SqliteRecords,
): Pick<
  AdsStore,
  'getPublisher' | 'listPublishers' | 'savePublisher' | 'listEarnings' | 'reverseEarnings' | 'recordPayout' | 'listPayouts'
> {
  return {
    async getPublisher(appId) {
      return getPub(appId)
    },

    async listPublishers() {
      return (prep('SELECT * FROM publishers ORDER BY created_at').all() as PublisherRow[]).map(
        toPublisher,
      )
    },

    async savePublisher(publisher) {
      const p = { ...publisher, appId: publisher.appId.toLowerCase(), wallet: publisher.wallet.toLowerCase() }
      prep(
        `INSERT INTO publishers (app_id, name, wallet, status, rev_share_bps, origins, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(app_id) DO UPDATE SET
           name=excluded.name, wallet=excluded.wallet, status=excluded.status,
           rev_share_bps=excluded.rev_share_bps, origins=excluded.origins`,
      ).run(p.appId, p.name, p.wallet, p.status, p.revShareBps, JSON.stringify(p.origins), p.createdAt)
      return p
    },

    async listEarnings(appId) {
      const rows = prep(
        'SELECT * FROM earnings WHERE app_id = ? ORDER BY day, campaign_id',
      ).all(appId.toLowerCase()) as {
        app_id: string
        campaign_id: string
        day: string
        gross_usdc: number
        share_usdc: number
        status: EarningsRow['status']
        payout_ref: string | null
      }[]
      return rows.map((r) => ({
        appId: r.app_id,
        campaignId: r.campaign_id,
        day: r.day,
        grossUsdc: round6(Number(r.gross_usdc)),
        shareUsdc: round6(Number(r.share_usdc)),
        status: r.status,
        ...(r.payout_ref ? { payoutRef: r.payout_ref } : {}),
      }))
    },

    async reverseEarnings({ appId, fromDay, throughDay }) {
      assertPastDay(throughDay)
      return db.transaction(() => {
        const rows = prep(
          `SELECT campaign_id, day, gross_usdc, share_usdc FROM earnings
           WHERE app_id = ? AND day >= ? AND day <= ? AND status = 'open'`,
        ).all(appId.toLowerCase(), fromDay, throughDay) as {
          campaign_id: string
          day: string
          gross_usdc: number
          share_usdc: number
        }[]
        let reversedShareUsdc = 0
        let refundedUsdc = 0
        for (const row of rows) {
          const gross = round6(Number(row.gross_usdc))
          const camp = getCamp(row.campaign_id)
          const adv = camp ? getAdv(camp.advertiserWallet) : null
          if (camp && adv) {
            prep('UPDATE advertisers SET balance_usdc = ? WHERE wallet = ?').run(
              addMoney(adv.balanceUsdc, gross),
              adv.wallet,
            )
            prep('UPDATE campaigns SET spent_usdc = ? WHERE id = ?').run(
              subtractMoney(camp.spentUsdc, Math.min(gross, camp.spentUsdc)),
              camp.id,
            )
            refundedUsdc = addMoney(refundedUsdc, gross)
          }
          prep(
            `UPDATE earnings SET status = 'reversed' WHERE app_id = ? AND campaign_id = ? AND day = ?`,
          ).run(appId.toLowerCase(), row.campaign_id, row.day)
          reversedShareUsdc = addMoney(reversedShareUsdc, round6(Number(row.share_usdc)))
        }
        return { reversedShareUsdc, refundedUsdc }
      })()
    },

    async recordPayout({ appId, throughDay, ref }) {
      assertPastDay(throughDay)
      return db.transaction(() => {
        const publisher = getPub(appId)
        if (!publisher) return { ok: false as const, reason: 'unknown_publisher' as const }
        const key = ref.toLowerCase()
        if (prep('SELECT 1 FROM payouts WHERE ref = ?').get(key)) {
          return { ok: false as const, reason: 'duplicate_ref' as const }
        }
        const rows = prep(
          `SELECT share_usdc FROM earnings WHERE app_id = ? AND day <= ? AND status = 'open'`,
        ).all(publisher.appId, throughDay) as { share_usdc: number }[]
        const amountUsdc = rows.reduce((sum, r) => addMoney(sum, round6(Number(r.share_usdc))), 0)
        if (amountUsdc <= 0) return { ok: false as const, reason: 'nothing_owed' as const }
        const payout = {
          ref: key,
          appId: publisher.appId,
          wallet: publisher.wallet,
          amountUsdc,
          throughDay,
          at: new Date().toISOString(),
        }
        prep(
          'INSERT INTO payouts (ref, app_id, wallet, amount_usdc, through_day, at) VALUES (?, ?, ?, ?, ?, ?)',
        ).run(key, payout.appId, payout.wallet, amountUsdc, throughDay, payout.at)
        prep(
          `UPDATE earnings SET status = 'paid', payout_ref = ? WHERE app_id = ? AND day <= ? AND status = 'open'`,
        ).run(key, publisher.appId, throughDay)
        return { ok: true as const, payout }
      })()
    },

    async listPayouts(appId) {
      const rows = prep('SELECT * FROM payouts WHERE app_id = ? ORDER BY at').all(
        appId.toLowerCase(),
      ) as {
        ref: string
        app_id: string
        wallet: string
        amount_usdc: number
        through_day: string
        at: string
      }[]
      return rows.map((r) => ({
        ref: r.ref,
        appId: r.app_id,
        wallet: r.wallet,
        amountUsdc: round6(Number(r.amount_usdc)),
        throughDay: r.through_day,
        at: r.at,
      }))
    },
  }
}
