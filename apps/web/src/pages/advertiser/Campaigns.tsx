import { useState } from 'react'
import type { Campaign, CampaignStatus } from 'taffy-ads'
import { api } from '../../api'
import { IconLabel } from '../../icons'
import type { Run } from './types'

export function Campaigns({
  campaigns,
  publishers,
  busy,
  run,
}: {
  campaigns: Campaign[]
  publishers: string[]
  busy: boolean
  run: Run
}) {
  const [name, setName] = useState('My campaign')
  const [chosenApp, setAppId] = useState('')
  const appId = publishers.includes(chosenApp) ? chosenApp : (publishers[0] ?? '')
  const [bidType, setBidType] = useState<'cpm' | 'cpc'>('cpm')
  const [bidUsdc, setBidUsdc] = useState('1')
  const [placement, setPlacement] = useState('sidebar')

  const createCampaign = () =>
    run(async () => {
      await api.createCampaign({
        name,
        appIds: [appId],
        placements: [placement],
        bidType,
        bidUsdc: Number(bidUsdc),
        status: 'active',
      })
      return 'Campaign created'
    }, 'Could not create campaign')

  const setStatus = (id: string, status: CampaignStatus) =>
    run(async () => {
      await api.patchCampaign(id, { status })
      return ''
    }, 'Update failed')

  return (
        <div className="console-stack">
          <div className="card console-card">
            <h2>
              <IconLabel name="plus" size={16}>
                New campaign
              </IconLabel>
            </h2>
            <div className="console-form">
              <label>
                Name
                <input value={name} onChange={(e) => setName(e.target.value)} />
              </label>
              <label>
                Site
                <select value={appId} onChange={(e) => setAppId(e.target.value)}>
                  {publishers.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Placement
                <select
                  value={placement}
                  onChange={(e) => setPlacement(e.target.value)}
                >
                  <option value="sidebar">sidebar</option>
                  <option value="native_feed">native_feed</option>
                  <option value="llm_thinking">llm_thinking</option>
                </select>
              </label>
              <label>
                Pricing
                <select
                  value={bidType}
                  onChange={(e) => setBidType(e.target.value as 'cpm' | 'cpc')}
                >
                  <option value="cpm">Per thousand views (CPM)</option>
                  <option value="cpc">Per click (CPC)</option>
                </select>
              </label>
              <label>
                Bid ($)
                <input
                  value={bidUsdc}
                  onChange={(e) => setBidUsdc(e.target.value)}
                />
              </label>
            </div>
            <button
              type="button"
              className="btn btn-primary"
              style={{ marginTop: 14 }}
              disabled={busy}
              onClick={() => void createCampaign()}
            >
              <IconLabel name="rocket" size={15}>
                Create
              </IconLabel>
            </button>
          </div>

          <div className="card console-card">
            <h2>
              <IconLabel name="megaphone-a" size={16}>
                Your campaigns
              </IconLabel>
            </h2>
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Status</th>
                  <th>Bid</th>
                  <th>Spent</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {campaigns.map((c) => (
                  <tr key={String(c.id)}>
                    <td>{String(c.name)}</td>
                    <td>{String(c.status)}</td>
                    <td>
                      {String(c.bidType)} ${Number(c.bidUsdc)}
                    </td>
                    <td>${Number(c.spentUsdc ?? 0).toFixed(2)}</td>
                    <td>
                      {c.status === 'active' ? (
                        <button
                          type="button"
                          className="btn btn-ghost"
                          disabled={busy}
                          onClick={() => void setStatus(String(c.id), 'paused')}
                        >
                          <IconLabel name="pause" size={14}>
                            Pause
                          </IconLabel>
                        </button>
                      ) : c.status === 'paused' ? (
                        <button
                          type="button"
                          className="btn btn-ghost"
                          disabled={busy}
                          onClick={() => void setStatus(String(c.id), 'active')}
                        >
                          <IconLabel name="play" size={14}>
                            Resume
                          </IconLabel>
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ))}
                {!campaigns.length && (
                  <tr>
                    <td colSpan={5} className="muted">
                      No campaigns yet
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
  )
}
