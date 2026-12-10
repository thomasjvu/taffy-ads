/**
 * Web-Standard HMAC signing and verification helpers for Taffy publishers.
 * Uses Web Crypto (`crypto.subtle`) so it
 * works identically in Node 22+, Bun, Deno, Cloudflare Workers, and browsers.
 */

export const PUBLISHER_TIMESTAMP_HEADER = 'x-ads-publisher-timestamp'
export const PUBLISHER_SIGNATURE_HEADER = 'x-ads-publisher-signature'
/** Visitor IP forwarded by a signing proxy. Covered by the signature. */
export const CLIENT_IP_HEADER = 'x-taffy-client-ip'

const encoder = new TextEncoder()

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

function timingSafeEqualString(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  }
  return diff === 0
}

export async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const subtle = globalThis.crypto?.subtle
  if (!subtle) {
    throw new Error('Web Crypto API (crypto.subtle) is unavailable in this runtime')
  }
  const key = await subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const signatureBytes = new Uint8Array(
    await subtle.sign('HMAC', key, encoder.encode(message)),
  )
  return toHex(signatureBytes)
}

export type SignedPublisherHeaders = {
  timestamp: string
  signature: string
  headers: {
    'x-ads-publisher-timestamp': string
    'x-ads-publisher-signature': string
    'x-taffy-client-ip'?: string
  }
}

function signedMessage(
  timestamp: string,
  appId: string,
  placement: string,
  clientIp: string | undefined,
): string {
  const base = `${timestamp}.${appId.trim().toLowerCase()}.${placement.trim().toLowerCase()}`
  return clientIp ? `${base}.${clientIp}` : base
}

/**
 * Sign a publisher request on the server side. `placement` is the slot for
 * serve requests, or `view` / `click` when forwarding those.
 * Never expose `secret` to browser clients—sign in a server route or proxy.
 */
export async function signPublisherRequest(args: {
  secret: string
  appId: string
  placement: string
  /** Visitor IP to forward. Only honored for first-party apps. */
  clientIp?: string
  /** Unix epoch seconds (defaults to current time). */
  timestamp?: number | string
}): Promise<SignedPublisherHeaders> {
  if (!args.secret) throw new Error('publisher secret is required')
  const timestamp =
    args.timestamp !== undefined
      ? String(args.timestamp).trim()
      : Math.floor(Date.now() / 1_000).toString()
  if (!/^\d+$/.test(timestamp)) {
    throw new Error('timestamp must be unix seconds')
  }
  const clientIp = args.clientIp?.trim() || undefined
  const signature = await hmacSha256Hex(
    args.secret,
    signedMessage(timestamp, args.appId, args.placement, clientIp),
  )
  return {
    timestamp,
    signature,
    headers: {
      [PUBLISHER_TIMESTAMP_HEADER]: timestamp,
      [PUBLISHER_SIGNATURE_HEADER]: signature,
      ...(clientIp ? { [CLIENT_IP_HEADER]: clientIp } : {}),
    },
  }
}

/**
 * Verify publisher HMAC headers against the shared secret and timestamp window.
 */
export async function verifyPublisherSignature(args: {
  secret: string
  appId: string
  placement: string
  clientIp?: string
  timestamp: string | undefined
  signature: string | undefined
  /** Maximum clock skew in seconds (default 300 = 5 minutes). */
  maxSkewSeconds?: number
  nowMs?: number
}): Promise<boolean> {
  const timestamp = args.timestamp?.trim() ?? ''
  const signature = args.signature?.trim() ?? ''
  if (!args.secret || !timestamp || !signature) return false
  if (!/^\d+$/.test(timestamp)) return false
  const timestampMs = Number(timestamp) * 1_000
  const maxSkewMs = (args.maxSkewSeconds ?? 300) * 1_000
  const nowMs = args.nowMs ?? Date.now()
  if (!Number.isSafeInteger(timestampMs) || Math.abs(nowMs - timestampMs) > maxSkewMs) {
    return false
  }
  const expected = await hmacSha256Hex(
    args.secret,
    signedMessage(timestamp, args.appId, args.placement, args.clientIp?.trim() || undefined),
  )
  return timingSafeEqualString(signature, expected)
}
