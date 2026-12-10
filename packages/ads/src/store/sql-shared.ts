/**
 * Shared row mappers + eligibility helpers for SQL-backed AdsStore.
 */
import type {
  AdPlacement,
  Advertiser,
  Campaign,
  CampaignStatus,
  BidType,
  Creative,
  ImpressionEvent,
} from '../core/types.js'

export function today(): string {
  return new Date().toISOString().slice(0, 10)
}

/** Payouts and reversals only touch days that can no longer change. */
export function assertPastDay(day: string): void {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day >= today()) {
    throw new Error('day must be a past UTC date (YYYY-MM-DD)')
  }
}

export function normalizeLimit(limit: number | undefined): number | undefined {
  if (limit == null) return undefined
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 10_000) {
    throw new Error('limit must be an integer between 1 and 10000')
  }
  return limit
}

/**
 * Money is exposed as numbers at the public API boundary for compatibility,
 * but all arithmetic is performed as integer micro-USDC before it is written
 * to SQL. This prevents repeated billing from accumulating binary-float
 * error while keeping the existing SDK surface stable.
 */
export const MICRO_USDC = 1_000_000n
const MAX_SAFE_MICRO_USDC = BigInt(Number.MAX_SAFE_INTEGER)

export function moneyToMicro(value: number): bigint {
  if (!Number.isFinite(value) || value < 0) {
    throw new Error('money must be a finite non-negative number')
  }
  const scaled = Math.round(value * Number(MICRO_USDC))
  if (!Number.isSafeInteger(scaled) || BigInt(scaled) > MAX_SAFE_MICRO_USDC) {
    throw new Error('money exceeds the supported precision/range')
  }
  return BigInt(scaled)
}

export function microToMoney(value: bigint): number {
  if (value < 0n || value > MAX_SAFE_MICRO_USDC) {
    throw new Error('micro-USDC value is outside the supported range')
  }
  return Number(value) / Number(MICRO_USDC)
}

/** Canonical six-decimal representation for a public number boundary. */
export function round6(value: number): number {
  return microToMoney(moneyToMicro(value))
}

export function addMoney(left: number, right: number): number {
  return microToMoney(moneyToMicro(left) + moneyToMicro(right))
}

export function subtractMoney(left: number, right: number): number {
  const result = moneyToMicro(left) - moneyToMicro(right)
  if (result < 0n) throw new Error('money subtraction would become negative')
  return microToMoney(result)
}

export function moneyAtLeast(left: number, right: number): boolean {
  return moneyToMicro(left) >= moneyToMicro(right)
}

export function moneySumExceeds(
  current: number,
  amount: number,
  limit: number,
): boolean {
  return moneyToMicro(current) + moneyToMicro(amount) > moneyToMicro(limit)
}

export function jparse<T>(s: string, fallback: T): T {
  try {
    return JSON.parse(s) as T
  } catch {
    return fallback
  }
}

export type CampaignRow = {
  id: string
  advertiser_wallet: string
  name: string
  status: string
  app_ids: string
  placements: string
  bid_type: string
  bid_usdc: number | string
  daily_budget_usdc: number | string | null
  total_budget_usdc: number | string | null
  spent_usdc: number | string
  spent_today_usdc: number | string
  spent_day: string
  house: number
  start_at: string | null
  end_at: string | null
  created_at: string
}

export type CreativeRow = {
  id: string
  campaign_id: string
  placement: string
  title: string
  body: string | null
  image_url: string | null
  href: string
  thinking_text: string | null
  weight: number
  active: number
  review_status?: string | null
}

