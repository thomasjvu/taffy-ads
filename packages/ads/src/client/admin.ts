/** Operator calls. Create the base client with `adminSecret`. */
import type {
  AdminOverviewResponse,
  Advertiser,
  Campaign,
  CampaignStatus,
  Creative,
  EarningsRow,
  Publisher,
  PublisherStatus,
  Payout,
} from '../core/types.js'
import type { TaffyClient } from './index.js'

export function createAdminClient(client: TaffyClient) {
  const { request } = client
  return {
    overview(args?: {
      limitAdvertisers?: number
      from?: string
      to?: string
    }): Promise<AdminOverviewResponse> {
      const q = new URLSearchParams()
      if (args?.limitAdvertisers != null) {
        q.set('limitAdvertisers', String(args.limitAdvertisers))
      }
      if (args?.from) q.set('from', args.from)
      if (args?.to) q.set('to', args.to)
      const qs = q.toString()
      return request<AdminOverviewResponse>(
        `/v1/admin/overview${qs ? `?${qs}` : ''}`,
      )
    },
    waitlist(role?: 'publisher' | 'purchaser'): Promise<{
      entries: Array<{
        id: string
        role: string
        email: string
        name?: string
        project?: string
        note?: string
        wallet?: string
        createdAt: string
      }>
      counts: { total: number; publishers: number; purchasers: number }
    }> {
      return request(
        `/v1/admin/waitlist${role ? `?role=${encodeURIComponent(role)}` : ''}`,
      )
    },
    patchCampaign(
      id: string,
      status: CampaignStatus,
    ): Promise<{ campaign: Campaign }> {
      return request<{ campaign: Campaign }>(
        `/v1/admin/campaigns/${encodeURIComponent(id)}`,
        { method: 'PATCH', body: { status } },
      )
    },
    /** Creatives waiting for review. */
    pendingCreatives(): Promise<{ creatives: (Creative & { revision: string })[] }> {
      return request<{ creatives: (Creative & { revision: string })[] }>(
        '/v1/admin/creatives',
      )
    },
    /** `revision` comes from `pendingCreatives`, so later edits are not approved unseen. */
    reviewCreative(
      id: string,
      decision: 'approved' | 'rejected',
      revision: string,
    ): Promise<{ creative: Creative }> {
      return request<{ creative: Creative }>(
        `/v1/admin/creatives/${encodeURIComponent(id)}/review`,
        { method: 'POST', body: { decision, revision } },
      )
    },
    publishers(): Promise<{
      publishers: (Publisher & {
        earnings: EarningsRow[]
        payouts: Payout[]
        payableUsdc: number
        payableThroughDay: string
      })[]
    }> {
      return request('/v1/admin/publishers')
    },
    setPublisher(
      appId: string,
      patch: { status?: PublisherStatus; revShareBps?: number; origins?: string[] },
    ): Promise<{ publisher: Publisher }> {
      return request<{ publisher: Publisher }>(
        `/v1/admin/publishers/${encodeURIComponent(appId)}`,
        { method: 'PATCH', body: patch },
      )
    },
    /** Void unpaid earnings for invalid traffic and refund advertisers. */
    reverseEarnings(
      appId: string,
      range: { fromDay: string; throughDay: string },
    ): Promise<{ reversedShareUsdc: number; refundedUsdc: number }> {
      return request(`/v1/admin/publishers/${encodeURIComponent(appId)}/reversals`, {
        method: 'POST',
        body: range,
      })
    },
    /** Record money already sent. `ref` is the transaction hash. */
    recordPayout(
      appId: string,
      body: { throughDay: string; ref: string },
    ): Promise<{ payout: Payout }> {
      return request<{ payout: Payout }>(
        `/v1/admin/publishers/${encodeURIComponent(appId)}/payouts`,
        { method: 'POST', body },
      )
    },
    seedHouse(): Promise<{ ok: boolean; publishers?: string[] }> {
      return request<{ ok: boolean; publishers?: string[] }>(
        '/v1/admin/house/seed',
        { method: 'POST' },
      )
    },
    adjustAdvertiser(
      wallet: string,
      deltaUsdc: number,
    ): Promise<{ advertiser: Advertiser }> {
      return request<{ advertiser: Advertiser }>(
        `/v1/admin/advertisers/${encodeURIComponent(wallet)}/adjust`,
        { method: 'POST', body: { deltaUsdc } },
      )
    },
  }
}
