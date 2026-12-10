/** The operator's logo (BRAND_LOGO_URL). */
import { site } from './site'

type BrandLogoProps = {
  /** Visual size variant */
  variant?: 'sidebar' | 'sidebar-mini' | 'hero' | 'footer' | 'legal'
  className?: string
  /** Accessible label; empty marks it decorative */
  alt?: string
}

export function BrandLogo({ variant = 'sidebar', className = '', alt }: BrandLogoProps) {
  const { logoUrl, name } = site()
  return (
    <img
      src={logoUrl}
      alt={alt ?? name}
      className={`brand-logo brand-logo--${variant}${className ? ` ${className}` : ''}`}
      draggable={false}
      decoding="async"
    />
  )
}
