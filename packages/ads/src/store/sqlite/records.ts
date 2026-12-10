/** Single-row reads and writes shared by the SQLite method groups. */
import type { Advertiser, Campaign, Creative, ImpressionEvent, Publisher } from '../../core/types.js'
import {
  jparse,
  round6,
  rowToAdvertiser,
  rowToCampaign,
  rowToImpression,
  type CampaignRow,
  type ImpressionRow,
} from '../sql-shared.js'
import type { SqliteContext } from './db.js'

export type PublisherRow = {
  app_id: string
  name: string
  wallet: string
  status: string
  rev_share_bps: number
  origins: string
  created_at: string
}

export const toPublisher = (r: PublisherRow): Publisher => ({
  appId: r.app_id,
  name: r.name,
  wallet: r.wallet,
  status: r.status as Publisher['status'],
  revShareBps: Number(r.rev_share_bps),
  origins: jparse<string[]>(r.origins, []),
  createdAt: r.created_at,
})

export type SqliteRecords = ReturnType<typeof createRecords>

export function createRecords({ db, prep }: SqliteContext) {
  function getAdv(wallet: string): Advertiser | null {
    const r = db
      .prepare(
        'SELECT wallet, balance_usdc, created_at FROM advertisers WHERE wallet = ?',
      )
      .get(wallet.toLowerCase()) as
      | { wallet: string; balance_usdc: number; created_at: string }
      | undefined
    return r ? rowToAdvertiser(r) : null
  }

  function getCamp(id: string): Campaign | null {
    const r = prep('SELECT * FROM campaigns WHERE id = ?').get(id) as
      | CampaignRow
      | undefined
    return r ? rowToCampaign(r) : null
  }

  function persistCampaign(c: Campaign) {
    prep(
      `INSERT INTO campaigns (
        id, advertiser_wallet, name, status, app_ids, placements, bid_type, bid_usdc,
        daily_budget_usdc, total_budget_usdc, spent_usdc, spent_today_usdc, spent_day,
        house, start_at, end_at, created_at
      ) VALUES (
        @id, @advertiser_wallet, @name, @status, @app_ids, @placements, @bid_type, @bid_usdc,
        @daily_budget_usdc, @total_budget_usdc, @spent_usdc, @spent_today_usdc, @spent_day,
        @house, @start_at, @end_at, @created_at
      )
      ON CONFLICT(id) DO UPDATE SET
        name=excluded.name,
        status=excluded.status,
        app_ids=excluded.app_ids,
        placements=excluded.placements,
        bid_type=excluded.bid_type,
        bid_usdc=excluded.bid_usdc,
        daily_budget_usdc=excluded.daily_budget_usdc,
        total_budget_usdc=excluded.total_budget_usdc,
        start_at=excluded.start_at,
        end_at=excluded.end_at`,
    ).run({
      id: c.id,
      advertiser_wallet: c.advertiserWallet.toLowerCase(),
      name: c.name,
      status: c.status,
      app_ids: JSON.stringify(c.appIds),
      placements: JSON.stringify(c.placements),
      bid_type: c.bidType,
      bid_usdc: round6(c.bidUsdc),
      daily_budget_usdc:
        c.dailyBudgetUsdc == null ? null : round6(c.dailyBudgetUsdc),
      total_budget_usdc:
        c.totalBudgetUsdc == null ? null : round6(c.totalBudgetUsdc),
      spent_usdc: round6(c.spentUsdc),
      spent_today_usdc: round6(c.spentTodayUsdc),
      spent_day: c.spentDay,
      house: c.house ? 1 : 0,
      start_at: c.startAt ?? null,
      end_at: c.endAt ?? null,
      created_at: c.createdAt,
    })
  }

  function persistCreative(c: Creative) {
    prep(
      `INSERT INTO creatives (
        id, campaign_id, placement, title, body, image_url, href, thinking_text, weight, active,
        review_status
      ) VALUES (
        @id, @campaign_id, @placement, @title, @body, @image_url, @href, @thinking_text, @weight, @active,
        @review_status
      )
      ON CONFLICT(id) DO UPDATE SET
        campaign_id=excluded.campaign_id,
        placement=excluded.placement,
        title=excluded.title,
        body=excluded.body,
        image_url=excluded.image_url,
        href=excluded.href,
        thinking_text=excluded.thinking_text,
        weight=excluded.weight,
        active=excluded.active,
        review_status=excluded.review_status`,
    ).run({
      id: c.id,
      campaign_id: c.campaignId,
      placement: c.placement,
      title: c.title,
      body: c.body ?? null,
      image_url: c.imageUrl ?? null,
      href: c.href,
      thinking_text: c.thinkingText ?? null,
      weight: c.weight,
      active: c.active ? 1 : 0,
      review_status: c.reviewStatus ?? 'approved',
    })
  }

  function getImp(id: string): ImpressionEvent | null {
    const r = prep('SELECT * FROM impressions WHERE id = ?').get(id) as
      | ImpressionRow
      | undefined
    return r ? rowToImpression(r) : null
  }

  function getPub(appId: string): Publisher | null {
    const r = prep('SELECT * FROM publishers WHERE app_id = ?').get(
      appId.toLowerCase(),
    ) as PublisherRow | undefined
    return r ? toPublisher(r) : null
  }

  return { getAdv, getCamp, persistCampaign, persistCreative, getImp, getPub }
}
