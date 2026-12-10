import type {
  AdPlacement,
  Advertiser,
  Campaign,
  ClickEvent,
  Creative,
  EarningsRow,
  ImpressionEvent,
  Payout,
  Publisher,
} from '../core/types.js'
import type { ChargeFailure, EventGuard, GuardFailure } from './rules.js'

export type EventResult =
  | { ok: true; billedUsdc: number; capped?: boolean }
  | { ok: false; reason: GuardFailure | ChargeFailure | 'duplicate' | 'campaign' }

export interface AdsStore {
  getAdvertiser(wallet: string): Promise<Advertiser | null>
  /** Optional limit is applied in the database, not after loading all rows. */
  listAdvertisers(limit?: number): Promise<Advertiser[]>
  upsertAdvertiser(wallet: string): Promise<Advertiser>
  creditAdvertiser(wallet: string, usdc: number): Promise<Advertiser>
  /**
   * Atomically claim a top-up tx (unique by txHash) and credit the advertiser.
   * Never marks claimed without credit — both steps share one transaction.
   */
  claimAndCredit(args: {
    txHash: string
    wallet: string
    amountUsd: number
  }): Promise<
    | { ok: true; advertiser: Advertiser }
    | { ok: false; reason: 'already_claimed' | 'invalid_amount' }
  >
  /** Debit advertiser balance (admin adjust or internal). Throws if insufficient. */
  debitAdvertiser(wallet: string, usdc: number): Promise<Advertiser>
  /** Whether a top-up tx hash has already been claimed (SQL ledger). */
  isTxClaimed(txHash: string): Promise<boolean>
  /**
   * Import a historical claim without crediting (one-time file→SQL migration).
   * Returns true if inserted, false if already present.
   */
  importClaimedTopup(args: {
    txHash: string
    wallet: string
    amountUsd: number
    at?: string
  }): Promise<boolean>
  /** Optional limit is applied in the database, not after loading all rows. */
  listCampaigns(wallet?: string, limit?: number): Promise<Campaign[]>
  getCampaign(id: string): Promise<Campaign | null>
  saveCampaign(c: Campaign): Promise<Campaign>
  listCreatives(campaignId?: string): Promise<Creative[]>
  /** All creatives for campaigns owned by wallet (single query; avoids N+1). */
  listCreativesForWallet(wallet: string): Promise<Creative[]>
  getCreative(id: string): Promise<Creative | null>
  saveCreative(c: Creative): Promise<Creative>
  /**
   * Lightweight entity counts for admin overview (no full row loads).
   */
  counts(): Promise<{
    advertisers: number
    campaigns: number
    creatives: number
    activeCampaigns: number
    houseCampaigns: number
  }>
  /** Approved creatives of active, funded campaigns that target this slot. */
  listEligibleCreatives(
    appId: string,
    placement: AdPlacement,
  ): Promise<{ creative: Creative; campaign: Campaign }[]>
  /** Record a served ad. Nothing is billed until it is viewed or clicked. */
  recordImpression(ev: ImpressionEvent): Promise<void>
  getImpression(id: string): Promise<ImpressionEvent | null>
  /** Mark an impression seen and bill CPM, atomically and at most once. */
  confirmView(args: EventGuard & { impressionId: string }): Promise<EventResult>
  /**
   * Record a click and bill CPC, atomically and at most once per impression.
   * `billable: false` records nothing and charges nothing (known bots).
   */
  settleClick(
    args: EventGuard & { impressionId: string; click: Pick<ClickEvent, 'id'> },
  ): Promise<EventResult>
  /** Counts only viewed impressions. */
  stats(args: {
    wallet?: string
    fromIso?: string
    toIso?: string
  }): Promise<{
    byApp: { appId: string; impressions: number; clicks: number; spendUsdc: number }[]
    byPlacement: {
      placement: AdPlacement
      impressions: number
      clicks: number
      spendUsdc: number
    }[]
    byCampaign: {
      campaignId: string
      name: string
      impressions: number
      clicks: number
      spendUsdc: number
    }[]
  }>

  getPublisher(appId: string): Promise<Publisher | null>
  listPublishers(): Promise<Publisher[]>
  savePublisher(publisher: Publisher): Promise<Publisher>
  listEarnings(appId: string): Promise<EarningsRow[]>
  /**
   * Void a publisher's unpaid earnings for days up to `throughDay` (invalid
   * traffic) and refund the advertisers. Only past days can be reversed.
   */
  reverseEarnings(args: {
    appId: string
    fromDay: string
    throughDay: string
  }): Promise<{ reversedShareUsdc: number; refundedUsdc: number }>
  /**
   * Record money sent to a publisher and mark the covered days paid.
   * `ref` is unique, so one transaction cannot be recorded twice.
   */
  recordPayout(args: {
    appId: string
    throughDay: string
    ref: string
  }): Promise<
    | { ok: true; payout: Payout }
    | { ok: false; reason: 'duplicate_ref' | 'nothing_owed' | 'unknown_publisher' }
  >
  listPayouts(appId: string): Promise<Payout[]>

  seedHouseIfEmpty(
    appId: string,
    campaigns: Campaign[],
    creatives: Creative[],
  ): Promise<void>
  /** Lightweight DB probe for readiness (SELECT 1). */
  ping(): Promise<void>
  /** Close database resources during a graceful process shutdown. */
  close?(): Promise<void>
  /** Delete raw impression/click rows older than the supplied ISO cutoff. */
  pruneEvents(beforeIso: string): Promise<{ impressions: number; clicks: number }>
}
