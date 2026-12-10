/**
 * Zero-dependency in-memory AdsStore for local quickstarts, serverless demos,
 * and unit tests. Preserves the exact micro-USDC billing and atomicity
 * semantics of the SQLite adapter.
 */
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
import {
  chargeFailure,
  guardImpression,
  minimumCharge,
  priceOf,
  publisherShare,
  type ChargeFailure,
} from './rules.js'
import type { AdsStore, EventResult } from './types.js'
import {
  addMoney,
  assertPastDay,
  budgetOk,
  moneyAtLeast,
  normalizeLimit,
  round6,
  subtractMoney,
  today,
} from './sql-shared.js'

function cloneCampaign(c: Campaign): Campaign {
  const d = today()
  const spentTodayUsdc = c.spentDay === d ? round6(c.spentTodayUsdc) : 0
  return {
    ...c,
    appIds: [...c.appIds],
    placements: [...c.placements],
    bidUsdc: round6(c.bidUsdc),
    dailyBudgetUsdc: c.dailyBudgetUsdc == null ? null : round6(c.dailyBudgetUsdc),
    totalBudgetUsdc: c.totalBudgetUsdc == null ? null : round6(c.totalBudgetUsdc),
    spentUsdc: round6(c.spentUsdc),
    spentTodayUsdc,
    spentDay: d,
  }
}

