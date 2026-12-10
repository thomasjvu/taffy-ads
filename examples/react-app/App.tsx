/**
 * Minimal React integration example using `taffy-ads/react`.
 */
import { useState } from 'react'
import {
  AdSlot,
  TaffyProvider,
  ThinkingAd,
  useAd,
} from 'taffy-ads/react'
import 'taffy-ads/react/styles.css'

function CustomFeedCard() {
  const { creative, linkProps, status } = useAd({ placement: 'native_feed' })
  if (status === 'loading') return <div className="skeleton" />
  if (!creative || !linkProps) return null

  return (
    <a {...linkProps} className="my-custom-card">
      <small>Sponsored</small>
      <h3>{creative.title}</h3>
      {creative.body && <p>{creative.body}</p>}
    </a>
  )
}

export function App() {
  const [thinking, setThinking] = useState(false)

  return (
    <TaffyProvider appId="my-app" baseUrl="/api/taffy">
      <aside>
        {/* Drop-in styled strip with explicit fallback */}
        <AdSlot
          placement="sidebar"
          variant="strip"
          fallback={null}
          onImpression={(ad) => console.log('Served:', ad.impressionId)}
        />
      </aside>

      <main>
        {/* Full custom markup using the headless hook */}
        <CustomFeedCard />

        {/* Sponsored line shown only while an LLM response is streaming */}
        <button type="button" onClick={() => setThinking((v) => !v)}>
          Toggle thinking
        </button>
        <ThinkingAd active={thinking} idleFallback="Thinking…" />
      </main>
    </TaffyProvider>
  )
}