export function rowToCampaign(r: CampaignRow): Campaign {
  const d = today()
  const spentToday = r.spent_day === d ? round6(Number(r.spent_today_usdc)) : 0
  return {
    id: r.id,
    advertiserWallet: r.advertiser_wallet,
    name: r.name,
    status: r.status as CampaignStatus,
    appIds: jparse<string[]>(r.app_ids, []),
    placements: jparse<AdPlacement[]>(r.placements, []),
    bidType: r.bid_type as BidType,
    bidUsdc: round6(Number(r.bid_usdc)),
    dailyBudgetUsdc:
      r.daily_budget_usdc == null ? null : round6(Number(r.daily_budget_usdc)),
    totalBudgetUsdc:
      r.total_budget_usdc == null ? null : round6(Number(r.total_budget_usdc)),
    spentUsdc: round6(Number(r.spent_usdc)),
    spentTodayUsdc: spentToday,
    spentDay: r.spent_day === d ? r.spent_day : d,
    house: Boolean(r.house),
    startAt: r.start_at ?? undefined,
    endAt: r.end_at ?? undefined,
    createdAt: r.created_at,
  }
}

export function rowToCreative(r: CreativeRow): Creative {
  return {
    id: r.id,
    campaignId: r.campaign_id,
    placement: r.placement as AdPlacement,
    title: r.title,
    body: r.body ?? undefined,
    imageUrl: r.image_url ?? undefined,
    href: r.href,
    thinkingText: r.thinking_text ?? undefined,
    weight: Number(r.weight),
    active: Boolean(r.active),
    reviewStatus: (r.review_status ?? 'approved') as Creative['reviewStatus'],
  }
}

export function rowToAdvertiser(r: {
  wallet: string
  balance_usdc: number | string
  created_at: string
}): Advertiser {
  return {
    wallet: r.wallet,
    balanceUsdc: round6(Number(r.balance_usdc)),
    createdAt: r.created_at,
  }
}

export function budgetOk(c: Campaign): boolean {
  if (c.status !== 'active') return false
  if (c.totalBudgetUsdc != null && moneyAtLeast(c.spentUsdc, c.totalBudgetUsdc)) return false
  if (c.dailyBudgetUsdc != null && moneyAtLeast(c.spentTodayUsdc, c.dailyBudgetUsdc)) {
    return false
  }
  return true
}

