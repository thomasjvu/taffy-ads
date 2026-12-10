/** Campaigns, creatives, ad selection and house inventory. */
import type { Campaign, Creative } from '../../core/types.js'
import { minimumCharge } from '../rules.js'
import {
  budgetOk,
  moneyAtLeast,
  normalizeLimit,
  rowToCampaign,
  rowToCreative,
  today,
  type CampaignRow,
  type CreativeRow,
} from '../sql-shared.js'
import type { SqliteContext } from './db.js'
import type { SqliteRecords } from './records.js'
import type { AdsStore } from '../types.js'

export function inventoryMethods(
  { db, prep }: SqliteContext,
  { getAdv, getCamp, persistCampaign, persistCreative }: SqliteRecords,
): Pick<
  AdsStore,
  'listCampaigns' | 'getCampaign' | 'saveCampaign' | 'listCreatives' | 'listCreativesForWallet' | 'counts' | 'getCreative' | 'saveCreative' | 'listEligibleCreatives' | 'seedHouseIfEmpty'
> {
  return {
    async listCampaigns(wallet, limit) {
      const bounded = normalizeLimit(limit)
      if (!wallet) {
        const rows = db
          .prepare(
            `SELECT * FROM campaigns ORDER BY created_at${bounded == null ? '' : ' LIMIT ?'}`,
          )
          .all(...(bounded == null ? [] : [bounded])) as CampaignRow[]
        return rows.map(rowToCampaign)
      }
      const rows = db
        .prepare(
          `SELECT * FROM campaigns WHERE advertiser_wallet = ? ORDER BY created_at${bounded == null ? '' : ' LIMIT ?'}`,
        )
        .all(
          ...(bounded == null ? [wallet.toLowerCase()] : [wallet.toLowerCase(), bounded]),
        ) as CampaignRow[]
      return rows.map(rowToCampaign)
    },

    async getCampaign(id) {
      return getCamp(id)
    },

    async saveCampaign(c) {
      persistCampaign(c)
      return c
    },

    async listCreatives(campaignId) {
      if (!campaignId) {
        const rows = db.prepare('SELECT * FROM creatives').all() as CreativeRow[]
        return rows.map(rowToCreative)
      }
      const rows = db
        .prepare('SELECT * FROM creatives WHERE campaign_id = ?')
        .all(campaignId) as CreativeRow[]
      return rows.map(rowToCreative)
    },

    async listCreativesForWallet(wallet) {
      const rows = db
        .prepare(
          `SELECT c.* FROM creatives c
           INNER JOIN campaigns camp ON c.campaign_id = camp.id
           WHERE camp.advertiser_wallet = ?`,
        )
        .all(wallet.toLowerCase()) as CreativeRow[]
      return rows.map(rowToCreative)
    },

    async counts() {
      const row = db
        .prepare(
          `SELECT
            (SELECT COUNT(*) FROM advertisers) AS advertisers,
            (SELECT COUNT(*) FROM campaigns) AS campaigns,
            (SELECT COUNT(*) FROM creatives) AS creatives,
            (SELECT COUNT(*) FROM campaigns WHERE status = 'active') AS activeCampaigns,
            (SELECT COUNT(*) FROM campaigns WHERE house = 1) AS houseCampaigns`,
        )
        .get() as {
        advertisers: number
        campaigns: number
        creatives: number
        activeCampaigns: number
        houseCampaigns: number
      }
      return {
        advertisers: Number(row.advertisers),
        campaigns: Number(row.campaigns),
        creatives: Number(row.creatives),
        activeCampaigns: Number(row.activeCampaigns),
        houseCampaigns: Number(row.houseCampaigns),
      }
    },

    async getCreative(id) {
      const r = prep('SELECT * FROM creatives WHERE id = ?').get(id) as
        | CreativeRow
        | undefined
      return r ? rowToCreative(r) : null
    },

    async saveCreative(c) {
      persistCreative(c)
      return c
    },

    async listEligibleCreatives(appId, placement) {
      type JoinRow = {
        cr_id: string
        cr_campaign_id: string
        cr_placement: string
        cr_title: string
        cr_body: string | null
        cr_image_url: string | null
        cr_href: string
        cr_thinking_text: string | null
        cr_weight: number
        cr_active: number
        cr_review_status: string | null
        camp_id: string
        camp_advertiser_wallet: string
        camp_name: string
        camp_status: string
        camp_app_ids: string
        camp_placements: string
        camp_bid_type: string
        camp_bid_usdc: number
        camp_daily_budget_usdc: number | null
        camp_total_budget_usdc: number | null
        camp_spent_usdc: number
        camp_spent_today_usdc: number
        camp_spent_day: string
        camp_house: number
        camp_start_at: string | null
        camp_end_at: string | null
        camp_created_at: string
      }
      const rows = db
        .prepare(
          `SELECT
             c.id AS cr_id,
             c.campaign_id AS cr_campaign_id,
             c.placement AS cr_placement,
             c.title AS cr_title,
             c.body AS cr_body,
             c.image_url AS cr_image_url,
             c.href AS cr_href,
             c.thinking_text AS cr_thinking_text,
             c.weight AS cr_weight,
             c.active AS cr_active,
             c.review_status AS cr_review_status,
             p.id AS camp_id,
             p.advertiser_wallet AS camp_advertiser_wallet,
             p.name AS camp_name,
             p.status AS camp_status,
             p.app_ids AS camp_app_ids,
             p.placements AS camp_placements,
             p.bid_type AS camp_bid_type,
             p.bid_usdc AS camp_bid_usdc,
             p.daily_budget_usdc AS camp_daily_budget_usdc,
             p.total_budget_usdc AS camp_total_budget_usdc,
             p.spent_usdc AS camp_spent_usdc,
             p.spent_today_usdc AS camp_spent_today_usdc,
             p.spent_day AS camp_spent_day,
             p.house AS camp_house,
             p.start_at AS camp_start_at,
             p.end_at AS camp_end_at,
             p.created_at AS camp_created_at
           FROM creatives c
           INNER JOIN campaigns p ON p.id = c.campaign_id
           WHERE c.active = 1 AND c.placement = ? AND p.status = 'active'
             AND (c.review_status IS NULL OR c.review_status = 'approved')`,
        )
        .all(placement) as JoinRow[]
      const out: { creative: Creative; campaign: Campaign }[] = []
      for (const row of rows) {
        const creative = rowToCreative({
          id: row.cr_id,
          campaign_id: row.cr_campaign_id,
          placement: row.cr_placement,
          title: row.cr_title,
          body: row.cr_body,
          image_url: row.cr_image_url,
          href: row.cr_href,
          thinking_text: row.cr_thinking_text,
          weight: row.cr_weight,
          active: row.cr_active,
          review_status: row.cr_review_status,
        })
        const camp = rowToCampaign({
          id: row.camp_id,
          advertiser_wallet: row.camp_advertiser_wallet,
          name: row.camp_name,
          status: row.camp_status,
          app_ids: row.camp_app_ids,
          placements: row.camp_placements,
          bid_type: row.camp_bid_type,
          bid_usdc: row.camp_bid_usdc,
          daily_budget_usdc: row.camp_daily_budget_usdc,
          total_budget_usdc: row.camp_total_budget_usdc,
          spent_usdc: row.camp_spent_usdc,
          spent_today_usdc: row.camp_spent_today_usdc,
          spent_day: row.camp_spent_day,
          house: row.camp_house,
          start_at: row.camp_start_at,
          end_at: row.camp_end_at,
          created_at: row.camp_created_at,
        })
        if (!budgetOk(camp)) continue
        if (!camp.appIds.includes(appId) && !camp.appIds.includes('*')) continue
        if (!camp.placements.includes(placement)) continue
        if (!camp.house) {
          const adv = getAdv(camp.advertiserWallet)
          if (!adv || !moneyAtLeast(adv.balanceUsdc, minimumCharge(camp))) continue
        }
        // persist daily refresh if spent_day rolled
        if (row.camp_spent_day !== today()) {
          prep(
            'UPDATE campaigns SET spent_day = ?, spent_today_usdc = 0 WHERE id = ?',
          ).run(today(), camp.id)
        }
        out.push({ creative, campaign: camp })
      }
      return out
    },
    async seedHouseIfEmpty(appId, campaigns, creatives) {
      const run = db.transaction(() => {
        const existing = db
          .prepare(
            `SELECT id FROM campaigns WHERE house = 1 AND app_ids LIKE ?`,
          )
          .get(`%${appId}%`)
        if (existing) return
        for (const c of campaigns) persistCampaign(c)
        for (const cr of creatives) persistCreative(cr)
      })
      run()
    },
  }
}
