import {
  createContext,
  useCallback,
  useContext,
  useRef,
  useState,
  type ReactNode,
} from 'react'

/** idle | flash — flash only speeds stripes (same color). */
export type StripeMood = 'idle' | 'flash'

type StripeFx = {
  mood: StripeMood
  /** Speeds hazard stripes. Mood arg kept for call-site compatibility. */
  flash: (mood?: 'success' | 'error', ms?: number) => void
}

const Ctx = createContext<StripeFx | null>(null)

export function StripeFxProvider({ children }: { children: ReactNode }) {
  const [mood, setMood] = useState<StripeMood>('idle')
  const timer = useRef<number | null>(null)

  const flash = useCallback((_mood?: 'success' | 'error', ms = 1400) => {
    if (timer.current) window.clearTimeout(timer.current)
    // double-rAF so removing/re-adding is-flash restarts CSS animations
    setMood('idle')
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        setMood('flash')
        timer.current = window.setTimeout(() => {
          setMood('idle')
          timer.current = null
        }, ms)
      })
    })
  }, [])

  return (
    <Ctx.Provider value={{ mood, flash }}>{children}</Ctx.Provider>
  )
}

export function useStripeFx() {
  const ctx = useContext(Ctx)
  if (!ctx) throw new Error('useStripeFx requires StripeFxProvider')
  return ctx
}

/** Friendly short messages for console UI */
export function friendlyError(err: unknown, fallback = 'Something went wrong'): string {
  const raw = err instanceof Error ? err.message : String(err ?? '')
  const m = raw.toLowerCase()
  if (!raw.trim()) return fallback
  if (m.includes('user rejected') || m.includes('denied') || m.includes('rejected')) {
    return 'Payment cancelled'
  }
  if (m.includes('treasury')) return 'Payments not set up yet'
  if (m.includes('already claimed')) return 'Already claimed'
  if (m.includes('waiting for confirmations')) return 'Still confirming — try again soon'
  if (m.includes('no usdc') || m.includes('transfer')) {
    return 'Payment not found on-chain'
  }
  if (m.includes('auth required') || m.includes('connect')) return 'Connect your wallet'
  if (m.includes('invalid tx')) return 'Invalid transaction'
  if (m.includes('network') || m.includes('fetch')) return 'Network error — retry'
  if (raw.length > 72) return fallback
  return raw
}
