import { useState } from 'react'
import { IconLabel } from '../../icons'
import type { useTopUp } from '../../topup'

type TopUp = ReturnType<typeof useTopUp>
type Credit = { creditedUsdc: number; balanceUsdc: number } | null

export function Fund({
  busy,
  treasury,
  presets,
  minTop,
  pay,
  confirm,
  pending,
  fund,
}: {
  busy: boolean
  treasury: string | null
  presets: number[]
  minTop: number
  pay: TopUp['topUp']
  confirm: TopUp['confirm']
  pending: TopUp['pending']
  fund: (run: () => Promise<Credit>) => Promise<void>
}) {
  const [customAmount, setCustomAmount] = useState('25')
  return (
        <div className="card console-card">
          <h2>
            <IconLabel name="credit-card" size={16}>
              Add funds
            </IconLabel>
          </h2>
          <p className="muted">USDC on Base. Minimum ${minTop}.</p>
          <div className="row" style={{ marginTop: 12 }}>
            {presets.map((p) => (
              <button
                key={p}
                type="button"
                className="btn btn-money"
                disabled={busy || !treasury}
                onClick={() => void fund(() => pay(p))}
              >
                <IconLabel name="plus" size={14}>
                  ${p}
                </IconLabel>
              </button>
            ))}
          </div>
          <label>
            Other amount
            <input
              inputMode="decimal"
              value={customAmount}
              onChange={(e) => setCustomAmount(e.target.value)}
            />
          </label>
          <button
            type="button"
            className="btn"
            style={{ marginTop: 12 }}
            disabled={busy || !treasury || !(Number(customAmount) >= minTop)}
            onClick={() => void fund(() => pay(Number(customAmount)))}
          >
            <IconLabel name="dollar" size={15}>
              Pay
            </IconLabel>
          </button>
          {pending && (
            <>
              <div className="console-divider" />
              <p className="muted">
                A payment is waiting to be credited: <code>{pending.txHash.slice(0, 18)}…</code>
              </p>
              <button
                type="button"
                className="btn"
                disabled={busy}
                onClick={() => void fund(() => confirm(pending))}
              >
                <IconLabel name="reload" size={15}>
                  Check again
                </IconLabel>
              </button>
            </>
          )}
        </div>
  )
}
