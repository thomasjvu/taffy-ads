import { useCallback, useEffect, useState } from 'react'
import { api } from '../api'
import { IconLabel } from '../icons'
import { friendlyError } from '../stripe-fx'

type Mine = Awaited<ReturnType<typeof api.publisherMe>>['publishers']

export function PublisherPage() {
  const [mine, setMine] = useState<Mine>([])
  const [appId, setAppId] = useState('')
  const [name, setName] = useState('')
  const [origin, setOrigin] = useState('https://')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const reload = useCallback(async () => {
    setMine((await api.publisherMe()).publishers)
  }, [])

  useEffect(() => {
    void reload().catch((e) => setError(friendlyError(e, 'Could not load')))
  }, [reload])

  async function apply() {
    setBusy(true)
    setError(null)
    try {
      await api.publisherApply({
        appId: appId.trim().toLowerCase(),
        name: name.trim(),
        origins: [origin.trim().replace(/\/$/, '')],
      })
      await reload()
    } catch (e) {
      setError(friendlyError(e, 'Could not apply'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="console">
      <header className="console-head">
        <div>
          <h1 className="console-title">Earn</h1>
          <p className="muted">Show ads on your site and get paid in USDC.</p>
        </div>
      </header>
      {error && (
        <div className="console-toast is-error" role="alert">
          {error}
        </div>
      )}

      {mine.map((p) => (
        <div className="card console-card" key={p.appId}>
          <h2>
            {p.name} <span className="muted">({p.appId})</span>
          </h2>
          <p className="muted">
            {p.status === 'approved'
              ? 'Approved'
              : p.status === 'pending'
                ? 'Waiting for approval'
                : 'Suspended'}
            {' · '}your share {p.revShareBps / 100}% · payable ${p.payableUsdc.toFixed(2)}
          </p>
          {p.status === 'approved' && (
            <pre>
              <code>{`<script src="${window.location.origin}/api/ads/v1/embed.js" async></script>
<taffy-ad app-id="${p.appId}" placement="sidebar"></taffy-ad>`}</code>
            </pre>
          )}
          <p className="muted">
            Earnings are held for a fraud review before payout. Paid:{' '}
            ${p.payouts.reduce((sum, x) => sum + x.amountUsdc, 0).toFixed(2)}
          </p>
        </div>
      ))}

      <div className="card console-card">
        <h2>
          <IconLabel name="plus" size={16}>
            Add a site
          </IconLabel>
        </h2>
        <p className="muted">Payouts go to the wallet you are signed in with.</p>
        <div className="console-form">
          <label>
            App id
            <input value={appId} onChange={(e) => setAppId(e.target.value)} placeholder="my-site" />
          </label>
          <label>
            Name
            <input value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <label>
            Origin
            <input value={origin} onChange={(e) => setOrigin(e.target.value)} />
          </label>
        </div>
        <button
          type="button"
          className="btn btn-primary"
          style={{ marginTop: 14 }}
          disabled={busy || !appId || !name}
          onClick={() => void apply()}
        >
          Apply
        </button>
      </div>
    </div>
  )
}
