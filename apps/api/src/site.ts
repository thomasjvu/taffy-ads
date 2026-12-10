/**
 * Everything that makes a deployment yours, read from the environment at run
 * time. The console, legal pages, agent documents and API all use it, so one
 * build serves any operator.
 */
import { paymentNetwork } from './chain.js'

function setting(name: string, fallback: string): string {
  return process.env[name]?.trim() || fallback
}

export function siteConfig() {
  const name = setting('NETWORK_NAME', 'Taffy')
  const url = setting('PUBLIC_SITE_URL', 'http://127.0.0.1:5174').replace(/\/+$/, '')
  return {
    name,
    url,
    tagline: setting('BRAND_TAGLINE', 'Ads for apps, sites and AI agents. Funded in USDC.'),
    accent: setting('BRAND_ACCENT', '#c8ff00'),
    logoUrl: setting('BRAND_LOGO_URL', '/logo.png'),
    /** Legal entity named in the terms and privacy policy. */
    operator: setting('OPERATOR_NAME', `the operator of ${name}`),
    contactEmail: process.env.CONTACT_EMAIL?.trim() || '',
  }
}

export type SiteConfig = ReturnType<typeof siteConfig>

const APP_COLORS = ['#c8ff00', '#3b82f6', '#ff4da6', '#ffb020', '#22d3ee']

/** What the browser console needs before it can start. Nothing here is secret. */
export function consoleConfig(appIds: string[]) {
  return {
    ...siteConfig(),
    reownProjectId: process.env.REOWN_PROJECT_ID?.trim() || '',
    paymentNetwork: paymentNetwork().chain.id === 8453 ? 'base' : 'base-sepolia',
    apps: appIds.map((id, i) => ({ id, color: APP_COLORS[i % APP_COLORS.length]! })),
  }
}

/** Fill `{{siteName}}`-style tokens. `escape` matches the file being written. */
export function fillTemplate(
  text: string,
  escape: (value: string) => string = (value) => value,
): string {
  const site = siteConfig()
  const values: Record<string, string> = {
    siteName: site.name,
    siteUrl: site.url,
    tagline: site.tagline,
    operator: site.operator,
    contact: site.contactEmail || `the contact published at ${site.url}`,
  }
  return text.replace(/\{\{(\w+)\}\}/g, (token, key: string) =>
    key in values ? escape(values[key]!) : token,
  )
}
