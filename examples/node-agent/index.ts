/**
 * Programmatic advertiser / publisher example.
 * Run with: npx tsx examples/node-agent/index.ts
 */
import {
  createTaffyClient,
  signPublisherRequest,
} from 'taffy-ads'

const client = createTaffyClient({
  baseUrl: process.env.ADS_API_BASE ?? 'http://127.0.0.1:3040/api/ads',
  appId: 'my-app',
  apiKey: process.env.ADS_API_KEY,
  publisherSecret: process.env.TAFFY_PUBLISHER_SECRET,
})

async function main() {
  // 1. Discover network config & capabilities
  const caps = await client.agent.capabilities()
  console.log('Network:', caps.name, 'Placements:', caps.placements)

  // 2. Serve an ad (automatically HMAC-signed if publisherSecret is set)
  const served = await client.ads.serve({ placement: 'sidebar' })
  if (served.creative) {
    console.log('Creative:', served.creative.title, 'Impression:', served.impressionId)
  }

  // 3. Manual signing helper (for custom HTTP stacks)
  const signed = await signPublisherRequest({
    secret: 'demo-publisher-secret-16chars',
    appId: 'my-app',
    placement: 'sidebar',
  })
  console.log('Signed headers:', signed.headers)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
