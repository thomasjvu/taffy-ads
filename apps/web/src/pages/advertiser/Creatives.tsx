import { useState } from 'react'
import type { Campaign, Creative } from 'taffy-ads'
import { api } from '../../api'
import { IconLabel } from '../../icons'
import type { Run } from './types'

export function Creatives({
  campaigns,
  creatives,
  busy,
  run,
}: {
  campaigns: Campaign[]
  creatives: Creative[]
  busy: boolean
  run: Run
}) {
  const [crCamp, setCrCamp] = useState('')
  const [crTitle, setCrTitle] = useState('Try our app')
  const [crHref, setCrHref] = useState('https://')
  const [crBody, setCrBody] = useState('')
  const [crImage, setCrImage] = useState('')

  const createCreative = () =>
    run(async () => {
      // The unit takes a placement its campaign actually bought.
      const placement = campaigns.find((c) => c.id === crCamp)?.placements[0] ?? 'sidebar'
      await api.createCreative({
        campaignId: crCamp,
        placement,
        title: crTitle,
        body: crBody || undefined,
        href: crHref,
        imageUrl: crImage || undefined,
        thinkingText: crTitle,
        weight: 1,
        active: true,
      })
      return 'Submitted for review'
    }, 'Could not create creative')

  return (
        <div className="console-stack">
          <div className="card console-card">
            <h2>
              <IconLabel name="plus" size={16}>
                New creative
              </IconLabel>
            </h2>
            <div className="console-form">
              <label>
                Campaign
                <select
                  value={crCamp}
                  onChange={(e) => setCrCamp(e.target.value)}
                >
                  <option value="">Select…</option>
                  {campaigns.map((c) => (
                    <option key={String(c.id)} value={String(c.id)}>
                      {String(c.name)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Title
                <input
                  value={crTitle}
                  onChange={(e) => setCrTitle(e.target.value)}
                />
              </label>
              <label>
                Body
                <input
                  value={crBody}
                  onChange={(e) => setCrBody(e.target.value)}
                />
              </label>
              <label>
                Link
                <input
                  value={crHref}
                  onChange={(e) => setCrHref(e.target.value)}
                />
              </label>
              <label>
                Image URL (optional, https, under 1 MB)
                <input
                  value={crImage}
                  onChange={(e) => setCrImage(e.target.value)}
                />
              </label>
            </div>
            <button
              type="button"
              className="btn btn-primary"
              style={{ marginTop: 14 }}
              disabled={busy || !crCamp}
              onClick={() => void createCreative()}
            >
              <IconLabel name="image" size={15}>
                Create
              </IconLabel>
            </button>
          </div>

          <div className="card console-card">
            <h2>
              <IconLabel name="image" size={16}>
                Creatives
              </IconLabel>
            </h2>
            <table>
              <thead>
                <tr>
                  <th>Title</th>
                  <th>Placement</th>
                  <th>Review</th>
                  <th>Active</th>
                </tr>
              </thead>
              <tbody>
                {creatives.map((cr) => (
                  <tr key={String(cr.id)}>
                    <td>{String(cr.title)}</td>
                    <td>{String(cr.placement)}</td>
                    <td>{cr.reviewStatus ?? 'approved'}</td>
                    <td>{cr.active ? 'yes' : 'no'}</td>
                  </tr>
                ))}
                {!creatives.length && (
                  <tr>
                    <td colSpan={4} className="muted">
                      No creatives yet
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
  )
}
