/**
 * Paid creatives run only after review. On approval the image is copied here,
 * so advertisers cannot swap it later or log the IPs of people who see it.
 */
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { Creative } from 'taffy-ads/core'
import { guardedOutboundFetch } from './outbound-url.js'

export const MAX_IMAGE_BYTES = 1_000_000
const MEDIA_NAME = /^[a-f0-9]{64}\.(png|jpg|gif|webp)$/
const TYPES = {
  png: 'image/png',
  jpg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
} as const

/** Fingerprint of what a reviewer sees, so approval cannot cover later edits. */
export function creativeRevision(c: Creative): string {
  return createHash('sha256')
    .update(JSON.stringify([c.title, c.body, c.href, c.imageUrl, c.thinkingText, c.placement]))
    .digest('hex')
    .slice(0, 16)
}

/** Decide the type from the bytes, never from what the server claims. SVG is refused. */
function sniff(b: Buffer): keyof typeof TYPES | null {
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return 'png'
  }
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg'
  const head = b.subarray(0, 12).toString('latin1')
  if (head.startsWith('GIF87a') || head.startsWith('GIF89a')) return 'gif'
  if (head.startsWith('RIFF') && head.endsWith('WEBP')) return 'webp'
  return null
}

export type ImageFetch = (url: string) => Promise<Response>

const defaultFetch: ImageFetch = (url) =>
  guardedOutboundFetch(url, { signal: AbortSignal.timeout(10_000) })

/** Download an image into `mediaDir` and return the path it is served from. */
export async function hostImage(
  url: string,
  mediaDir: string,
  fetchImage: ImageFetch = defaultFetch,
): Promise<string> {
  const response = await fetchImage(url)
  if (!response.ok || !response.body) throw new Error(`image returned HTTP ${response.status}`)
  const chunks: Uint8Array[] = []
  let size = 0
  for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.length
    if (size > MAX_IMAGE_BYTES) throw new Error('image is larger than 1 MB')
    chunks.push(chunk)
  }
  const bytes = Buffer.concat(chunks)
  const type = sniff(bytes)
  if (!type) throw new Error('image must be PNG, JPEG, GIF or WebP')
  const name = `${createHash('sha256').update(bytes).digest('hex')}.${type}`
  fs.mkdirSync(mediaDir, { recursive: true })
  fs.writeFileSync(path.join(mediaDir, name), bytes)
  return `/v1/media/${name}`
}

export function readImage(name: string, mediaDir: string) {
  const match = MEDIA_NAME.exec(name)
  if (!match) return null
  const file = path.join(mediaDir, name)
  if (!fs.existsSync(file)) return null
  return { bytes: fs.readFileSync(file), type: TYPES[match[1] as keyof typeof TYPES] }
}
