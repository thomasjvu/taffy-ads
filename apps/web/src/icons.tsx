import { Icon as IconifyIcon } from '@iconify/react'
import type { CSSProperties, ReactNode } from 'react'

/** Mage Icons via Iconify — https://icon-sets.iconify.design/mage/ */
export type MageIcon = string

/**
 * Bases that have a `-fill` counterpart in Mage.
 * Brand marks and a few line-only icons are intentionally omitted.
 */
const FILLABLE = new Set([
  'dashboard',
  'dashboard-2',
  'dashboard-3',
  'dashboard-4',
  'dashboard-bar',
  'dollar',
  'megaphone-a',
  'megaphone-b',
  'image',
  'security-shield',
  'settings',
  'home',
  'home-2',
  'home-3',
  'home-4',
  'check-circle',
  'copy',
  'pause',
  'play',
  'rocket',
  'users',
  'email',
  'stars-a',
  'stars-b',
  'stars-c',
  'chart',
  'chart-b',
  'credit-card',
  'coin-a',
  'coin-b',
  'globe',
  'briefcase',
  'edit',
  'edit-pen',
  'note',
  'note-text',
  'filter',
  'trash',
  'information-circle',
  'exclamation-triangle',
  'zap',
  'layout-grid',
  'layout-left',
  'layout-right',
  'key',
  'star',
  'bookmark',
  'share',
  'clock',
  'flag',
  'shield-check',
  'lock',
  'heart',
  'eye',
  'camera',
  'box',
  'stack',
  'book',
  'user',
  'user-circle',
  'shopping-cart',
  'shopping-bag',
  'bag-a',
  'bag-b',
  'plus-circle',
  'plus-square',
  'multiply-circle',
  'multiply-square',
  'arrow-left-circle',
  'arrow-right-circle',
  'caret-left',
  'caret-right',
  'bolt',
  'broadcast',
  'notification-bell',
])

/**
 * Outline-only icons → nearest filled form.
 * Brands (twitter, discord, …) stay as-is — Mage has no fill marks for them.
 */
const FILL_ALIASES: Record<string, string> = {
  plus: 'plus-circle-fill',
  check: 'check-circle-fill',
  multiply: 'multiply-circle-fill',
  x: 'multiply-circle-fill',
  // denser social marks when Mage only ships one weight
  instagram: 'instagram-circle',
  threads: 'threads-square',
  tiktok: 'tiktok-circle',
}

/** Resolve to filled Mage icon when a fill variant exists. */
export function resolveMageIcon(name: string): string {
  let raw = name.startsWith('mage:') ? name.slice(5) : name
  if (FILL_ALIASES[raw]) return `mage:${FILL_ALIASES[raw]}`
  if (raw.endsWith('-fill')) return `mage:${raw}`
  if (FILLABLE.has(raw)) return `mage:${raw}-fill`
  return `mage:${raw}`
}

type IconProps = {
  /** Mage icon name (with or without `mage:` / `-fill`) */
  name: MageIcon
  size?: number | string
  className?: string
  style?: CSSProperties
  /** Accessible label; omit for decorative icons */
  label?: string
  /** Force outline / skip fill resolution */
  outline?: boolean
}

export function Icon({
  name,
  size = 18,
  className,
  style,
  label,
  outline = false,
}: IconProps) {
  const icon = outline
    ? name.startsWith('mage:')
      ? name
      : `mage:${name}`
    : resolveMageIcon(name)
  return (
    <IconifyIcon
      icon={icon}
      width={size}
      height={size}
      className={className ? `mi ${className}` : 'mi'}
      style={style}
      aria-hidden={label ? undefined : true}
      role={label ? 'img' : undefined}
      aria-label={label}
    />
  )
}

/** Inline icon + label for buttons / nav */
export function IconLabel({
  name,
  children,
  size = 16,
  className,
  outline,
}: {
  name: MageIcon
  children: ReactNode
  size?: number
  className?: string
  outline?: boolean
}) {
  return (
    <span className={className ? `mi-label ${className}` : 'mi-label'}>
      <Icon name={name} size={size} outline={outline} />
      <span>{children}</span>
    </span>
  )
}
