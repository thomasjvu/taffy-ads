/** Early-access form, shown from the home page in a modal. */
import { useEffect, useId, useState } from 'react'
import { api } from '../api'
import { Icon, IconLabel } from '../icons'
import { site } from '../site'

function WaitlistForm({ onDone }: { onDone?: () => void }) {
  const [role, setRole] = useState<'publisher' | 'purchaser'>('purchaser')
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [project, setProject] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setDone(null)
    setBusy(true)
    try {
      const res = await api.joinWaitlist({
        role,
        email,
        name: name || undefined,
        project: project || undefined,
        note: note || undefined,
      })
      setDone(res.message)
      if (res.created) {
        setEmail('')
        setName('')
        setProject('')
        setNote('')
      }
      onDone?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong')
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="hb-waitlist" onSubmit={(e) => void submit(e)}>
      <div className="hb-tabs hb-waitlist-tabs" role="tablist">
        <button
          type="button"
          className={role === 'purchaser' ? 'hb-tab is-on' : 'hb-tab'}
          onClick={() => setRole('purchaser')}
        >
          <IconLabel name="megaphone-a" size={14}>
            Buy ads
          </IconLabel>
        </button>
        <button
          type="button"
          className={role === 'publisher' ? 'hb-tab is-on' : 'hb-tab'}
          onClick={() => setRole('publisher')}
        >
          <IconLabel name="globe" size={14}>
            Publish ads
          </IconLabel>
        </button>
      </div>
      <p className="muted hb-waitlist-hint">
        {role === 'purchaser'
          ? `For brands and creators who want inventory on ${site().name} apps.`
          : 'For apps that want to host inventory on the network.'}
      </p>
      <div className="hb-waitlist-fields">
        <label>
          Email
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@studio.com"
            autoComplete="email"
          />
        </label>
        <label>
          Name
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Optional"
            autoComplete="name"
          />
        </label>
        <label>
          {role === 'publisher' ? 'App / site' : 'Brand / project'}
          <input
            value={project}
            onChange={(e) => setProject(e.target.value)}
            placeholder="Optional"
          />
        </label>
        <label>
          Note
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Optional"
          />
        </label>
      </div>
      {error && <p className="error">{error}</p>}
      {done && <p className="hb-waitlist-ok">{done}</p>}
      <button
        type="submit"
        className="hb-btn hb-btn-fill"
        disabled={busy || !email.trim()}
      >
        <IconLabel name={busy ? 'reload' : 'email'} size={15}>
          {busy ? 'Sending…' : 'Join waitlist'}
        </IconLabel>
      </button>
    </form>
  )
}

export function WaitlistModal({
  open,
  onClose,
}: {
  open: boolean
  onClose: () => void
}) {
  const titleId = useId()

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = prev
    }
  }, [open, onClose])

  if (!open) return null

  return (
    <div
      className="hb-modal-root"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        className="hb-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className="hb-modal-head">
          <h2 id={titleId} className="hb-modal-title">
            Join waitlist
          </h2>
          <button
            type="button"
            className="hb-modal-close"
            onClick={onClose}
            aria-label="Close"
          >
            <Icon name="multiply" size={16} />
          </button>
        </div>
        <p className="hb-modal-lead">
          Early access — whether you run an app or want to buy inventory.
        </p>
        <WaitlistForm />
      </div>
    </div>
  )
}
