/**
 * One-time personal_sign challenges for minting wallet sessions.
 * Stored in shared state. TTL 10 min; single use.
 */
import { randomBytes } from 'node:crypto'
import { verifyMessage } from 'viem'
import { getSharedStateStore } from './shared-state.js'
import { siteConfig } from './site.js'

const CHALLENGE_TTL_MS = 10 * 60 * 1000

export type AuthChallenge = {
  address: string
  nonce: string
  message: string
  issuedAt: string
  expiresAt: number
}

export function normalizeWalletAddress(
  raw: string | undefined | null,
): string | null {
  if (!raw) return null
  const a = raw.trim().toLowerCase()
  if (!/^0x[a-f0-9]{40}$/.test(a)) return null
  return a
}

/** Fixed multi-line message for personal_sign. */
export function buildAuthMessage(args: {
  address: string
  nonce: string
  issuedAt: string
}): string {
  const site = siteConfig()
  const address = args.address.toLowerCase()
  // The site is part of what gets signed, so another page cannot reuse it.
  return [
    `${site.name} auth`,
    `Site: ${site.url}`,
    `Address: ${address}`,
    `Nonce: ${args.nonce}`,
    `Issued At: ${args.issuedAt}`,
  ].join('\n')
}

function newNonce(): string {
  return randomBytes(16).toString('hex')
}

/**
 * Issue a challenge for `address`. Previous nonces for the same address
 * remain valid until TTL/use (client uses the latest).
 */
export async function createAuthChallenge(addressRaw: string): Promise<{
  nonce: string
  message: string
  expiresAt: string
}> {
  const address = normalizeWalletAddress(addressRaw)
  if (!address) throw new Error('valid address required')
  const issuedAt = new Date().toISOString()
  const nonce = newNonce()
  const expiresAt = Date.now() + CHALLENGE_TTL_MS
  const message = buildAuthMessage({ address, nonce, issuedAt })
  await getSharedStateStore().putChallenge({ address, nonce, message, issuedAt, expiresAt })
  return { nonce, message, expiresAt: new Date(expiresAt).toISOString() }
}

function resolveNonce(args: {
  nonce?: string
  message?: string
}): string | null {
  let nonce = args.nonce?.trim()
  if (!nonce && args.message) {
    const m = /^Nonce:\s*(\S+)\s*$/m.exec(args.message)
    if (m) nonce = m[1]
  }
  return nonce || null
}

/**
 * Look up challenge from nonce and/or full message without consuming.
 * Returns the stored message that must be verified, or null if unknown/expired.
 */
export async function peekAuthChallenge(args: {
  address: string
  nonce?: string
  message?: string
}): Promise<{ address: string; message: string; nonce: string } | null> {
  const address = normalizeWalletAddress(args.address)
  const nonce = resolveNonce(args)
  if (!address || !nonce) return null
  const row = await getSharedStateStore().getChallenge(nonce)
  if (!row || row.expiresAt <= Date.now() || row.address !== address) return null
  if (args.message && args.message !== row.message) return null
  return { address: row.address, message: row.message, nonce: row.nonce }
}

/** One-time consume after successful signature verify. */
export function consumeAuthChallenge(nonce: string): Promise<boolean> {
  return getSharedStateStore().consumeChallenge(nonce, Date.now())
}

/** Verify personal_sign over the challenge message (viem). */
export async function verifyAuthSignature(args: {
  address: string
  message: string
  signature: string
}): Promise<boolean> {
  const address = normalizeWalletAddress(args.address)
  if (!address) return false
  const signature = args.signature?.trim()
  if (!signature || !args.message) return false
  try {
    return await verifyMessage({
      address: address as `0x${string}`,
      message: args.message,
      signature: signature as `0x${string}`,
    })
  } catch {
    return false
  }
}
