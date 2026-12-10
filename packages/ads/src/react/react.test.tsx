/**
 * React SDK SSR & rendering characterization tests.
 * Run: node --import tsx packages/ads/src/react/react.test.tsx
 */
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import {
  AdSlot,
  TaffyProvider,
  ThinkingAd,
  type ServePayload,
} from 'taffy-ads/react'

const sampleAd: ServePayload = {
  campaignId: 'camp_1',
  house: false,
  impressionId: 'imp_123',
  creative: {
    id: 'cr_1',
    campaignId: 'camp_1',
    placement: 'sidebar',
    title: 'Try Taffy SDK',
    body: 'Drop-in ad slots for modern apps.',
    href: 'https://example.com/taffy',
    weight: 1,
    active: true,
  },
}

// 1. AdSlot renders initialAd SSR with sponsored rel & no host-app styling leakage
const stripHtml = renderToStaticMarkup(
  <TaffyProvider appId="acme" baseUrl="https://ads.example.com/api/ads">
    <AdSlot placement="sidebar" variant="strip" initialAd={sampleAd} />
  </TaffyProvider>,
)
assert.equal(stripHtml.includes('Try Taffy SDK'), true)
assert.equal(stripHtml.includes('rel="sponsored noopener noreferrer"'), true)
assert.equal(stripHtml.includes('target="_blank"'), true)
assert.equal(stripHtml.includes('taffy-slot--strip'), true)
assert.equal(stripHtml.includes('rounded-'), false)
assert.equal(stripHtml.includes('/affiliate'), false)
console.log('ok  AdSlot SSR strip renders initialAd cleanly')

// 2. AdSlot with no creative renders explicit fallback (never hardcoded /affiliate)
const emptyHtml = renderToStaticMarkup(
  <TaffyProvider appId="acme" baseUrl="/api/ads">
    <AdSlot
      placement="sidebar"
      variant="strip"
      initialAd={null}
      loading={<span>Loading slot</span>}
      fallback={<span>Custom fallback</span>}
    />
  </TaffyProvider>,
)
assert.equal(emptyHtml.includes('Loading slot'), true)
assert.equal(emptyHtml.includes('Earn USDC'), false)
assert.equal(emptyHtml.includes('/affiliate'), false)
console.log('ok  AdSlot respects custom loading/fallback without internal leaks')

// 3. AdSlot supports headless render prop
const customHtml = renderToStaticMarkup(
  <TaffyProvider appId="acme">
    <AdSlot
      placement="sidebar"
      initialAd={sampleAd}
      render={({ creative, linkProps }) =>
        creative && linkProps ? (
          <a {...linkProps} data-custom="yes">
            {creative.title}
          </a>
        ) : null
      }
    />
  </TaffyProvider>,
)
assert.equal(customHtml.includes('data-custom="yes"'), true)
assert.equal(customHtml.includes('Try Taffy SDK'), true)
console.log('ok  AdSlot headless render prop works')

// 4. ThinkingAd renders idleFallback when active and nothing when inactive
const idleHtml = renderToStaticMarkup(
  <TaffyProvider appId="acme">
    <ThinkingAd active={true} idleFallback="Generating…" />
  </TaffyProvider>,
)
assert.equal(idleHtml.includes('Generating…'), true)

const hiddenHtml = renderToStaticMarkup(
  <TaffyProvider appId="acme">
    <ThinkingAd active={false} />
  </TaffyProvider>,
)
assert.equal(hiddenHtml, '')
console.log('ok  ThinkingAd handles active/inactive states')

console.log('\nreact SDK tests OK (4)')