export function createMemoryAdsStore(): AdsStore {
  const advertisers = new Map<string, Advertiser>()
  const campaigns = new Map<string, Campaign>()
  const creatives = new Map<string, Creative>()
  const impressions = new Map<string, ImpressionEvent>()
  const clicks = new Map<string, ClickEvent>()
  const claimedTopups = new Map<
    string,
    { txHash: string; wallet: string; amountUsd: number; at: string }
  >()

  const publishers = new Map<string, Publisher>()
  const earnings = new Map<string, EarningsRow>()
  const payouts = new Map<string, Payout>()
  const clickVisitors = new Map<string, string>()

  const copyPublisher = (p: Publisher): Publisher => ({ ...p, origins: [...p.origins] })

  function getAdv(wallet: string): Advertiser | null {
    const found = advertisers.get(wallet.toLowerCase())
    return found ? { ...found } : null
  }

  function upsertAdv(wallet: string): Advertiser {
    const key = wallet.toLowerCase()
    const existing = advertisers.get(key)
    if (existing) return { ...existing }
    const created: Advertiser = {
      wallet: key,
      balanceUsdc: 0,
      createdAt: new Date().toISOString(),
    }
    advertisers.set(key, created)
    return { ...created }
  }

  /** Debit the advertiser and accrue the publisher share. */
  function charge(campaignId: string, appId: string, amount: number): ChargeFailure | null {
    const raw = campaigns.get(campaignId)!
    const camp = cloneCampaign(raw)
    const adv = advertisers.get(raw.advertiserWallet.toLowerCase())
    const failure = chargeFailure(camp, adv?.balanceUsdc, amount)
    if (failure || !adv) return failure ?? 'insufficient'
    adv.balanceUsdc = subtractMoney(adv.balanceUsdc, amount)
    raw.spentUsdc = addMoney(camp.spentUsdc, amount)
    raw.spentTodayUsdc = addMoney(camp.spentTodayUsdc, amount)
    raw.spentDay = today()
    const publisher = publishers.get(appId.toLowerCase())
    if (publisher?.status === 'approved') {
      const day = today()
      const key = `${publisher.appId}|${campaignId}|${day}`
      const row = earnings.get(key) ?? {
        appId: publisher.appId,
        campaignId,
        day,
        grossUsdc: 0,
        shareUsdc: 0,
        status: 'open' as const,
      }
      row.grossUsdc = addMoney(row.grossUsdc, amount)
      row.shareUsdc = addMoney(row.shareUsdc, publisherShare(amount, publisher))
      earnings.set(key, row)
    }
    return null
  }

  return {
    async getAdvertiser(wallet) {
      return getAdv(wallet)
    },

    async listAdvertisers(limit) {
      const lim = normalizeLimit(limit)
      const list = Array.from(advertisers.values())
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map((a) => ({ ...a }))
      return lim != null ? list.slice(0, lim) : list
    },

    async upsertAdvertiser(wallet) {
      return upsertAdv(wallet)
    },

    async creditAdvertiser(wallet, usdc) {
      if (!Number.isFinite(usdc) || usdc <= 0) {
        throw new Error('credit amount must be positive')
      }
      const key = wallet.toLowerCase()
      upsertAdv(key)
      const adv = advertisers.get(key)!
      adv.balanceUsdc = addMoney(adv.balanceUsdc, round6(usdc))
      return { ...adv }
    },

    async claimAndCredit({ txHash, wallet, amountUsd }) {
      if (!Number.isFinite(amountUsd) || amountUsd <= 0) {
        return { ok: false, reason: 'invalid_amount' }
      }
      const key = txHash.toLowerCase()
      if (claimedTopups.has(key)) {
        return { ok: false, reason: 'already_claimed' }
      }
      const w = wallet.toLowerCase()
      const amount = round6(amountUsd)
      upsertAdv(w)
      const adv = advertisers.get(w)!
      adv.balanceUsdc = addMoney(adv.balanceUsdc, amount)
      claimedTopups.set(key, {
        txHash: key,
        wallet: w,
        amountUsd: amount,
        at: new Date().toISOString(),
      })
      return { ok: true, advertiser: { ...adv } }
    },

    async debitAdvertiser(wallet, usdc) {
      if (!Number.isFinite(usdc) || usdc <= 0) {
        throw new Error('debit amount must be positive')
      }
      const key = wallet.toLowerCase()
      const adv = advertisers.get(key)
      const amount = round6(usdc)
      if (!adv || !moneyAtLeast(adv.balanceUsdc, amount)) {
        throw new Error('insufficient balance')
      }
      adv.balanceUsdc = subtractMoney(adv.balanceUsdc, amount)
      return { ...adv }
    },

    async isTxClaimed(txHash) {
      return claimedTopups.has(txHash.toLowerCase())
    },

    async importClaimedTopup({ txHash, wallet, amountUsd, at }) {
      const key = txHash.toLowerCase()
      if (claimedTopups.has(key)) return false
      claimedTopups.set(key, {
        txHash: key,
        wallet: wallet.toLowerCase(),
        amountUsd: round6(amountUsd),
        at: at ?? new Date().toISOString(),
      })
      return true
    },

    async listCampaigns(wallet, limit) {
      const lim = normalizeLimit(limit)
      const w = wallet?.toLowerCase()
      const list = Array.from(campaigns.values())
        .filter((c) => (!w ? true : c.advertiserWallet.toLowerCase() === w))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map(cloneCampaign)
      return lim != null ? list.slice(0, lim) : list
    },

    async getCampaign(id) {
      const found = campaigns.get(id)
      return found ? cloneCampaign(found) : null
    },

    async saveCampaign(c) {
      const existing = campaigns.get(c.id)
      if (existing) {
        // Preserve spend counters + immutable ownership/house flags (matches SQLite store)
        existing.name = c.name
        existing.status = c.status
        existing.appIds = [...c.appIds]
        existing.placements = [...c.placements]
        existing.bidType = c.bidType
        existing.bidUsdc = round6(c.bidUsdc)
        existing.dailyBudgetUsdc =
          c.dailyBudgetUsdc == null ? null : round6(c.dailyBudgetUsdc)
        existing.totalBudgetUsdc =
          c.totalBudgetUsdc == null ? null : round6(c.totalBudgetUsdc)
        existing.startAt = c.startAt
        existing.endAt = c.endAt
        return cloneCampaign(existing)
      }
      const stored: Campaign = {
        ...c,
        advertiserWallet: c.advertiserWallet.toLowerCase(),
        appIds: [...c.appIds],
        placements: [...c.placements],
        bidUsdc: round6(c.bidUsdc),
        dailyBudgetUsdc:
          c.dailyBudgetUsdc == null ? null : round6(c.dailyBudgetUsdc),
        totalBudgetUsdc:
          c.totalBudgetUsdc == null ? null : round6(c.totalBudgetUsdc),
        spentUsdc: round6(c.spentUsdc),
        spentTodayUsdc: round6(c.spentTodayUsdc),
      }
      campaigns.set(c.id, stored)
      return cloneCampaign(stored)
    },

    async listCreatives(campaignId) {
      return Array.from(creatives.values())
        .filter((cr) => (!campaignId ? true : cr.campaignId === campaignId))
        .map((cr) => ({ ...cr }))
    },

    async listCreativesForWallet(wallet) {
      const w = wallet.toLowerCase()
      const owned = new Set(
        Array.from(campaigns.values())
          .filter((c) => c.advertiserWallet.toLowerCase() === w)
          .map((c) => c.id),
      )
      return Array.from(creatives.values())
        .filter((cr) => owned.has(cr.campaignId))
        .map((cr) => ({ ...cr }))
    },

    async getCreative(id) {
      const cr = creatives.get(id)
      return cr ? { ...cr } : null
    },


    async saveCreative(c) {
      creatives.set(c.id, { ...c })
      return { ...c }
    },

    async counts() {
      let activeCampaigns = 0
      let houseCampaigns = 0
      for (const c of campaigns.values()) {
        if (c.status === 'active') activeCampaigns += 1
        if (c.house) houseCampaigns += 1
      }
      return {
        advertisers: advertisers.size,
        campaigns: campaigns.size,
        creatives: creatives.size,
        activeCampaigns,
        houseCampaigns,
      }
    },

    async listEligibleCreatives(appId, placement) {
      const appLower = appId.toLowerCase()
      const out: { creative: Creative; campaign: Campaign }[] = []
      for (const cr of creatives.values()) {
        if (!cr.active || cr.placement !== placement) continue
        const rawCamp = campaigns.get(cr.campaignId)
        if (!rawCamp) continue
        const camp = cloneCampaign(rawCamp)
        if (!budgetOk(camp)) continue
        const targetsApp =
          camp.appIds.includes('*') ||
          camp.appIds.some((id) => id.toLowerCase() === appLower)
        if (!targetsApp) continue
        if (!camp.placements.includes(placement)) continue
        if (cr.reviewStatus && cr.reviewStatus !== 'approved') continue
        if (!camp.house) {
          const adv = advertisers.get(camp.advertiserWallet.toLowerCase())
          if (!adv || !moneyAtLeast(adv.balanceUsdc, minimumCharge(camp))) continue
        }
        out.push({ creative: { ...cr }, campaign: camp })
      }
      return out
    },

    async recordImpression(ev) {
      impressions.set(ev.id, { ...ev, billedUsdc: round6(ev.billedUsdc) })
    },

    async getImpression(id) {
      const imp = impressions.get(id)
      return imp ? { ...imp } : null
    },

    async confirmView({ impressionId, ...guard }): Promise<EventResult> {
      const imp = impressions.get(impressionId)
      const failure = guardImpression(imp, guard)
      if (failure || !imp) return { ok: false, reason: failure ?? 'invalid_impression' }
      if (imp.viewedAt) return { ok: false, reason: 'duplicate' }
      const camp = campaigns.get(imp.campaignId)
      if (!camp) return { ok: false, reason: 'campaign' }
      imp.viewedAt = new Date().toISOString()
      const amount = camp.status === 'active' ? priceOf(camp, 'view') : 0
      if (amount <= 0) return { ok: true, billedUsdc: 0 }
      let paid = 0
      for (const other of impressions.values()) {
        if (other.visitorKey === guard.visitorKey && other.campaignId === camp.id && other.billedUsdc > 0) paid += 1
      }
      if (paid >= guard.dailyCap) return { ok: true, billedUsdc: 0, capped: true }
      const unpaid = charge(camp.id, imp.appId, amount)
      if (unpaid) return { ok: false, reason: unpaid }
      imp.billedUsdc = amount
      return { ok: true, billedUsdc: amount }
    },

    async settleClick({ impressionId, click, ...guard }): Promise<EventResult> {
      const imp = impressions.get(impressionId)
      const failure = guardImpression(imp, guard)
      if (failure || !imp) return { ok: false, reason: failure ?? 'invalid_impression' }
      if (imp.clickedAt) return { ok: false, reason: 'duplicate' }
      const camp = campaigns.get(imp.campaignId)
      if (!camp) return { ok: false, reason: 'campaign' }
      const price = camp.status === 'active' ? priceOf(camp, 'click') : 0
      let paid = 0
      for (const other of clicks.values()) {
        if (clickVisitors.get(other.id) === guard.visitorKey && other.campaignId === camp.id && other.billedUsdc > 0) paid += 1
      }
      const capped = price > 0 && paid >= guard.dailyCap
      const amount = capped ? 0 : price
      if (amount > 0) {
        const unpaid = charge(camp.id, imp.appId, amount)
        if (unpaid) return { ok: false, reason: unpaid }
      }
      const now = new Date().toISOString()
      imp.clickedAt = now
      clicks.set(click.id, {
        id: click.id,
        appId: imp.appId,
        placement: imp.placement,
        campaignId: imp.campaignId,
        creativeId: imp.creativeId,
        at: now,
        billedUsdc: amount,
      })
      clickVisitors.set(click.id, guard.visitorKey)
      return { ok: true, billedUsdc: amount, ...(capped ? { capped } : {}) }
    },

    async stats({ wallet, fromIso, toIso }) {
      const w = wallet?.toLowerCase()
      const allowedCampaignIds = w
        ? new Set(
            Array.from(campaigns.values())
              .filter((c) => c.advertiserWallet.toLowerCase() === w)
              .map((c) => c.id),
          )
        : null

      const inRange = (at: string) =>
        (!fromIso || at >= fromIso) && (!toIso || at <= toIso)

      const byApp = new Map<
        string,
        { appId: string; impressions: number; clicks: number; spendUsdc: number }
      >()
      const byPlacement = new Map<
        AdPlacement,
        { placement: AdPlacement; impressions: number; clicks: number; spendUsdc: number }
      >()
      const byCampaign = new Map<
        string,
        {
          campaignId: string
          name: string
          impressions: number
          clicks: number
          spendUsdc: number
        }
      >()

      const touch = (
        ev: { appId: string; placement: AdPlacement; campaignId: string; billedUsdc: number },
        kind: 'imp' | 'clk',
      ) => {
        const a = byApp.get(ev.appId) ?? {
          appId: ev.appId,
          impressions: 0,
          clicks: 0,
          spendUsdc: 0,
        }
        if (kind === 'imp') a.impressions += 1
        else a.clicks += 1
        a.spendUsdc = addMoney(a.spendUsdc, ev.billedUsdc)
        byApp.set(ev.appId, a)

        const p = byPlacement.get(ev.placement) ?? {
          placement: ev.placement,
          impressions: 0,
          clicks: 0,
          spendUsdc: 0,
        }
        if (kind === 'imp') p.impressions += 1
        else p.clicks += 1
        p.spendUsdc = addMoney(p.spendUsdc, ev.billedUsdc)
        byPlacement.set(ev.placement, p)

        const camp = campaigns.get(ev.campaignId)
        const cm = byCampaign.get(ev.campaignId) ?? {
          campaignId: ev.campaignId,
          name: camp?.name ?? ev.campaignId,
          impressions: 0,
          clicks: 0,
          spendUsdc: 0,
        }
        if (kind === 'imp') cm.impressions += 1
        else cm.clicks += 1
        cm.spendUsdc = addMoney(cm.spendUsdc, ev.billedUsdc)
        byCampaign.set(ev.campaignId, cm)
      }

      for (const imp of impressions.values()) {
        if (allowedCampaignIds && !allowedCampaignIds.has(imp.campaignId)) continue
        if (!imp.viewedAt || !inRange(imp.at)) continue
        touch(imp, 'imp')
      }
      for (const clk of clicks.values()) {
        if (allowedCampaignIds && !allowedCampaignIds.has(clk.campaignId)) continue
        if (!inRange(clk.at)) continue
        touch(clk, 'clk')
      }

      return {
        byApp: Array.from(byApp.values()),
        byPlacement: Array.from(byPlacement.values()),
        byCampaign: Array.from(byCampaign.values()),
      }
    },

    async getPublisher(appId) {
      const found = publishers.get(appId.toLowerCase())
      return found ? copyPublisher(found) : null
    },

    async listPublishers() {
      return [...publishers.values()].map(copyPublisher)
    },

    async savePublisher(publisher) {
      const p = copyPublisher({
        ...publisher,
        appId: publisher.appId.toLowerCase(),
        wallet: publisher.wallet.toLowerCase(),
      })
      publishers.set(p.appId, p)
      return copyPublisher(p)
    },

    async listEarnings(appId) {
      return [...earnings.values()]
        .filter((e) => e.appId === appId.toLowerCase())
        .sort((a, b) => a.day.localeCompare(b.day) || a.campaignId.localeCompare(b.campaignId))
        .map((e) => ({ ...e }))
    },

    async reverseEarnings({ appId, fromDay, throughDay }) {
      assertPastDay(throughDay)
      let reversedShareUsdc = 0
      let refundedUsdc = 0
      for (const row of earnings.values()) {
        if (row.appId !== appId.toLowerCase() || row.status !== 'open') continue
        if (row.day < fromDay || row.day > throughDay) continue
        const camp = campaigns.get(row.campaignId)
        const adv = camp ? advertisers.get(camp.advertiserWallet.toLowerCase()) : undefined
        if (camp && adv) {
          adv.balanceUsdc = addMoney(adv.balanceUsdc, row.grossUsdc)
          camp.spentUsdc = subtractMoney(camp.spentUsdc, Math.min(row.grossUsdc, camp.spentUsdc))
          refundedUsdc = addMoney(refundedUsdc, row.grossUsdc)
        }
        row.status = 'reversed'
        reversedShareUsdc = addMoney(reversedShareUsdc, row.shareUsdc)
      }
      return { reversedShareUsdc, refundedUsdc }
    },

    async recordPayout({ appId, throughDay, ref }) {
      assertPastDay(throughDay)
      const publisher = publishers.get(appId.toLowerCase())
      if (!publisher) return { ok: false, reason: 'unknown_publisher' }
      const key = ref.toLowerCase()
      if (payouts.has(key)) return { ok: false, reason: 'duplicate_ref' }
      const owed = [...earnings.values()].filter(
        (e) => e.appId === publisher.appId && e.status === 'open' && e.day <= throughDay,
      )
      const amountUsdc = owed.reduce((sum, e) => addMoney(sum, e.shareUsdc), 0)
      if (amountUsdc <= 0) return { ok: false, reason: 'nothing_owed' }
      for (const row of owed) {
        row.status = 'paid'
        row.payoutRef = key
      }
      const payout: Payout = {
        ref: key,
        appId: publisher.appId,
        wallet: publisher.wallet,
        amountUsdc,
        throughDay,
        at: new Date().toISOString(),
      }
      payouts.set(key, payout)
      return { ok: true, payout: { ...payout } }
    },

    async listPayouts(appId) {
      return [...payouts.values()].filter((p) => p.appId === appId.toLowerCase()).map((p) => ({ ...p }))
    },

    async seedHouseIfEmpty(appId, seedCampaigns, seedCreatives) {
      const appLower = appId.toLowerCase()
      const hasHouse = Array.from(campaigns.values()).some(
        (c) =>
          c.house && c.appIds.some((id) => id.toLowerCase() === appLower),
      )
      if (hasHouse) return
      for (const camp of seedCampaigns) {
        if (!campaigns.has(camp.id)) {
          campaigns.set(camp.id, cloneCampaign(camp))
        }
      }
      for (const cr of seedCreatives) {
        if (!creatives.has(cr.id)) {
          creatives.set(cr.id, { ...cr })
        }
      }
    },

    async ping() {
      return
    },

    async close() {
      return
    },

    async pruneEvents(beforeIso) {
      let removedImpressions = 0
      let removedClicks = 0
      for (const [id, imp] of impressions) {
        if (imp.at < beforeIso) {
          impressions.delete(id)
          removedImpressions += 1
        }
      }
      for (const [id, clk] of clicks) {
        if (clk.at < beforeIso) {
          clicks.delete(id)
          removedClicks += 1
        }
      }
      return { impressions: removedImpressions, clicks: removedClicks }
    },
  }
}
