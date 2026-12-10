/**
 * Server settings from the environment, checked once at boot so an unsafe
 * deployment stops before it listens.
 */
import { createHmac, randomBytes } from 'node:crypto'
import path from 'node:path'
import type { AdNetworkConfig } from 'taffy-ads/core'
import { resolveStoreAdapter } from 'taffy-ads/store'
import { appOrigins } from './seed-house.js'

const DEV_ORIGINS = 'http://localhost:5173,http://127.0.0.1:5173,http://localhost:5174,http://127.0.0.1:5174'

function csv(value: string | undefined): string[] {
  return (value ?? '').split(',').map((s) => s.trim()).filter(Boolean)
}

function positive(name: string, fallback: number): number {
  const value = Number(process.env[name] ?? fallback)
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`${name} must be a finite positive number`)
  }
  return value
}

function isExactOrigin(value: string): boolean {
  try {
    const url = new URL(value)
    return (
      (url.protocol === 'http:' || url.protocol === 'https:') &&
      url.origin === value &&
      !url.username &&
      !url.password
    )
  } catch {
    return false
  }
}

function publisherSecrets(appIds: string[]): Record<string, string> {
  const raw = process.env.ADS_PUBLISHER_SECRETS_JSON?.trim()
  if (!raw) return {}
  const invalid = new Error('ADS_PUBLISHER_SECRETS_JSON must be a JSON object')
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw invalid
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw invalid
  const secrets: Record<string, string> = {}
  for (const [appId, value] of Object.entries(parsed)) {
    if (!appIds.includes(appId.toLowerCase())) {
      throw new Error(`ADS_PUBLISHER_SECRETS_JSON contains unknown app id: ${appId}`)
    }
    if (typeof value !== 'string' || value.trim().length < 16) {
      throw new Error(`ADS_PUBLISHER_SECRETS_JSON secret for ${appId} must be at least 16 characters`)
    }
    secrets[appId.toLowerCase()] = value.trim()
  }
  return secrets
}

/** The app list, publisher trust settings and price floors the SDK router runs on. */
function adNetworkConfig(isProd: boolean): AdNetworkConfig {
  const configured = [
    ...new Set(
      csv(process.env.ADS_PUBLISHER_APP_IDS ?? process.env.ADS_DEFAULT_APP_ID ?? 'demo').map(
        (id) => id.toLowerCase(),
      ),
    ),
  ]
  const publisherAppIds = configured.length ? configured : ['demo']
  const defaultAppId = (process.env.ADS_DEFAULT_APP_ID ?? publisherAppIds[0]!).toLowerCase()
  if (!publisherAppIds.includes(defaultAppId)) {
    throw new Error(`ADS_DEFAULT_APP_ID must be one of ADS_PUBLISHER_APP_IDS: ${defaultAppId}`)
  }

  const secrets = publisherSecrets(publisherAppIds)
  const origins = appOrigins()
  const signatureRequired = process.env.ADS_REQUIRE_PUBLISHER_SIGNATURE === '1'
  if (signatureRequired) {
    const missing = publisherAppIds.filter((appId) => !secrets[appId])
    if (missing.length) {
      throw new Error(`Publisher signatures are required; missing secrets for: ${missing.join(', ')}`)
    }
  }
  if (isProd) {
    // Every app must be locked to something, or anyone could serve as it.
    const open = publisherAppIds.filter((appId) => !secrets[appId] && !origins[appId]?.length)
    if (open.length) {
      throw new Error(`Set ADS_APP_ORIGINS or ADS_PUBLISHER_SECRETS_JSON for: ${open.join(', ')}`)
    }
  }

  return {
    defaultAppId,
    publisherAppIds,
    minCpmUsdc: positive('ADS_MIN_CPM_USDC', 0.5),
    minCpcUsdc: positive('ADS_MIN_CPC_USDC', 0.01),
    publisherSecrets: secrets,
    publisherOrigins: origins,
    publisherSignatureRequired: signatureRequired,
    // "1"/"true", or the number of proxies in front of this server.
    trustProxy: /^(true|[1-9])$/i.test(process.env.TRUST_PROXY?.trim() ?? ''),
    // Visitor hashes must survive restarts, or the daily caps reset with them.
    visitorSecret:
      process.env.ADS_VISITOR_SECRET?.trim() ||
      (process.env.ADMIN_SECRET
        ? createHmac('sha256', process.env.ADMIN_SECRET).update('visitor').digest('hex')
        : randomBytes(32).toString('hex')),
  }
}

export function loadConfig(root: string) {
  const isProd = process.env.NODE_ENV === 'production'

  const port = Number(process.env.PORT ?? 3040)
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error('PORT must be an integer from 1 to 65535')
  }
  if (isProd && (process.env.ADMIN_SECRET ?? '').length < 16) {
    throw new Error('ADMIN_SECRET must be set and at least 16 characters when NODE_ENV=production')
  }

  const corsOrigins = csv(process.env.CORS_ORIGINS ?? (isProd ? '' : DEV_ORIGINS))
  if (isProd && (!corsOrigins.length || corsOrigins.some((origin) => !isExactOrigin(origin)))) {
    throw new Error('CORS_ORIGINS must contain exact non-wildcard origins in production')
  }

  const retention = Number(process.env.ADS_EVENT_RETENTION_DAYS ?? 90)
  const dataDir = process.env.DATA_DIR ?? path.join(root, 'data')

  return {
    isProd,
    port,
    host: process.env.HOST ?? '127.0.0.1',
    dataDir,
    sqlitePath: process.env.SQLITE_PATH || path.join(dataDir, 'ads.sqlite'),
    storeAdapter: resolveStoreAdapter(process.env.STORE_ADAPTER),
    eventRetentionDays:
      Number.isInteger(retention) && retention >= 1 && retention <= 3_650 ? retention : 90,
    corsOrigins,
    ads: adNetworkConfig(isProd),
  }
}

export type ServerConfig = ReturnType<typeof loadConfig>
