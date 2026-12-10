/**
 * Seed house (unpaid) inventory for every publisher appId: one "advertise here"
 * unit per placement, so an unsold slot sells itself. Nothing here is billed.
 */
import type { Campaign, Creative } from 'taffy-ads/core'
import type { AdsStore } from 'taffy-ads/store'
import { siteConfig } from './site.js'

function capitalize(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1)
}

/** `ADS_APP_ORIGINS=app=https://site.example,app=https://www.site.example` */
export function appOrigins(): Record<string, string[]> {
  const origins: Record<string, string[]> = {}
  for (const part of (process.env.ADS_APP_ORIGINS ?? '').split(',')) {
    const [id, origin] = part.split('=').map((s) => s.trim())
    if (id && origin) {
      ;(origins[id.toLowerCase()] ??= []).push(origin.replace(/\/$/, ''))
    }
  }
  return origins
}

export async function seedHouseForPublishers(
  store: AdsStore,
  publisherAppIds: string[],
): Promise<void> {
  const now = new Date().toISOString()
  const day = now.slice(0, 10)
  const site = siteConfig()
  const href = `${site.url}/advertiser`

  for (const appId of publisherAppIds) {
    const campId = `house_${appId}`
    const campaigns: Campaign[] = [
      {
        id: campId,
        advertiserWallet: 'house',
        name: `House — ${capitalize(appId)}`,
        status: 'active',
        appIds: [appId],
        placements: ['sidebar', 'native_feed', 'llm_thinking'],
        bidType: 'cpm',
        bidUsdc: 0,
        dailyBudgetUsdc: null,
        totalBudgetUsdc: null,
        spentUsdc: 0,
        spentTodayUsdc: 0,
        spentDay: day,
        house: true,
        createdAt: now,
      },
    ]

    const unit = (
      placement: Creative['placement'],
      suffix: string,
      extra: Partial<Creative> = {},
    ): Creative => ({
      id: `house_${appId}_${suffix}`,
      campaignId: campId,
      placement,
      title: 'Advertise here',
      body: `Reach this app's visitors through ${site.name}.`,
      href,
      weight: 1,
      active: true,
      ...extra,
    })

    await store.seedHouseIfEmpty(appId, campaigns, [
      unit('sidebar', 'sidebar'),
      unit('native_feed', 'feed'),
      unit('llm_thinking', 'thinking', {
        thinkingText: `Advertise here with ${site.name}.`,
      }),
    ])
  }
}
