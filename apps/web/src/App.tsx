import { useEffect, useState } from 'react'
import {
  Link,
  Navigate,
  NavLink,
  Route,
  Routes,
  useLocation,
} from 'react-router-dom'
import { useAuth } from './auth'
import { BrandLogo } from './BrandLogo'
import { Icon, IconLabel, type MageIcon } from './icons'
import { StripeFxProvider, useStripeFx } from './stripe-fx'
import { HomePage } from './pages/Home'
import { AdvertiserPage } from './pages/advertiser'
import { AdminPage } from './pages/Admin'
import { LegalPage } from './pages/Legal'
import { PublisherPage } from './pages/Publisher'

const SIDEBAR_KEY = 'ads_sidebar_collapsed'

type NavItem = {
  to: string
  label: string
  icon: MageIcon
  end?: boolean
}

function ConsoleSidebar({
  collapsed,
  onToggle,
}: {
  collapsed: boolean
  onToggle: () => void
}) {
  const { address, serverAuthed, logout, isAdmin } = useAuth()
  const short =
    address && `${address.slice(0, 6)}…${address.slice(-4)}`.toUpperCase()

  const items: NavItem[] = [
    { to: '/advertiser', label: 'Overview', icon: 'dashboard', end: true },
    { to: '/advertiser/fund', label: 'Fund', icon: 'dollar' },
    { to: '/advertiser/campaigns', label: 'Campaigns', icon: 'megaphone-a' },
    { to: '/advertiser/creatives', label: 'Creatives', icon: 'image' },
    { to: '/publisher', label: 'Earn', icon: 'coin-a' },
  ]
  if (isAdmin) {
    items.push({
      to: '/admin',
      label: 'Admin',
      icon: 'security-shield',
    })
  }

  return (
    <aside
      className={collapsed ? 'sidebar is-collapsed' : 'sidebar'}
      aria-expanded={!collapsed}
    >
      <div className="sidebar-top">
        {collapsed ? (
          <Link
            to="/"
            className="sidebar-brand sidebar-brand-mini"
            title="Home"
            aria-label="Home"
          >
            <BrandLogo variant="sidebar-mini" />
          </Link>
        ) : (
          <Link
            to="/"
            className="sidebar-brand"
            title="Home"
            aria-label="Home"
          >
            <BrandLogo variant="sidebar" />
          </Link>
        )}
        <button
          type="button"
          className="sidebar-toggle"
          onClick={onToggle}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          title={collapsed ? 'Expand' : 'Collapse'}
        >
          <Icon
            name={collapsed ? 'double-arrow-right' : 'double-arrow-left'}
            size={16}
          />
        </button>
      </div>

      <nav className="sidebar-nav" aria-label="Console">
        {items.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            className={({ isActive }) =>
              isActive ? 'sidebar-link is-on' : 'sidebar-link'
            }
            title={item.label}
          >
            {collapsed ? (
              <Icon name={item.icon} size={18} label={item.label} />
            ) : (
              <IconLabel name={item.icon} size={16}>
                {item.label}
              </IconLabel>
            )}
          </NavLink>
        ))}
      </nav>

      <div className="sidebar-auth">
        {!collapsed && short && <span className="nav-addr">{short}</span>}
        <appkit-button />
        {serverAuthed && address && !collapsed && (
          <button
            type="button"
            className="btn btn-ghost sidebar-out"
            onClick={() => void logout()}
          >
            <IconLabel name="logout" size={15}>
              Out
            </IconLabel>
          </button>
        )}
      </div>
    </aside>
  )
}

function ConsoleStripes() {
  const { mood } = useStripeFx()
  const cls =
    mood === 'flash' ? 'console-stripes is-flash' : 'console-stripes'
  return <div className={cls} aria-hidden />
}

function Shell({ children }: { children: React.ReactNode }) {
  const { pathname } = useLocation()
  const isMarketingShell =
    pathname === '/' ||
    pathname === '/legal' ||
    pathname === '/terms' ||
    pathname === '/privacy' ||
    pathname === '/acceptable-use'
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(SIDEBAR_KEY) === '1'
    } catch {
      return false
    }
  })

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_KEY, collapsed ? '1' : '0')
    } catch {
      /* ignore */
    }
  }, [collapsed])

  if (isMarketingShell) {
    return (
      <div className="app-frame is-marketing">
        <div className="app-body marketing-body">
          <div
            className="console-stripes marketing-stripes is-left"
            aria-hidden
          />
          <main className="app-main app-main-full">{children}</main>
          <div
            className="console-stripes marketing-stripes is-right"
            aria-hidden
          />
        </div>
      </div>
    )
  }

  return (
    <div
      className={
        collapsed
          ? 'app-frame is-console sidebar-collapsed'
          : 'app-frame is-console'
      }
    >
      <div className="app-body">
        <ConsoleSidebar
          collapsed={collapsed}
          onToggle={() => setCollapsed((c) => !c)}
        />
        <main className="app-main">{children}</main>
        <ConsoleStripes />
      </div>
    </div>
  )
}

function RequireAuth({ children }: { children: React.ReactNode }) {
  const { serverAuthed } = useAuth()
  if (!serverAuthed) {
    return (
      <div className="card console-gate">
        <p>Connect to continue.</p>
        <p className="muted">Use Connect in the left sidebar.</p>
      </div>
    )
  }
  return children
}

/** Admin console — only when session is an admin wallet. */
function RequireAdmin({ children }: { children: React.ReactNode }) {
  const { serverAuthed, isAdmin } = useAuth()
  if (!serverAuthed) {
    return (
      <div className="card console-gate">
        <p>Connect to continue.</p>
        <p className="muted">Use Connect in the left sidebar.</p>
      </div>
    )
  }
  if (!isAdmin) {
    return <Navigate to="/advertiser" replace />
  }
  return children
}

export function App() {
  return (
    <StripeFxProvider>
      <Shell>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/legal" element={<LegalPage />} />
          <Route path="/terms" element={<LegalPage />} />
          <Route path="/privacy" element={<LegalPage />} />
          <Route path="/acceptable-use" element={<LegalPage />} />
          <Route
            path="/advertiser/*"
            element={
              <RequireAuth>
                <AdvertiserPage />
              </RequireAuth>
            }
          />
          <Route
            path="/publisher"
            element={
              <RequireAuth>
                <PublisherPage />
              </RequireAuth>
            }
          />
          <Route
            path="/admin/*"
            element={
              <RequireAdmin>
                <AdminPage />
              </RequireAdmin>
            }
          />
          <Route path="/console" element={<Navigate to="/advertiser" replace />} />
        </Routes>
      </Shell>
    </StripeFxProvider>
  )
}
