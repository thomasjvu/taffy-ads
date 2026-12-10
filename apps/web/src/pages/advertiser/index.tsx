import { useCallback, useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import type { Campaign, Creative } from 'taffy-ads'
import { api } from '../../api'
import { useAuth } from '../../auth'
import { useTopUp } from '../../topup'
import { Icon, IconLabel, type MageIcon } from '../../icons'
import { friendlyError, useStripeFx } from '../../stripe-fx'
import { Campaigns } from './Campaigns'
import { Creatives } from './Creatives'
import { Fund } from './Fund'
import { Overview } from './Overview'

type Tab = 'overview' | 'campaigns' | 'creatives' | 'fund'

function tabFromPath(pathname: string): Tab {
  if (pathname.includes('/fund')) return 'fund'
  if (pathname.includes('/campaigns')) return 'campaigns'
  if (pathname.includes('/creatives')) return 'creatives'
  return 'overview'
}

function pathForTab(tab: Tab): string {
  if (tab === 'overview') return '/advertiser'
  return `/advertiser/${tab}`
}

export function AdvertiserPage() {
  const { flash } = useStripeFx()
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const tab = tabFromPath(pathname)
  const setTab = useCallback(
    (next: Tab) => {
      navigate(pathForTab(next))
    },
    [navigate],
  )
  const [balance, setBalance] = useState(0)
  const [campaigns, setCampaigns] = useState<Campaign[]>([])
  const [creatives, setCreatives] = useState<Creative[]>([])
  const [publishers, setPublishers] = useState<string[]>([])
  const [treasury, setTreasury] = useState<string | null>(null)
  const [presets, setPresets] = useState<number[]>([10, 50, 100])
  const [minTop, setMinTop] = useState(5)
  const { address } = useAuth()
  const { topUp: pay, confirm, pending } = useTopUp(address)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [ok, setOk] = useState<string | null>(null)

  const reload = useCallback(async () => {
    const [me, cfg, payCfg, crs] = await Promise.all([
      api.advertiserMe(),
      api.networkConfig(),
      api.paymentConfig(),
      api.listCreatives(),
    ])
    setBalance(me.advertiser.balanceUsdc ?? 0)
    setCampaigns(me.campaigns ?? [])
    setPublishers(cfg.publisherAppIds)
    setTreasury(payCfg.treasury)
    setPresets(payCfg.presetsUsdc ?? [10, 50, 100])
    setMinTop(payCfg.minTopUpUsdc ?? 5)
    setCreatives(crs.creatives ?? [])
  }, [])

  useEffect(() => {
    void reload().catch((e) => setError(friendlyError(e, 'Could not load')))
  }, [reload])

  async function fund(run: () => Promise<{ creditedUsdc: number; balanceUsdc: number } | null>) {
    setError(null)
    setOk(null)
    setBusy(true)
    try {
      const result = await run()
      if (result) {
        setBalance(result.balanceUsdc)
        setOk(`+$${result.creditedUsdc.toFixed(2)}`)
        flash('success')
      } else {
        setOk('Payment sent. Still waiting for confirmations.')
      }
    } catch (e) {
      setError(friendlyError(e, 'Payment failed'))
      flash('error')
    } finally {
      setBusy(false)
    }
  }

  /** `action` returns the success message; an empty one stays quiet. */
  async function run(action: () => Promise<string>, fallback: string) {
    setError(null)
    setOk(null)
    setBusy(true)
    try {
      const message = await action()
      await reload()
      if (message) {
        setOk(message)
        flash('success')
      }
    } catch (e) {
      setError(friendlyError(e, fallback))
      flash('error')
    } finally {
      setBusy(false)
    }
  }

  const titles: Record<
    Tab,
    { h1: string; sub: string; icon: MageIcon }
  > = {
    overview: {
      h1: 'Overview',
      sub: 'Balance, campaigns, creatives',
      icon: 'dashboard',
    },
    fund: {
      h1: 'Fund',
      sub: 'Top up balance on-chain',
      icon: 'dollar',
    },
    campaigns: {
      h1: 'Campaigns',
      sub: 'Create and manage campaigns',
      icon: 'megaphone-a',
    },
    creatives: {
      h1: 'Creatives',
      sub: 'Ad units for your campaigns',
      icon: 'image',
    },
  }
  const head = titles[tab]

  return (
    <div className="console">
      <header className="console-head">
        <div>
          <h1 className="console-title">
            <Icon name={head.icon} size={22} />
            {head.h1}
          </h1>
          <p className="muted">{head.sub}</p>
        </div>
        <div className="console-balance">
          <span className="muted">
            <IconLabel name="coin-a" size={13}>
              Balance
            </IconLabel>
          </span>
          <strong>${balance.toFixed(2)}</strong>
        </div>
      </header>

      {error && (
        <div className="console-toast is-error" role="alert">
          <Icon name="exclamation-triangle" size={15} />
          {error}
        </div>
      )}
      {ok && (
        <div className="console-toast is-ok" role="status">
          <Icon name="check-circle" size={15} />
          {ok}
        </div>
      )}

      {tab === 'overview' && (
        <Overview
          campaigns={campaigns}
          creatives={creatives}
          onFund={() => setTab('fund')}
          onNewCampaign={() => setTab('campaigns')}
        />
      )}
      {tab === 'fund' && (
        <Fund
          busy={busy}
          treasury={treasury}
          presets={presets}
          minTop={minTop}
          pay={pay}
          confirm={confirm}
          pending={pending}
          fund={fund}
        />
      )}
      {tab === 'campaigns' && (
        <Campaigns campaigns={campaigns} publishers={publishers} busy={busy} run={run} />
      )}
      {tab === 'creatives' && (
        <Creatives campaigns={campaigns} creatives={creatives} busy={busy} run={run} />
      )}
    </div>
  )
}
