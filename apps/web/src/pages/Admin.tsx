import { useCallback, useEffect, useState } from 'react'
import { api, getApiAdminSecret, setApiAdminSecret } from '../api'
import { AdminQueues } from './AdminQueues'
import { useAuth } from '../auth'
import { Icon, IconLabel } from '../icons'

export function AdminPage() {
  const { refresh } = useAuth()
  const [data, setData] = useState<Awaited<
    ReturnType<typeof api.adminOverview>
  > | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [adjustWallet, setAdjustWallet] = useState('')
  const [adjustDelta, setAdjustDelta] = useState('10')
  const [adminSecret, setAdminSecret] = useState(getApiAdminSecret)
  const [busy, setBusy] = useState(false)
  const [waitlist, setWaitlist] = useState<
    Awaited<ReturnType<typeof api.adminWaitlist>> | null
  >(null)
  const [wlFilter, setWlFilter] = useState<'all' | 'publisher' | 'purchaser'>(
    'all',
  )

  const reload = useCallback(async () => {
    setData(await api.adminOverview())
    const role = wlFilter === 'all' ? undefined : wlFilter
    setWaitlist(await api.adminWaitlist(role))
  }, [wlFilter])

  useEffect(() => {
    void reload().catch((e) =>
      setError(e instanceof Error ? e.message : 'admin load failed'),
    )
  }, [reload])

  function applySecret() {
    setApiAdminSecret(adminSecret.trim() || null)
    void refresh()
    void reload().catch((e) =>
      setError(e instanceof Error ? e.message : 'admin load failed'),
    )
  }

  async function pause(id: string) {
    setBusy(true)
    try {
      await api.adminPatchCampaign(id, 'paused')
      await reload()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'pause failed')
    } finally {
      setBusy(false)
    }
  }

  async function seed() {
    setBusy(true)
    try {
      await api.adminSeedHouse()
      await reload()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'seed failed')
    } finally {
      setBusy(false)
    }
  }

  async function adjust() {
    setBusy(true)
    try {
      await api.adminAdjust(adjustWallet.trim(), Number(adjustDelta))
      await reload()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'adjust failed')
    } finally {
      setBusy(false)
    }
  }

  if (!data) {
    return (
      <div className="card">
        {error ? <p className="error">{error}</p> : <p className="muted">Loading…</p>}
      </div>
    )
  }

  return (
    <div className="console">
      <header className="console-head">
        <div>
          <h1 className="console-title">
            <Icon name="security-shield" size={22} />
            Admin
          </h1>
          <p className="muted">Network ops and waitlist</p>
        </div>
      </header>
      {error && (
        <div className="console-toast is-error" role="alert">
          <Icon name="exclamation-triangle" size={15} />
          {error}
        </div>
      )}

      <div className="card console-card">
        <h2>
          <IconLabel name="key" size={16}>
            Ops secret
          </IconLabel>
        </h2>
        <p className="muted">
          Production admin uses <code>ADMIN_SECRET</code> (not SIWE). Paste it
          here for this browser session.
        </p>
        <label>
          ADMIN_SECRET
          <input
            type="password"
            value={adminSecret}
            onChange={(e) => setAdminSecret(e.target.value)}
            autoComplete="off"
          />
        </label>
        <button type="button" className="btn" onClick={applySecret}>
          <IconLabel name="check" size={15}>
            Apply secret
          </IconLabel>
        </button>
      </div>

      <AdminQueues />

      <div className="card console-card">
        <h2>
          <IconLabel name="globe" size={16}>
            Network
          </IconLabel>
        </h2>
        <p className="muted">
          Publishers: {data.publishers.join(', ')}
        </p>
        <p className="muted">
          Treasury: {data.treasury ?? '—'} · min CPM ${data.minCpmUsdc} · CPC $
          {data.minCpcUsdc}
        </p>
        <p>
          Advertisers {data.counts.advertisers} · Campaigns{' '}
          {data.counts.campaigns} ({data.counts.activeCampaigns} active) · House{' '}
          {data.counts.houseCampaigns}
          {typeof data.counts.waitlist === 'number' && (
            <>
              {' '}
              · Waitlist {data.counts.waitlist} (
              {data.counts.waitlistPurchasers ?? 0} buy /{' '}
              {data.counts.waitlistPublishers ?? 0} publish)
            </>
          )}
        </p>
        <button
          type="button"
          className="btn"
          disabled={busy}
          onClick={() => void seed()}
        >
          <IconLabel name="reload" size={15}>
            Re-seed house (empty apps only)
          </IconLabel>
        </button>
      </div>

      <div className="card console-card">
        <h2>
          <IconLabel name="dollar" size={16}>
            Adjust advertiser balance
          </IconLabel>
        </h2>
        <label>
          Wallet
          <input
            value={adjustWallet}
            onChange={(e) => setAdjustWallet(e.target.value)}
            placeholder="0x…"
          />
        </label>
        <label>
          Delta USD (+ credit / − debit)
          <input
            value={adjustDelta}
            onChange={(e) => setAdjustDelta(e.target.value)}
          />
        </label>
        <button
          type="button"
          className="btn btn-primary"
          disabled={busy}
          onClick={() => void adjust()}
        >
          <IconLabel name="check" size={15}>
            Apply
          </IconLabel>
        </button>
      </div>

      <div className="card console-card">
        <h2>
          <IconLabel name="email" size={16}>
            Waitlist
          </IconLabel>
        </h2>
        <div className="row" style={{ marginBottom: 12 }}>
          {(['all', 'purchaser', 'publisher'] as const).map((f) => (
            <button
              key={f}
              type="button"
              className={wlFilter === f ? 'btn btn-primary' : 'btn'}
              onClick={() => setWlFilter(f)}
            >
              {f === 'all' ? 'All' : f === 'purchaser' ? 'Buy ads' : 'Publish'}
            </button>
          ))}
        </div>
        {waitlist ? (
          <table>
            <thead>
              <tr>
                <th>Role</th>
                <th>Email</th>
                <th>Name</th>
                <th>Project</th>
                <th>When</th>
              </tr>
            </thead>
            <tbody>
              {waitlist.entries.map((e) => (
                <tr key={e.id}>
                  <td>{e.role}</td>
                  <td>{e.email}</td>
                  <td>{e.name ?? '—'}</td>
                  <td>{e.project ?? '—'}</td>
                  <td>{e.createdAt.slice(0, 10)}</td>
                </tr>
              ))}
              {!waitlist.entries.length && (
                <tr>
                  <td colSpan={5} className="muted">
                    No entries yet
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        ) : (
          <p className="muted">Load with admin access…</p>
        )}
      </div>

      <div className="card console-card">
        <h2>
          <IconLabel name="users" size={16}>
            Advertisers
          </IconLabel>
        </h2>
        <table>
          <thead>
            <tr>
              <th>Wallet</th>
              <th>Balance</th>
            </tr>
          </thead>
          <tbody>
            {data.advertisers.map((a) => (
              <tr key={a.wallet}>
                <td>
                  <code>{a.wallet.slice(0, 10)}…</code>
                </td>
                <td>${a.balanceUsdc.toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="card console-card">
        <h2>
          <IconLabel name="megaphone-a" size={16}>
            Campaigns
          </IconLabel>
        </h2>
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Wallet</th>
              <th>Status</th>
              <th>House</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {data.campaigns.map((c) => (
              <tr key={String(c.id)}>
                <td>{String(c.name)}</td>
                <td>
                  <code>{String(c.advertiserWallet).slice(0, 10)}…</code>
                </td>
                <td>{String(c.status)}</td>
                <td>{c.house ? 'yes' : 'no'}</td>
                <td>
                  {!c.house && c.status === 'active' && (
                    <button
                      type="button"
                      className="btn"
                      disabled={busy}
                      onClick={() => void pause(String(c.id))}
                    >
                      <IconLabel name="pause" size={14}>
                        Pause
                      </IconLabel>
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
