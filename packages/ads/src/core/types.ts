/** Multi-app ad network types — every event tagged with appId */

export const BUILTIN_PLACEMENTS = [
  'sidebar',
  'native_feed',
  'llm_thinking',
] as const

export type BuiltinPlacement = (typeof BUILTIN_PLACEMENTS)[number]

/**
 * Built-in placements (`sidebar`, `native_feed`, `llm_thinking`) plus any
 * custom slug configured by an operator or publisher app.
 */
export type AdPlacement = BuiltinPlacement | (string & {})

/** Map legacy placement names → canonical network IDs */
export const LEGACY_PLACEMENT_MAP: Record<string, BuiltinPlacement> = {
  sidebar_strip: 'sidebar',
  discover_card: 'native_feed',
  chat_banner: 'llm_thinking',
  sidebar: 'sidebar',
  native_feed: 'native_feed',
  llm_thinking: 'llm_thinking',
}

const VALID_PLACEMENT_SLUG = /^[a-z0-9][a-z0-9_-]{0,63}$/

/**
 * Normalize a placement id. Legacy aliases map to canonical built-in ids.
 * When `allowed` is provided, unknown placements fall back to the first allowed
 * placement (or `native_feed`). Without `allowed`, valid custom slugs
 * (`^[a-z0-9][a-z0-9_-]{0,63}$`) are preserved, while invalid/empty values fall
 * back to `native_feed`.
 */
export function normalizePlacement(
  raw: string,
  allowed?: readonly string[],
): AdPlacement {
  const trimmed = raw.trim()
  const lower = trimmed.toLowerCase()
  const mapped = LEGACY_PLACEMENT_MAP[trimmed] ?? LEGACY_PLACEMENT_MAP[lower]
  const candidate = mapped ?? (VALID_PLACEMENT_SLUG.test(lower) ? lower : null)

  if (allowed && allowed.length > 0) {
    const allowedLower = allowed.map((p) => p.trim().toLowerCase())
    if (candidate && allowedLower.includes(candidate)) {
      return candidate
    }
    return allowedLower[0] ?? 'native_feed'
  }

  return candidate ?? 'native_feed'
}

export type CampaignStatus = 'draft' | 'active' | 'paused' | 'ended'
export type BidType = 'cpm' | 'cpc'

export interface AdNetworkConfig {
  /** Default publisher app when not specified */
  defaultAppId: string
  /** Allowed publisher app ids */
  publisherAppIds: string[]
  minCpmUsdc: number
  minCpcUsdc: number
  /**
   * Optional allowed placement IDs. Defaults to `BUILTIN_PLACEMENTS`.
   * Pass custom IDs to allow app-specific placements beyond the 3 built-ins.
   */
  placements?: string[]
  /** Server-only HMAC secrets keyed by publisher app id. */
  publisherSecrets?: Record<string, string>
  /** Web origins allowed to serve ads for each app id from the browser. */
  publisherOrigins?: Record<string, string[]>
  /** Reject every unsigned serve request, even from an allowed origin. */
  publisherSignatureRequired?: boolean
  /**
   * Explicitly control reverse-proxy header trust for client IPs.
   * When omitted, falls back to `process.env.TRUST_PROXY`.
   */
  trustProxy?: boolean
  /** Secret for hashing visitor IPs. Random per process when omitted. */
  visitorSecret?: string
  /** Time between serve and a billable view (default 1000 ms). */
  minViewMs?: number
  /** Time between serve and a billable click (default 1000 ms). */
  minClickMs?: number
  /** Paid views one visitor can cost one campaign per day (default 5). */
  viewsPerVisitorPerDay?: number
  /** Paid clicks one visitor can cost one campaign per day (default 1). */
  clicksPerVisitorPerDay?: number
}

export interface Advertiser {
  wallet: string
  balanceUsdc: number
  createdAt: string
}

export interface Campaign {
  id: string
  advertiserWallet: string
  name: string
  status: CampaignStatus
  appIds: string[]
  placements: AdPlacement[]
  bidType: BidType
  bidUsdc: number
  dailyBudgetUsdc: number | null
  totalBudgetUsdc: number | null
  spentUsdc: number
  spentTodayUsdc: number
  spentDay: string
  house: boolean
  startAt?: string
  endAt?: string
  createdAt: string
}

export type ReviewStatus = 'pending' | 'approved' | 'rejected'

export interface Creative {
  id: string
  campaignId: string
  placement: AdPlacement
  title: string
  body?: string
  imageUrl?: string
  href: string
  /** Short line for llm_thinking placement */
  thinkingText?: string
  weight: number
  active: boolean
  /** Unset means approved. Pending and rejected creatives never serve. */
  reviewStatus?: ReviewStatus
}

export interface ImpressionEvent {
  id: string
  appId: string
  placement: AdPlacement
  campaignId: string
  creativeId: string
  at: string
  visitorKey?: string
  billedUsdc: number
  /** Set once the ad was seen. Only viewed impressions bill and count. */
  viewedAt?: string
  /** Set once the impression was consumed by a click. */
  clickedAt?: string
}

