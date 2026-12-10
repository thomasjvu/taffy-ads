import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { BrandLogo } from '../BrandLogo'
import { IconLabel } from '../icons'
import { WaitlistModal } from '../components/Waitlist'
import { PLACEMENTS } from '../placements'
import { site } from '../site'

export function HomePage() {
  const { name, tagline, apps } = site()
  const ticker = `${name.toUpperCase()}  ·  MULTI-APP  ·  AGENT-FIRST  ·  X402  ·  ON-CHAIN  ·  `
  const [active, setActive] = useState(0)
  const [place, setPlace] = useState(0)
  const [copied, setCopied] = useState<string | null>(null)
  const [waitlistOpen, setWaitlistOpen] = useState(false)

  useEffect(() => {
    const t = window.setInterval(() => {
      setActive((i) => (i + 1) % apps.length)
    }, 4000)
    return () => window.clearInterval(t)
  }, [apps.length])

  // Deep-link: #waitlist opens the modal
  useEffect(() => {
    const openFromHash = () => {
      if (window.location.hash === '#waitlist') setWaitlistOpen(true)
    }
    openFromHash()
    window.addEventListener('hashchange', openFromHash)
    return () => window.removeEventListener('hashchange', openFromHash)
  }, [])

  const current = apps[active % apps.length]!

  function copyId(id: string) {
    void navigator.clipboard?.writeText(id)
    setCopied(id)
    window.setTimeout(() => setCopied(null), 1200)
  }

  function openWaitlist() {
    setWaitlistOpen(true)
    if (window.location.hash !== '#waitlist') {
      window.history.replaceState(null, '', '#waitlist')
    }
  }

  function closeWaitlist() {
    setWaitlistOpen(false)
    if (window.location.hash === '#waitlist') {
      window.history.replaceState(null, '', window.location.pathname)
    }
  }

  return (
    <div className="hb shell">
      <div className="hb-marquee" aria-hidden>
        <div className="hb-marquee-track">
          <span>{ticker.repeat(6)}</span>
          <span>{ticker.repeat(6)}</span>
        </div>
      </div>

      <header className="hb-hero">
        <div className="hb-hero-copy">
          <h1 className="hb-wordmark">
            <span className="hb-wordmark-logo" aria-hidden="true">
              <BrandLogo variant="hero" alt="" />
            </span>
            <span className="hb-wordmark-text">{name}</span>
          </h1>
          <p className="hb-tag">{tagline}</p>
          <div className="hb-actions">
            <button
              type="button"
              className="hb-btn hb-btn-fill"
              onClick={openWaitlist}
            >
              <IconLabel name="stars-a" size={15}>
                Join waitlist
              </IconLabel>
            </button>
            <a href="#grid" className="hb-btn">
              <IconLabel name="globe" size={15}>
                See inventory
              </IconLabel>
            </a>
            <Link to="/advertiser" className="hb-btn">
              <IconLabel name="dashboard" size={15}>
                Buy ads
              </IconLabel>
            </Link>
          </div>
        </div>
      </header>

      <section className="hb-panel" id="grid">
        <div className="hb-panel-left">
          <ul className="hb-site-list">
            {apps.map((app, i) => (
              <li key={app.id}>
                <button
                  type="button"
                  className={i === active ? 'hb-site-btn is-on' : 'hb-site-btn'}
                  style={i === active ? { borderColor: app.color, color: app.color } : undefined}
                  onClick={() => setActive(i)}
                  onMouseEnter={() => setActive(i)}
                >
                  <span className="hb-site-idx">{String(i + 1).padStart(2, '0')}</span>
                  <span className="hb-site-name">{app.id.toUpperCase()}</span>
                  <span className="hb-site-flag">LIVE</span>
                </button>
              </li>
            ))}
          </ul>
        </div>

        <div className="hb-panel-right" style={{ background: current.color, color: '#0a0a0a' }}>
          <div className="hb-big-name">{current.id.toUpperCase()}</div>
          <div className="hb-big-row">
            <button type="button" className="hb-chip" onClick={() => copyId(current.id)}>
              <IconLabel name={copied === current.id ? 'check' : 'copy'} size={13}>
                {copied === current.id ? 'Copied' : current.id}
              </IconLabel>
            </button>
          </div>
          <div className="hb-corner">#{String((active % apps.length) + 1).padStart(2, '0')}</div>
        </div>
      </section>

      <section className="hb-block" id="slots">
        <div className="hb-tabs" role="tablist">
          {PLACEMENTS.map((p, i) => (
            <button
              key={p.id}
              type="button"
              role="tab"
              aria-selected={i === place}
              className={i === place ? 'hb-tab is-on' : 'hb-tab'}
              onClick={() => setPlace(i)}
            >
              {p.name}
            </button>
          ))}
        </div>
        <div className="hb-tab-body" role="tabpanel">
          <p>{PLACEMENTS[place]!.oneLiner}</p>
          <div className="hb-slot-demo" data-slot={PLACEMENTS[place]!.id}>
            <div className="hb-slot-box">AD</div>
            <div className="hb-slot-fake">
              <i />
              <i />
              <i />
            </div>
          </div>
        </div>
      </section>

      <section className="hb-block" id="flow">
        <div className="hb-flow">
          <div className="hb-flow-step">
            <span>01</span>
            <strong>Connect</strong>
            <em>Link your wallet.</em>
          </div>
          <div className="hb-flow-step">
            <span>02</span>
            <strong>Fund</strong>
            <em>Add balance in one tap.</em>
          </div>
          <div className="hb-flow-step">
            <span>03</span>
            <strong>Launch</strong>
            <em>Pick sites and go live.</em>
          </div>
        </div>
      </section>

      <section className="hb-block hb-cta-block">
        <div>
          <p className="hb-cta-line">Open the console anytime.</p>
        </div>
        <div className="hb-actions">
          <button
            type="button"
            className="hb-btn"
            onClick={openWaitlist}
          >
            <IconLabel name="email" size={15}>
              Waitlist
            </IconLabel>
          </button>
          <Link to="/advertiser" className="hb-btn hb-btn-fill">
            <IconLabel name="rocket" size={15}>
              Open console
            </IconLabel>
          </Link>
        </div>
      </section>

      <footer className="hb-footer">
        <div className="hb-footer-grid">
          <div className="hb-footer-brand">
            <div className="hb-footer-logo">
              <BrandLogo variant="footer" />
            </div>
            <p>{tagline}</p>
          </div>
          <div>
            <ul>
              <li>
                <Link to="/advertiser">
                  <IconLabel name="dashboard" size={14}>
                    Console
                  </IconLabel>
                </Link>
              </li>
              <li>
                <button
                  type="button"
                  className="hb-footer-linkbtn"
                  onClick={openWaitlist}
                >
                  <IconLabel name="email" size={14}>
                    Waitlist
                  </IconLabel>
                </button>
              </li>
              <li>
                <a href="#grid">
                  <IconLabel name="globe" size={14}>
                    Sites
                  </IconLabel>
                </a>
              </li>
              <li>
                <a href="#slots">
                  <IconLabel name="layout-grid" size={14}>
                    Placements
                  </IconLabel>
                </a>
              </li>
            </ul>
          </div>
          <div>
            <ul>
              <li>
                <Link to="/terms">Terms</Link>
              </li>
              <li>
                <Link to="/privacy">Privacy</Link>
              </li>
              <li>
                <Link to="/acceptable-use">Acceptable use</Link>
              </li>
              <li>
                <Link to="/legal">Legal</Link>
              </li>
            </ul>
          </div>
          <div>
            <ul>
              {apps.map((app) => (
                <li key={app.id}>
                  <span>{app.id.toUpperCase()}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
        <div className="hb-footer-bar">
          <span>© {new Date().getFullYear()} {name}</span>
          <span>Built for creators & apps</span>
        </div>
      </footer>

      <WaitlistModal open={waitlistOpen} onClose={closeWaitlist} />
    </div>
  )
}
