/**
 * Operator settings, fetched from the server before the app renders, so one
 * build works for any network.
 */
export type Site = {
  name: string
  url: string
  tagline: string
  accent: string
  logoUrl: string
  reownProjectId: string
  paymentNetwork: 'base' | 'base-sepolia'
  apps: { id: string; color: string }[]
}

let current: Site | null = null

export async function loadSite(): Promise<void> {
  const res = await fetch('/api/site')
  if (!res.ok) throw new Error(`Could not load site settings (${res.status})`)
  current = (await res.json()) as Site
  document.title = current.name
  document.documentElement.style.setProperty('--acid', current.accent)
}

export function site(): Site {
  if (!current) throw new Error('site settings are not loaded yet')
  return current
}
