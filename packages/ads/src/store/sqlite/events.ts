/** Impressions, views and clicks: each is billed at most once. */
import type { ImpressionEvent } from '../../core/types.js'
import { guardImpression, priceOf } from '../rules.js'
import { round6 } from '../sql-shared.js'
import type { SqliteBilling } from './billing.js'
import type { SqliteContext } from './db.js'
import type { SqliteRecords } from './records.js'
import type { AdsStore, EventResult } from '../types.js'

export function eventMethods(
  { db, prep }: SqliteContext,
  { getCamp, getImp }: SqliteRecords,
  { charge, paidEvents }: SqliteBilling,
): Pick<
  AdsStore,
  'recordImpression' | 'getImpression' | 'confirmView' | 'settleClick' | 'pruneEvents'
> {
  return {
    async recordImpression(ev: ImpressionEvent) {
      prep(
        `INSERT INTO impressions
           (id, app_id, placement, campaign_id, creative_id, at, billed_usdc, clicked_at, viewed_at, visitor_key)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        ev.id,
        ev.appId,
        ev.placement,
        ev.campaignId,
        ev.creativeId,
        ev.at,
        round6(ev.billedUsdc),
        ev.clickedAt ?? null,
        ev.viewedAt ?? null,
        ev.visitorKey ?? null,
      )
    },

    async getImpression(id) {
      return getImp(id)
    },

    async confirmView({ impressionId, ...guard }) {
      return db.transaction((): EventResult => {
        const imp = getImp(impressionId)
        const failure = guardImpression(imp, guard)
        if (failure || !imp) return { ok: false, reason: failure ?? 'invalid_impression' }
        if (imp.viewedAt) return { ok: false, reason: 'duplicate' }
        const camp = getCamp(imp.campaignId)
        if (!camp) return { ok: false, reason: 'campaign' }
        prep('UPDATE impressions SET viewed_at = ? WHERE id = ?').run(
          new Date().toISOString(),
          imp.id,
        )
        const amount = camp.status === 'active' ? priceOf(camp, 'view') : 0
        if (amount <= 0) return { ok: true, billedUsdc: 0 }
        if (paidEvents('impressions', guard.visitorKey, camp.id) >= guard.dailyCap) {
          return { ok: true, billedUsdc: 0, capped: true }
        }
        const unpaid = charge(camp, imp.appId, amount)
        if (unpaid) return { ok: false, reason: unpaid }
        prep('UPDATE impressions SET billed_usdc = ? WHERE id = ?').run(amount, imp.id)
        return { ok: true, billedUsdc: amount }
      })()
    },

    async settleClick({ impressionId, click, ...guard }) {
      return db.transaction((): EventResult => {
        const imp = getImp(impressionId)
        const failure = guardImpression(imp, guard)
        if (failure || !imp) return { ok: false, reason: failure ?? 'invalid_impression' }
        if (imp.clickedAt) return { ok: false, reason: 'duplicate' }
        const camp = getCamp(imp.campaignId)
        if (!camp) return { ok: false, reason: 'campaign' }
        const price = camp.status === 'active' ? priceOf(camp, 'click') : 0
        const capped =
          price > 0 && paidEvents('clicks', guard.visitorKey, camp.id) >= guard.dailyCap
        const amount = capped ? 0 : price
        if (amount > 0) {
          const unpaid = charge(camp, imp.appId, amount)
          // Leave the impression unclicked so a funded retry can still bill.
          if (unpaid) return { ok: false, reason: unpaid }
        }
        const now = new Date().toISOString()
        prep('UPDATE impressions SET clicked_at = ? WHERE id = ?').run(now, imp.id)
        prep(
          `INSERT INTO clicks (id, app_id, placement, campaign_id, creative_id, at, billed_usdc, visitor_key)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(click.id, imp.appId, imp.placement, imp.campaignId, imp.creativeId, now, amount, guard.visitorKey)
        return { ok: true, billedUsdc: amount, ...(capped ? { capped } : {}) }
      })()
    },
    async pruneEvents(beforeIso) {
      const clicks = db.prepare('DELETE FROM clicks WHERE at < ?').run(beforeIso).changes
      const impressions = db
        .prepare('DELETE FROM impressions WHERE at < ?')
        .run(beforeIso).changes
      return { impressions, clicks }
    },
  }
}