/** SQLite DDL for a fresh database. */
export const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS advertisers (
    wallet TEXT PRIMARY KEY,
    balance_usdc NUMERIC(30,6) NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS campaigns (
    id TEXT PRIMARY KEY,
    advertiser_wallet TEXT NOT NULL,
    name TEXT NOT NULL,
    status TEXT NOT NULL,
    app_ids TEXT NOT NULL,
    placements TEXT NOT NULL,
    bid_type TEXT NOT NULL,
    bid_usdc NUMERIC(30,6) NOT NULL,
    daily_budget_usdc NUMERIC(30,6),
    total_budget_usdc NUMERIC(30,6),
    spent_usdc NUMERIC(30,6) NOT NULL DEFAULT 0,
    spent_today_usdc NUMERIC(30,6) NOT NULL DEFAULT 0,
    spent_day TEXT NOT NULL,
    house INTEGER NOT NULL DEFAULT 0,
    start_at TEXT,
    end_at TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS creatives (
    id TEXT PRIMARY KEY,
    campaign_id TEXT NOT NULL,
    placement TEXT NOT NULL,
    title TEXT NOT NULL,
    body TEXT,
    image_url TEXT,
    href TEXT NOT NULL,
    thinking_text TEXT,
    weight INTEGER NOT NULL DEFAULT 1,
    active INTEGER NOT NULL DEFAULT 1,
    review_status TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS impressions (
    id TEXT PRIMARY KEY,
    app_id TEXT NOT NULL,
    placement TEXT NOT NULL,
    campaign_id TEXT NOT NULL,
    creative_id TEXT NOT NULL,
    at TEXT NOT NULL,
    billed_usdc NUMERIC(30,6) NOT NULL DEFAULT 0,
    clicked_at TEXT,
    viewed_at TEXT,
    visitor_key TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS clicks (
    id TEXT PRIMARY KEY,
    app_id TEXT NOT NULL,
    placement TEXT NOT NULL,
    campaign_id TEXT NOT NULL,
    creative_id TEXT NOT NULL,
    at TEXT NOT NULL,
    billed_usdc NUMERIC(30,6) NOT NULL DEFAULT 0,
    visitor_key TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS publishers (
    app_id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    wallet TEXT NOT NULL,
    status TEXT NOT NULL,
    rev_share_bps INTEGER NOT NULL,
    origins TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS earnings (
    app_id TEXT NOT NULL,
    campaign_id TEXT NOT NULL,
    day TEXT NOT NULL,
    gross_usdc NUMERIC(30,6) NOT NULL DEFAULT 0,
    share_usdc NUMERIC(30,6) NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'open',
    payout_ref TEXT,
    PRIMARY KEY (app_id, campaign_id, day)
  )`,
  `CREATE TABLE IF NOT EXISTS payouts (
    ref TEXT PRIMARY KEY,
    app_id TEXT NOT NULL,
    wallet TEXT NOT NULL,
    amount_usdc NUMERIC(30,6) NOT NULL,
    through_day TEXT NOT NULL,
    at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_campaigns_wallet ON campaigns(advertiser_wallet)`,
  `CREATE INDEX IF NOT EXISTS idx_creatives_campaign ON creatives(campaign_id)`,
  `CREATE INDEX IF NOT EXISTS idx_creatives_placement ON creatives(placement, active)`,
  `CREATE INDEX IF NOT EXISTS idx_impressions_at ON impressions(at)`,
  `CREATE INDEX IF NOT EXISTS idx_impressions_campaign ON impressions(campaign_id)`,
  `CREATE INDEX IF NOT EXISTS idx_clicks_at ON clicks(at)`,
  `CREATE INDEX IF NOT EXISTS idx_clicks_campaign ON clicks(campaign_id)`,
  `CREATE TABLE IF NOT EXISTS claimed_topups (
    tx_hash TEXT PRIMARY KEY,
    wallet TEXT NOT NULL,
    amount_usd NUMERIC(30,6) NOT NULL,
    at TEXT NOT NULL
  )`,
]

/**
 * Upgrades for databases created by earlier versions. Each `backfill` runs only
 * when its column was just added; "duplicate column" errors are ignored.
 */
export const SCHEMA_MIGRATIONS: { alter: string; backfill?: string }[] = [
  { alter: `ALTER TABLE impressions ADD COLUMN clicked_at TEXT` },
  {
    alter: `ALTER TABLE impressions ADD COLUMN viewed_at TEXT`,
    // Earlier versions billed and counted every served impression.
    backfill: `UPDATE impressions SET viewed_at = at`,
  },
  { alter: `ALTER TABLE impressions ADD COLUMN visitor_key TEXT` },
  { alter: `ALTER TABLE clicks ADD COLUMN visitor_key TEXT` },
  { alter: `ALTER TABLE creatives ADD COLUMN review_status TEXT` },
]

/** Indexes on migrated columns, created after the columns exist. */
export const SCHEMA_INDEXES = [
  `CREATE INDEX IF NOT EXISTS idx_impressions_visitor ON impressions(visitor_key, campaign_id)`,
  `CREATE INDEX IF NOT EXISTS idx_clicks_visitor ON clicks(visitor_key, campaign_id)`,
]

export type ImpressionRow = {
  id: string
  app_id: string
  placement: string
  campaign_id: string
  creative_id: string
  at: string
  billed_usdc: number | string
  clicked_at?: string | null
  viewed_at?: string | null
  visitor_key?: string | null
}

export function rowToImpression(r: ImpressionRow): ImpressionEvent {
  return {
    id: r.id,
    appId: r.app_id,
    placement: r.placement as AdPlacement,
    campaignId: r.campaign_id,
    creativeId: r.creative_id,
    at: r.at,
    billedUsdc: round6(Number(r.billed_usdc)),
    clickedAt: r.clicked_at ?? undefined,
    viewedAt: r.viewed_at ?? undefined,
    visitorKey: r.visitor_key ?? undefined,
  }
}
