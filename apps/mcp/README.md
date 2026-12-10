# `taffy-mcp`

Standards-compliant **MCP (Model Context Protocol) JSON-RPC 2.0 stdio server** for Taffy, powered by `taffy-ads`.

## Claude Desktop / Cursor MCP config

```json
{
  "mcpServers": {
    "taffy": {
      "command": "npm",
      "args": ["run", "start", "-w", "taffy-mcp"],
      "env": {
        "ADS_API_BASE": "https://ads.example.com/api/ads",
        "ADS_API_KEY": "sk_ads_..."
      }
    }
  }
}
```

## CLI usage

```bash
ADS_API_BASE=http://127.0.0.1:3040/api/ads npm run start -w taffy-mcp -- list
ADS_API_BASE=http://127.0.0.1:3040/api/ads npm run start -w taffy-mcp -- call ads_capabilities '{}'
ADS_API_BASE=http://127.0.0.1:3040/api/ads npm run start -w taffy-mcp -- call ads_serve '{"appId":"demo","placement":"sidebar"}'
```

## Available tools

- `ads_capabilities` — Fetch agent capability doc, floors, placements, and payment rails
- `ads_config` — Fetch public network configuration
- `ads_serve` — Serve an eligible ad creative
- `ads_click` — Resolve a served ad's destination by `impressionId` (automated calls are not billed)
- `ads_advertiser_me` — Advertiser balance, campaigns, and stats
- `ads_advertiser_stats` — Filtered impression/click/spend breakdown
- `ads_create_campaign` — Create a CPM/CPC campaign
- `ads_create_creative` — Create an ad creative
- `ads_x402_challenge` — Request HTTP 402 top-up challenge or settle payment
