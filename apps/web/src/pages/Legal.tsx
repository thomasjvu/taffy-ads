import { Link, useLocation } from 'react-router-dom'
import { BrandLogo } from '../BrandLogo'
import { IconLabel } from '../icons'
import { Markdown } from '../components/Markdown'

const DOCS: Record<
  string,
  { title: string; file: string; blurb: string }
> = {
  terms: {
    title: 'Terms of Service',
    file: '/docs/TERMS.md',
    blurb: 'Contract for the site, console, API, and embeds.',
  },
  privacy: {
    title: 'Privacy Policy',
    file: '/docs/PRIVACY.md',
    blurb: 'How we handle wallet, campaign, and event data.',
  },
  'acceptable-use': {
    title: 'Acceptable Use',
    file: '/docs/ACCEPTABLE_USE.md',
    blurb: 'No CSAM, hate, abuse, scams, or illegal promotion.',
  },
  legal: {
    title: 'Legal',
    file: '/docs/LEGAL.md',
    blurb: 'Index of legal and policy documents.',
  },
}

const NAV = [
  { slug: 'legal', label: 'Index' },
  { slug: 'terms', label: 'Terms' },
  { slug: 'privacy', label: 'Privacy' },
  { slug: 'acceptable-use', label: 'Acceptable use' },
] as const

export function LegalPage() {
  const { pathname } = useLocation()
  const slug = pathname.replace(/^\//, '') || 'legal'
  const doc = DOCS[slug] ?? DOCS.legal!

  return (
    <div className="hb shell legal-page">
      <header className="legal-head">
        <Link to="/" className="legal-brand" aria-label="Home">
          <BrandLogo variant="legal" />
        </Link>
        <nav className="legal-nav" aria-label="Legal">
          {NAV.map((n) => (
            <Link
              key={n.slug}
              to={`/${n.slug === 'legal' ? 'legal' : n.slug}`}
              className={
                slug === n.slug || (slug === 'legal' && n.slug === 'legal')
                  ? 'legal-nav-link is-on'
                  : 'legal-nav-link'
              }
            >
              {n.label}
            </Link>
          ))}
          <Link to="/" className="legal-nav-link">
            <IconLabel name="home" size={14}>
              Home
            </IconLabel>
          </Link>
        </nav>
      </header>

      <article className="legal-body card">
        <p className="muted legal-blurb">{doc.blurb}</p>
        <p className="legal-source">
          Markdown:{' '}
          <a href={doc.file} target="_blank" rel="noopener noreferrer">
            {doc.file}
          </a>
        </p>
        <Markdown file={doc.file} />
      </article>

      <footer className="legal-foot muted">
        <Link to="/terms">Terms</Link>
        <span>·</span>
        <Link to="/privacy">Privacy</Link>
        <span>·</span>
        <Link to="/acceptable-use">Acceptable use</Link>
        <span>·</span>
        <Link to="/legal">Legal</Link>
      </footer>
    </div>
  )
}
