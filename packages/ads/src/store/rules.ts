/**
 * Billing rules shared by every AdsStore, so adapters cannot drift apart.
 * Stores read rows, ask these functions what to do, and write the result
 * inside one transaction.
 */
import type { Campaign, ImpressionEvent, Publisher } from '../core/types.js'
import { microToMoney, moneyAtLeast, moneySumExceeds, moneyToMicro } from './sql-shared.js'

/** An impression can be viewed or clicked for this long after it is served. */
export const IMPRESSION_TTL_MS = 24 * 60 * 60 * 1000

export type EventGuard = {
  visitorKey: string
  /** Minimum age of the impression. */
  minAgeMs: number
  /** Paid events one visitor can cost one campaign per day. */
  dailyCap: number
  now?: number
}

export type GuardFailure = 'invalid_impression' | 'visitor' | 'too_early' | 'expired'

export function guardImpression(
  imp: ImpressionEvent | null | undefined,
  guard: EventGuard,
): GuardFailure | null {
  if (!imp) return 'invalid_impression'
  // An impression can only be redeemed by the visitor it was served to.
  if (imp.visitorKey && imp.visitorKey !== guard.visitorKey) return 'visitor'
  const age = (guard.now ?? Date.now()) - Date.parse(imp.at)
  if (!Number.isFinite(age) || age > IMPRESSION_TTL_MS || age < 0) return 'expired'
  if (age < guard.minAgeMs) return 'too_early'
  return null
}

export function priceOf(campaign: Campaign, event: 'view' | 'click'): number {
  if (campaign.house) return 0
  if (event === 'view') {
    return campaign.bidType === 'cpm'
      ? microToMoney(moneyToMicro(campaign.bidUsdc / 1000))
      : 0
  }
  return campaign.bidType === 'cpc' ? campaign.bidUsdc : 0
}

export type ChargeFailure = 'insufficient' | 'budget'

export function chargeFailure(
  campaign: Campaign,
  balanceUsdc: number | undefined,
  amount: number,
): ChargeFailure | null {
  if (balanceUsdc == null || !moneyAtLeast(balanceUsdc, amount)) return 'insufficient'
  if (
    campaign.totalBudgetUsdc != null &&
    moneySumExceeds(campaign.spentUsdc, amount, campaign.totalBudgetUsdc)
  ) {
    return 'budget'
  }
  if (
    campaign.dailyBudgetUsdc != null &&
    moneySumExceeds(campaign.spentTodayUsdc, amount, campaign.dailyBudgetUsdc)
  ) {
    return 'budget'
  }
  return null
}

/** Cheapest charge a campaign must be able to pay before it is shown. */
export function minimumCharge(campaign: Campaign): number {
  return priceOf(campaign, campaign.bidType === 'cpm' ? 'view' : 'click')
}

/** Publisher share of a charge, rounded down so the network never overpays. */
export function publisherShare(gross: number, publisher: Publisher): number {
  const bps = BigInt(Math.min(10_000, Math.max(0, Math.floor(publisher.revShareBps))))
  return microToMoney((moneyToMicro(gross) * bps) / 10_000n)
}
