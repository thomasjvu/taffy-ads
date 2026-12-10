/**
 * API keys for agent auth, stored hashed in shared state.
 * Header: `Authorization: Bearer sk_ads_…` or `x-api-key: sk_ads_…`
 */
import crypto from 'node:crypto'
import { getSharedStateStore } from './shared-state.js'

export const API_KEY_SCOPES = ['advertiser', 'publisher', 'read'] as const
export type ApiKeyScope = (typeof API_KEY_SCOPES)[number]

const SCOPE_SET: ReadonlySet<string> = new Set(API_KEY_SCOPES)

export function isValidApiKeyScope(s: unknown): s is ApiKeyScope {
  return typeof s === 'string' && SCOPE_SET.has(s)
}

export type ApiKeyRecord = {
  id: string
  /** sha256 hex of full key */
  hash: string
  prefix: string
  wallet: string
  scope: ApiKeyScope
  createdAt: string
  revokedAt?: string
}

function hashKey(raw: string) {
  return crypto.createHash('sha256').update(raw).digest('hex')
}

export async function createApiKey(args: {
  wallet: string
  scope?: string
}): Promise<{ record: ApiKeyRecord; secret: string }> {
  const scope = args.scope ?? 'advertiser'
  if (!isValidApiKeyScope(scope)) throw new Error('invalid scope')
  const secret = `sk_ads_${crypto.randomBytes(24).toString('base64url')}`
  const record: ApiKeyRecord = {
    id: `key_${crypto.randomBytes(8).toString('hex')}`,
    hash: hashKey(secret),
    prefix: secret.slice(0, 12),
    wallet: args.wallet.toLowerCase(),
    scope,
    createdAt: new Date().toISOString(),
  }
  await getSharedStateStore().putApiKey(record)
  return { record, secret }
}

export function revokeApiKey(id: string, wallet: string): Promise<boolean> {
  return getSharedStateStore().revokeApiKey(id, wallet, new Date().toISOString())
}

export async function listApiKeys(
  wallet: string,
): Promise<Omit<ApiKeyRecord, 'hash'>[]> {
  const rows = await getSharedStateStore().listApiKeys(wallet)
  return rows.map(({ hash: _hash, ...safe }) => safe)
}

export async function resolveApiKey(
  raw: string | undefined,
): Promise<{ wallet: string; scope: ApiKeyScope; id: string } | null> {
  if (!raw?.startsWith('sk_ads_')) return null
  const record = await getSharedStateStore().resolveApiKey(hashKey(raw))
  if (!record) return null
  return { wallet: record.wallet, scope: record.scope, id: record.id }
}

export function extractApiKeyFromHeaders(header: (n: string) => string | undefined) {
  const x = header('x-api-key')
  if (x) return x.trim()
  const auth = header('authorization') || header('Authorization')
  if (auth?.toLowerCase().startsWith('bearer ')) {
    return auth.slice(7).trim()
  }
  return undefined
}