export type PublisherStatus = 'pending' | 'approved' | 'suspended'

/** A third-party site that earns a share of what its ad slots bill. */
export interface Publisher {
  appId: string
  name: string
  /** Wallet that receives payouts. */
  wallet: string
  status: PublisherStatus
  /** Publisher share in basis points (7000 = 70%). */
  revShareBps: number
  /** Web origins the publisher serves ads from. */
  origins: string[]
  createdAt: string
}

export type EarningStatus = 'open' | 'reversed' | 'paid'

/** One publisher's billing for one campaign on one UTC day. */
export interface EarningsRow {
  appId: string
  campaignId: string
  day: string
  grossUsdc: number
  shareUsdc: number
  status: EarningStatus
  payoutRef?: string
}

export interface Payout {
  /** Transaction hash (or other unique reference) of the money sent. */
  ref: string
  appId: string
  wallet: string
  amountUsdc: number
  throughDay: string
  at: string
}

export interface ClickEvent {
  id: string
  appId: string
  placement: AdPlacement
  campaignId: string
  creativeId: string
  at: string
  visitorKey?: string
  billedUsdc: number
}

export interface ServePayload {
  creative: Creative
  campaignId: string
  house: boolean
  impressionId: string
}

export type ServeResponse =
  | ServePayload
  | { creative: null; rateLimited?: boolean; error?: string }

export interface ClickRequest {
  creativeId?: string
  appId?: string
  placement?: AdPlacement
  impressionId: string
}

export interface ClickResponse {
  ok: boolean
  href: string
  billedUsdc: number
}

export interface NetworkConfigResponse {
  defaultAppId: string
  publisherAppIds: string[]
  placements: AdPlacement[]
  minCpmUsdc: number
  minCpcUsdc: number
  publisherSignatureRequired?: boolean
}

export interface StatsResponse {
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
}

export interface AdvertiserMeResponse {
  advertiser: {
    wallet: string
    balanceUsdc: number
    createdAt: string | null
  }
  campaigns: Campaign[]
  stats: StatsResponse
}

export interface CreateCampaignInput {
  name: string
  status?: CampaignStatus
  appIds: string[]
  placements: AdPlacement[]
  bidType: BidType
  bidUsdc: number
  dailyBudgetUsdc?: number | null
  totalBudgetUsdc?: number | null
}

export type UpdateCampaignInput = Partial<CreateCampaignInput>

export interface CreateCreativeInput {
  campaignId: string
  placement: AdPlacement
  title: string
  body?: string
  href: string
  imageUrl?: string
  thinkingText?: string
  weight?: number
  active?: boolean
}

export type UpdateCreativeInput = Partial<Omit<CreateCreativeInput, 'campaignId'>>

export type ApiKeyScope = 'advertiser' | 'publisher' | 'read'

export interface ApiKeyRecord {
  id: string
  prefix: string
  wallet: string
  scope: ApiKeyScope
  createdAt: string
  revokedAt?: string
}

export interface AuthChallengeResponse {
  nonce: string
  message: string
  expiresAt: string
}

export interface AuthUserSummary {
  address: string
  chainId: number
  scope?: ApiKeyScope
}

export interface AuthSessionResponse {
  user: AuthUserSummary
  isAdmin: boolean
  auth?: string
}

export interface AuthMeResponse {
  user: AuthUserSummary | null
  isAdmin: boolean
  auth?: string
}

export interface PaymentAssetMeta {
  network: string
  asset: string
  metadata: { name: string; symbol: string; decimals: number }
}

export interface PaymentConfigResponse {
  adapter?: string
  treasury: string | null
  chainId: number
  chainName?: string
  usdc: string
  symbol?: string
  network: string
  minTopUpUsdc: number
  presetsUsdc: number[]
  paymentAsset?: PaymentAssetMeta | null
}

/** Terms of one top-up. Send exactly `amountAtomic` from `payer` to `treasury`. */
export interface PaymentOrder {
  orderId: string
  chainId: number
  tokenAddress: string
  treasury: string
  payer: string
  amountAtomic: string
  amountUsdc: number
  expiresAt: string
}

export type PaymentConfirmResponse =
  | { status: 'pending' }
  | { status: 'completed'; creditedUsdc: number; balanceUsdc: number }

export interface X402TopUpResponse {
  status: number
  paymentRequired: string | null
  data: Record<string, unknown>
}

export interface WaitlistEntryInput {
  role: 'publisher' | 'purchaser'
  email: string
  name?: string
  project?: string
  note?: string
  wallet?: string
}

export interface WaitlistResponse {
  ok: boolean
  created: boolean
  id: string
  message: string
}

export interface AdminOverviewResponse {
  publishers: string[]
  minCpmUsdc: number
  minCpcUsdc: number
  treasury: string | null
  chainId?: number
  settlementAdapter?: string
  counts: {
    advertisers: number
    campaigns: number
    creatives: number
    activeCampaigns: number
    houseCampaigns: number
    waitlist: number
    waitlistPublishers: number
    waitlistPurchasers: number
  }
  advertisers: Advertiser[]
  campaigns: Campaign[]
  stats: StatsResponse
}
