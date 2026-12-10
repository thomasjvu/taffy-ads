/** Delivery and spend totals. */
import type { AdPlacement } from '../../core/types.js'
import { addMoney } from '../sql-shared.js'
import type { SqliteContext } from './db.js'
import type { AdsStore } from '../types.js'

export function statsMethods({ db, prep }: SqliteContext): Pick<
  AdsStore,
  'stats'
> {
  return {
    async stats(args) {
      type Bucket = { impressions: number; clicks: number; spendUsdc: number }
      const byAppMap = new Map<string, Bucket>()
      const byPlMap = new Map<AdPlacement, Bucket>()
      const byCampMap = new Map<
        string,
        { name: string; impressions: number; clicks: number; spendUsdc: number }
      >()

      const empty = () => ({
        byApp: [] as { appId: string; impressions: number; clicks: number; spendUsdc: number }[],
        byPlacement: [] as {
          placement: AdPlacement
          impressions: number
          clicks: number
          spendUsdc: number
        }[],
        byCampaign: [] as {
          campaignId: string
          name: string
          impressions: number
          clicks: number
          spendUsdc: number
        }[],
      })

      let campIds: string[] | null = null
      if (args.wallet) {
        const w = args.wallet.toLowerCase()
        const rows = db
          .prepare('SELECT id FROM campaigns WHERE advertiser_wallet = ?')
          .all(w) as { id: string }[]
        campIds = rows.map((r) => r.id)
        if (campIds.length === 0) return empty()
      }

      const campNames = new Map<string, string>()
      for (const r of prep('SELECT id, name FROM campaigns').all() as {
        id: string
        name: string
      }[]) {
        campNames.set(r.id, r.name)
      }

      let viewedOnly = false
      const buildWhere = (params: unknown[]): string => {
        let where = 'WHERE 1=1'
        if (viewedOnly) where += ' AND viewed_at IS NOT NULL'
        if (args.fromIso) {
          where += ' AND at >= ?'
          params.push(args.fromIso)
        }
        if (args.toIso) {
          where += ' AND at <= ?'
          params.push(args.toIso)
        }
        if (campIds) {
          where += ` AND campaign_id IN (${campIds.map(() => '?').join(',')})`
          params.push(...campIds)
        }
        return where
      }

      const bump = (
        map: Map<string, Bucket>,
        key: string,
        kind: 'impressions' | 'clicks',
        n: number,
        spend: number,
      ) => {
        const b = map.get(key) ?? { impressions: 0, clicks: 0, spendUsdc: 0 }
        b[kind] += n
        b.spendUsdc = addMoney(b.spendUsdc, spend)
        map.set(key, b)
      }

      const bumpCamp = (
        id: string,
        kind: 'impressions' | 'clicks',
        n: number,
        spend: number,
      ) => {
        const b = byCampMap.get(id) ?? {
          name: campNames.get(id) ?? id,
          impressions: 0,
          clicks: 0,
          spendUsdc: 0,
        }
        b[kind] += n
        b.spendUsdc = addMoney(b.spendUsdc, spend)
        byCampMap.set(id, b)
      }

      for (const table of ['impressions', 'clicks'] as const) {
        const kind = table === 'impressions' ? 'impressions' : 'clicks'
        viewedOnly = table === 'impressions'
        const paramsApp: unknown[] = []
        const where = buildWhere(paramsApp)
        const appRows = db
          .prepare(
            `SELECT app_id AS k, COUNT(*) AS n, COALESCE(SUM(billed_usdc), 0) AS spend
             FROM ${table} ${where} GROUP BY app_id`,
          )
          .all(...paramsApp) as { k: string; n: number; spend: number }[]
        for (const r of appRows) {
          bump(byAppMap, r.k, kind, Number(r.n), Number(r.spend))
        }

        const paramsPl: unknown[] = []
        const wherePl = buildWhere(paramsPl)
        const plRows = db
          .prepare(
            `SELECT placement AS k, COUNT(*) AS n, COALESCE(SUM(billed_usdc), 0) AS spend
             FROM ${table} ${wherePl} GROUP BY placement`,
          )
          .all(...paramsPl) as { k: string; n: number; spend: number }[]
        for (const r of plRows) {
          const b = byPlMap.get(r.k as AdPlacement) ?? {
            impressions: 0,
            clicks: 0,
            spendUsdc: 0,
          }
          b[kind] += Number(r.n)
          b.spendUsdc = addMoney(b.spendUsdc, Number(r.spend))
          byPlMap.set(r.k as AdPlacement, b)
        }

        const paramsCamp: unknown[] = []
        const whereCamp = buildWhere(paramsCamp)
        const campRows = db
          .prepare(
            `SELECT campaign_id AS k, COUNT(*) AS n, COALESCE(SUM(billed_usdc), 0) AS spend
             FROM ${table} ${whereCamp} GROUP BY campaign_id`,
          )
          .all(...paramsCamp) as { k: string; n: number; spend: number }[]
        for (const r of campRows) {
          bumpCamp(r.k, kind, Number(r.n), Number(r.spend))
        }
      }

      return {
        byApp: [...byAppMap.entries()].map(([appId, v]) => ({
          appId,
          ...v,
        })),
        byPlacement: [...byPlMap.entries()].map(([placement, v]) => ({
          placement,
          ...v,
        })),
        byCampaign: [...byCampMap.entries()].map(([campaignId, v]) => ({
          campaignId,
          ...v,
        })),
      }
    },
  }
}
