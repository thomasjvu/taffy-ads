/**
 * Next.js App Router publisher proxy:
 * Place at `app/api/taffy/[...path]/route.ts`.
 *
 * Signs requests with your server-only `TAFFY_PUBLISHER_SECRET` so browser
 * `<AdSlot baseUrl="/api/taffy" />` is first-party.
 */
import { createTaffyProxyHandler } from 'taffy-ads/server'

const handler = createTaffyProxyHandler({
  upstreamBaseUrl: process.env.TAFFY_API_URL ?? 'https://ads.example.com/api/ads',
  appId: process.env.TAFFY_APP_ID ?? 'my-app',
  publisherSecret: process.env.TAFFY_PUBLISHER_SECRET!,
  // Use what your host sets itself (here: a reverse proxy that overwrites
  // X-Real-IP). A header the visitor controls would let them dodge the caps.
  getClientIp: (request) => request.headers.get('x-real-ip') ?? undefined,
  basePath: '/api/taffy',
})

export const GET = handler
export const POST = handler
