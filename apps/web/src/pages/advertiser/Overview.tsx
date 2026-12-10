import type { Campaign, Creative } from 'taffy-ads'
import { IconLabel } from '../../icons'

export function Overview({
  campaigns,
  creatives,
  onFund,
  onNewCampaign,
}: {
  campaigns: Campaign[]
  creatives: Creative[]
  onFund: () => void
  onNewCampaign: () => void
}) {
  return (
        <div className="console-stack">
          <div className="card console-card">
            <h2>
              <IconLabel name="chart" size={16}>
                Summary
              </IconLabel>
            </h2>
            <div className="console-stats">
              <div>
                <span className="muted">Campaigns</span>
                <strong>{campaigns.length}</strong>
              </div>
              <div>
                <span className="muted">Creatives</span>
                <strong>{creatives.length}</strong>
              </div>
              <div>
                <span className="muted">Active</span>
                <strong>
                  {campaigns.filter((c) => c.status === 'active').length}
                </strong>
              </div>
            </div>
          </div>
          <div className="card console-card">
            <h2>
              <IconLabel name="zap" size={16}>
                Quick actions
              </IconLabel>
            </h2>
            <div className="row">
              <button
                type="button"
                className="btn btn-primary"
                onClick={onFund}
              >
                <IconLabel name="dollar" size={15}>
                  Add funds
                </IconLabel>
              </button>
              <button
                type="button"
                className="btn"
                onClick={onNewCampaign}
              >
                <IconLabel name="plus" size={15}>
                  New campaign
                </IconLabel>
              </button>
            </div>
          </div>
        </div>
  )
}
