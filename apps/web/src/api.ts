import {
  createTaffyClient,
  type CampaignStatus,
  type CreateCampaignInput,
  type CreateCreativeInput,
  type UpdateCampaignInput,
  type WaitlistEntryInput,
} from 'taffy-ads'
import { createAdminClient } from 'taffy-ads/client/admin'

const ADMIN_SECRET_KEY = 'ads_admin_secret'

let walletAddress: string | null = null
let adminSecret: string | null =
  (typeof sessionStorage !== 'undefined' && sessionStorage.getItem(ADMIN_SECRET_KEY)) || null

export function setApiWallet(address: string | null) {
  walletAddress = address ? address.toLowerCase() : null
}

export function setApiAdminSecret(secret: string | null) {
  adminSecret = secret
  if (typeof sessionStorage !== 'undefined') {
    if (secret) sessionStorage.setItem(ADMIN_SECRET_KEY, secret)
    else sessionStorage.removeItem(ADMIN_SECRET_KEY)
  }
}

export const taffy = createTaffyClient({
  baseUrl: '/api/ads',
  credentials: 'include',
  headers: () => {
    const h: Record<string, string> = {}
    if (walletAddress) h['x-wallet-address'] = walletAddress
    if (adminSecret) h['x-admin-secret'] = adminSecret
    return h
  },
})

const admin = createAdminClient(taffy)

export function getApiAdminSecret(): string {
  return adminSecret ?? ''
}

export const api = {
  health: async () => {
    const res = await fetch('/api/health', { credentials: 'include' })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      throw new Error(
        (data as { error?: string }).error ?? `Request failed (${res.status})`,
      )
    }
    return data as { ok: boolean; service: string }
  },
  me: () => taffy.auth.me(),
  challenge: (address: string) => taffy.auth.challenge(address),
  session: (body: {
    address: string
    signature: string
    nonce?: string
    message?: string
  }) => taffy.auth.createSession(body),
  logout: () => taffy.auth.logout(),
  paymentConfig: () => taffy.payments.config(),
  createOrder: (amountUsdc: number) => taffy.payments.createOrder(amountUsdc),
  confirmOrder: (orderId: string, txHash: string) =>
    taffy.payments.confirmOrder(orderId, txHash),
  publisherMe: () => taffy.publishers.me(),
  publisherApply: (input: { appId: string; name: string; origins: string[] }) =>
    taffy.publishers.apply(input),
  advertiserMe: () => taffy.advertiser.me(),
  createCampaign: (body: CreateCampaignInput) =>
    taffy.advertiser.createCampaign(body),
  patchCampaign: (id: string, body: UpdateCampaignInput) =>
    taffy.advertiser.updateCampaign(id, body),
  createCreative: (body: CreateCreativeInput) =>
    taffy.advertiser.createCreative(body),
  listCreatives: () => taffy.advertiser.listCreatives(),
  networkConfig: () => taffy.ads.config(),
  joinWaitlist: (body: WaitlistEntryInput) => taffy.waitlist.join(body),
  adminOverview: () => admin.overview(),
  adminWaitlist: (role?: 'publisher' | 'purchaser') => admin.waitlist(role),
  adminPatchCampaign: (id: string, status: CampaignStatus) =>
    admin.patchCampaign(id, status),
  adminSeedHouse: () => admin.seedHouse(),
  adminAdjust: (wallet: string, deltaUsdc: number) =>
    admin.adjustAdvertiser(wallet, deltaUsdc),
}

/** Review queue and publisher operations. */
export const adminApi = admin
