/** Operator queues: creatives waiting for review, and publishers. */
import { useCallback, useEffect, useState } from 'react'
import { adminApi } from '../api'
import { IconLabel } from '../icons'

type Queue = Awaited<ReturnType<typeof adminApi.pendingCreatives>>['creatives']
type Publishers = Awaited<ReturnType<typeof adminApi.publishers>>['publishers']

export function AdminQueues() {
  const [queue, setQueue] = useState<Queue>([])
  const [publishers, setPublishers] = useState<Publishers>([])
  const [refs, setRefs] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const reload = useCallback(async () => {
    setQueue((await adminApi.pendingCreatives()).creatives)
    setPublishers((await adminApi.publishers()).publishers)
  }, [])

  const run = useCallback(
    async (action: () => Promise<unknown>) => {
      setBusy(true)
      setError(null)
      try {
        await action()
        await reload()
      } catch (e) {
        setError(e instanceof Error ? e.message : 'failed')
      } finally {
        setBusy(false)
      }
    },
    [reload],
  )

  useEffect(() => {
    void run(async () => {})
  }, [run])

  return (
    <>
      {error && (
        <div className="console-toast is-error" role="alert">
          {error}
        </div>
      )}
      <div className="card console-card">
        <h2>
          <IconLabel name="image" size={16}>
            Waiting for review ({queue.length})
          </IconLabel>
        </h2>
        {queue.map((cr) => (
          <div key={cr.id} style={{ marginBottom: 14 }}>
            <strong>{cr.title}</strong>
            <p className="muted">{cr.body ?? cr.thinkingText}</p>
            {/* Shown as text: loading it here would tell the advertiser your IP. */}
            <p>
              <code>{cr.href}</code>
              {cr.imageUrl && (
                <>
                  <br />
                  <code>{cr.imageUrl}</code>
                </>
              )}
            </p>
            <div className="row">
              {(['approved', 'rejected'] as const).map((decision) => (
                <button
                  key={decision}
                  type="button"
                  className="btn"
                  disabled={busy}
                  onClick={() =>
                    void run(() => adminApi.reviewCreative(cr.id, decision, cr.revision))
                  }
                >
                  {decision === 'approved' ? 'Approve' : 'Reject'}
                </button>
              ))}
            </div>
          </div>
        ))}
        {!queue.length && <p className="muted">Nothing to review</p>}
      </div>

      <div className="card console-card">
        <h2>
          <IconLabel name="users" size={16}>
            Publishers
          </IconLabel>
        </h2>
        {publishers.map((p) => (
          <div key={p.appId} style={{ marginBottom: 14 }}>
            <strong>
              {p.name} ({p.appId})
            </strong>
            <p className="muted">
              {p.status} · {p.origins.join(', ')} · payable ${p.payableUsdc.toFixed(2)} to{' '}
              <code>{p.wallet}</code>
            </p>
            <div className="row">
              <button
                type="button"
                className="btn"
                disabled={busy}
                onClick={() =>
                  void run(() =>
                    adminApi.setPublisher(p.appId, {
                      status: p.status === 'approved' ? 'suspended' : 'approved',
                      // Approve the sites on screen, not a later edit.
                      origins: p.origins,
                    }),
                  )
                }
              >
                {p.status === 'approved' ? 'Suspend' : 'Approve'}
              </button>
              {p.payableUsdc > 0 && (
                <>
                  <input
                    placeholder="payout tx hash"
                    value={refs[p.appId] ?? ''}
                    onChange={(e) => setRefs({ ...refs, [p.appId]: e.target.value })}
                  />
                  <button
                    type="button"
                    className="btn"
                    disabled={busy || !refs[p.appId]}
                    onClick={() =>
                      void run(() =>
                        adminApi.recordPayout(p.appId, {
                          throughDay: p.payableThroughDay,
                          ref: refs[p.appId]!.trim(),
                        }),
                      )
                    }
                  >
                    Mark paid
                  </button>
                </>
              )}
            </div>
          </div>
        ))}
        {!publishers.length && <p className="muted">No applications yet</p>}
      </div>
    </>
  )
}
