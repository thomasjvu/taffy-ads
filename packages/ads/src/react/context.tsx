import { createContext, useContext, useMemo, type ReactNode } from 'react'

export type TaffyConfig = {
  /** Default publisher appId for all descendant ad slots and hooks. */
  appId?: string
  /** Base URL for the ads API (default `/api/ads`). */
  baseUrl?: string
  /** Optional extra headers (e.g. for custom proxies). Never put publisher secrets in browser code. */
  headers?: Record<string, string>
  /** Optional custom fetch implementation. */
  fetchImpl?: typeof fetch
  /** Optional credentials override (`'omit'` for absolute URLs, `'include'` for relative by default). */
  credentials?: RequestCredentials
}

const TaffyContext = createContext<TaffyConfig>({})

export type TaffyProviderProps = TaffyConfig & {
  children: ReactNode
}

/**
 * Configure Taffy once at the root of your React tree so every `<AdSlot>`,
 * `<ThinkingAd>`, and hook inherits `appId` and `baseUrl`.
 */
export function TaffyProvider({
  appId,
  baseUrl,
  headers,
  fetchImpl,
  credentials,
  children,
}: TaffyProviderProps) {
  const value = useMemo<TaffyConfig>(
    () => ({ appId, baseUrl, headers, fetchImpl, credentials }),
    [appId, baseUrl, headers, fetchImpl, credentials],
  )
  return <TaffyContext.Provider value={value}>{children}</TaffyContext.Provider>
}

export function useTaffyConfig(): TaffyConfig {
  return useContext(TaffyContext)
}
