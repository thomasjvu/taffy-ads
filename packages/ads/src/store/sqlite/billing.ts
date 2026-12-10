/** Money movement for a billed event. Call inside a transaction. */
import type { Campaign } from '../../core/types.js'
import { chargeFailure, publisherShare, type ChargeFailure } from '../rules.js'
import { addMoney, subtractMoney, today } from '../sql-shared.js'
import type { SqliteContext } from './db.js'
import type { SqliteRecords } from './records.js'

export type SqliteBilling = ReturnType<typeof createBilling>

export function createBilling({ prep }: SqliteContext, { getAdv, getPub }: SqliteRecords) {
  /** Debit the advertiser and accrue the publisher share. Call in a transaction. */
  function charge(camp: Campaign, appId: string, amount: number): ChargeFailure | null {
    const adv = getAdv(camp.advertiserWallet)
    const failure = chargeFailure(camp, adv?.balanceUsdc, amount)
    if (failure || !adv) return failure ?? 'insufficient'
    prep('UPDATE advertisers SET balance_usdc = ? WHERE wallet = ?').run(
      subtractMoney(adv.balanceUsdc, amount),
      adv.wallet,
    )
    prep(
      `UPDATE campaigns SET spent_usdc = ?, spent_today_usdc = ?, spent_day = ? WHERE id = ?`,
    ).run(
      addMoney(camp.spentUsdc, amount),
      addMoney(camp.spentTodayUsdc, amount),
      today(),
      camp.id,
    )
    const publisher = getPub(appId)
    if (publisher?.status === 'approved') {
      const day = today()
      const row = prep(
        'SELECT gross_usdc, share_usdc FROM earnings WHERE app_id = ? AND campaign_id = ? AND day = ?',
      ).get(publisher.appId, camp.id, day) as
        | { gross_usdc: number; share_usdc: number }
        | undefined
      prep(
        `INSERT INTO earnings (app_id, campaign_id, day, gross_usdc, share_usdc)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(app_id, campaign_id, day) DO UPDATE SET
           gross_usdc=excluded.gross_usdc, share_usdc=excluded.share_usdc`,
      ).run(
        publisher.appId,
        camp.id,
        day,
        addMoney(Number(row?.gross_usdc ?? 0), amount),
        addMoney(Number(row?.share_usdc ?? 0), publisherShare(amount, publisher)),
      )
    }
    return null
  }

  function paidEvents(table: 'impressions' | 'clicks', visitorKey: string, campaignId: string): number {
    const r = prep(
      `SELECT COUNT(*) AS n FROM ${table} WHERE visitor_key = ? AND campaign_id = ? AND billed_usdc > 0`,
    ).get(visitorKey, campaignId) as { n: number }
    return Number(r.n)
  }

  return { charge, paidEvents }
}
