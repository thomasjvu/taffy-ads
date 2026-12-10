import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { createAppKit } from '@reown/appkit/react'
import { WagmiAdapter } from '@reown/appkit-adapter-wagmi'
import {
  WagmiProvider,
  useAccount,
  useDisconnect,
  useSignMessage,
} from 'wagmi'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { api, setApiWallet } from './api'
import { paymentChain } from './chain'
import { site } from './site'

const projectId = site().reownProjectId || 'set-REOWN_PROJECT_ID'

const networks = [paymentChain] as [typeof paymentChain]

const wagmiAdapter = new WagmiAdapter({
  networks: [...networks],
  projectId,
})

createAppKit({
  adapters: [wagmiAdapter],
  networks,
  defaultNetwork: paymentChain,
  projectId,
  metadata: {
    name: site().name,
    description: site().tagline,
    url:
      typeof window !== 'undefined'
        ? window.location.origin
        : 'https://ads.local',
    icons: [],
  },
  features: {
    analytics: false,
    email: false,
    socials: false,
  },
})

const queryClient = new QueryClient()

type AuthState = {
  address: string | undefined
  /** True when wallet is connected and server session was minted (or me ok). */
  serverAuthed: boolean
  isAdmin: boolean
  /** Last auth error (e.g. user rejected signature). */
  authError: string | null
  logout: () => Promise<void>
  refresh: () => Promise<void>
}

const AuthCtx = createContext<AuthState | null>(null)

function isUserRejectError(err: unknown): boolean {
  const msg =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
        ? err
        : String(err ?? '')
  const lower = msg.toLowerCase()
  return (
    lower.includes('user rejected') ||
    lower.includes('user denied') ||
    lower.includes('rejected the request') ||
    lower.includes('request rejected') ||
    (err as { code?: number })?.code === 4001
  )
}

function AuthInner({ children }: { children: ReactNode }) {
  const { address, isConnected } = useAccount()
  const { disconnect } = useDisconnect()
  const { signMessageAsync } = useSignMessage()
  const [serverAuthed, setServerAuthed] = useState(false)
  const [isAdmin, setIsAdmin] = useState(false)
  const [authError, setAuthError] = useState<string | null>(null)
  const signingRef = useRef(false)

  const refresh = useCallback(async () => {
    if (!address || !isConnected) {
      setApiWallet(null)
      setServerAuthed(false)
      setIsAdmin(false)
      setAuthError(null)
      return
    }
    if (signingRef.current) return

    setApiWallet(address)
    try {
      // Prefer existing session cookie
      const me = await api.me()
      if (
        me.user?.address &&
        me.user.address.toLowerCase() === address.toLowerCase()
      ) {
        setServerAuthed(true)
        setIsAdmin(Boolean(me.isAdmin))
        setAuthError(null)
        return
      }

      // Challenge → personal_sign → session
      signingRef.current = true
      setAuthError(null)
      const challenge = await api.challenge(address)
      let signature: string
      try {
        signature = await signMessageAsync({ message: challenge.message })
      } catch (err) {
        if (isUserRejectError(err)) {
          setServerAuthed(false)
          setIsAdmin(false)
          setAuthError('Signature rejected — connect again to sign in')
          return
        }
        throw err
      }
      const session = await api.session({
        address,
        signature,
        nonce: challenge.nonce,
        message: challenge.message,
      })
      setServerAuthed(true)
      setIsAdmin(Boolean(session.isAdmin))
      setAuthError(null)
    } catch (err) {
      setServerAuthed(false)
      setIsAdmin(false)
      setAuthError(
        err instanceof Error ? err.message : 'Failed to establish session',
      )
    } finally {
      signingRef.current = false
    }
  }, [address, isConnected, signMessageAsync])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const logout = useCallback(async () => {
    try {
      await api.logout()
    } catch {
      /* ignore */
    }
    setApiWallet(null)
    setServerAuthed(false)
    setIsAdmin(false)
    setAuthError(null)
    disconnect()
  }, [disconnect])

  const value = useMemo(
    () => ({
      address,
      serverAuthed: Boolean(isConnected && address && serverAuthed),
      isAdmin,
      authError,
      logout,
      refresh,
    }),
    [address, isConnected, serverAuthed, isAdmin, authError, logout, refresh],
  )

  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>
}

export function AuthProvider({ children }: { children: ReactNode }) {
  return (
    <WagmiProvider config={wagmiAdapter.wagmiConfig}>
      <QueryClientProvider client={queryClient}>
        <AuthInner>{children}</AuthInner>
      </QueryClientProvider>
    </WagmiProvider>
  )
}

export function useAuth() {
  const ctx = useContext(AuthCtx)
  if (!ctx) throw new Error('useAuth requires AuthProvider')
  return ctx
}
