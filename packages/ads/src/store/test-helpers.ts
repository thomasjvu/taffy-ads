/**
 * Shared fixtures for store / router characterization tests.
 */
import type { Campaign, Creative } from '../core/types.js'

export const WALLET_A = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
export const WALLET_B = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'

export function baseCampaign(
  overrides: Partial<Campaign> & Pick<Campaign, 'id' | 'advertiserWallet'>,
): Campaign {
  const today = new Date().toISOString().slice(0, 10)
  return {
    name: 'Test campaign',
    status: 'active',
    appIds: ['demo'],
    placements: ['sidebar'],
    bidType: 'cpm',
    bidUsdc: 5,
    dailyBudgetUsdc: null,
    totalBudgetUsdc: null,
    spentUsdc: 0,
    spentTodayUsdc: 0,
    spentDay: today,
    house: false,
    createdAt: new Date().toISOString(),
    ...overrides,
  }
}

export function baseCreative(
  overrides: Partial<Creative> & Pick<Creative, 'id' | 'campaignId'>,
): Creative {
  return {
    placement: 'sidebar',
    title: 'Hi',
    href: '/x',
    weight: 1,
    active: true,
    ...overrides,
  }
}

export function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg)
}

export function approxEq(a: number, b: number, eps = 1e-9): boolean {
  return Math.abs(a - b) <= eps
}
