/**
 * Standards-compliant MCP (Model Context Protocol) stdio server for Taffy.
 * Speaks JSON-RPC 2.0 over stdio for Claude Desktop, Cursor, and MCP hosts,
 * while retaining `list` and `call <tool> <json>` CLI modes for scripting.
 *
 * Env:
 *   ADS_API_BASE=http://127.0.0.1:3040/api/ads
 *   ADS_WALLET=0x…
 *   ADS_API_KEY=sk_ads_… (optional)
 */
import {
  createTaffyClient,
  type BidType,
  type CampaignStatus,
} from 'taffy-ads'
import { createRequire } from 'node:module'

const { version } = createRequire(import.meta.url)('../package.json') as { version: string }

const base = (process.env.ADS_API_BASE || 'http://127.0.0.1:3040/api/ads').replace(
  /\/$/,
  '',
)
const client = createTaffyClient({
  baseUrl: base,
  wallet: process.env.ADS_WALLET,
  apiKey: process.env.ADS_API_KEY,
})

type McpToolDef = {
  name: string
  description: string
  inputSchema: {
    type: 'object'
    properties: Record<string, unknown>
    required?: string[]
  }
}

const tools: McpToolDef[] = [
  {
    name: 'ads_capabilities',
    description: 'Fetch Taffy agent capability document, floors, placements, and x402 payment rails',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'ads_config',
    description: 'Fetch public ad network config (publisher appIds, placements, min CPM/CPC floors)',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'ads_serve',
    description: 'Serve an eligible ad creative for an appId and placement',
    inputSchema: {
      type: 'object',
      properties: {
        appId: { type: 'string', description: 'Registered publisher app ID' },
        placement: {
          type: 'string',
          description: 'Placement ID (e.g. sidebar, native_feed, llm_thinking)',
        },
      },
      required: ['appId', 'placement'],
    },
  },
  {
    name: 'ads_click',
    description:
      'Resolve the destination of a served creative. Automated callers are never billed',
    inputSchema: {
      type: 'object',
      properties: {
        creativeId: { type: 'string' },
        appId: { type: 'string' },
        placement: { type: 'string' },
        impressionId: { type: 'string' },
      },
      required: ['impressionId'],
    },
  },
  {
    name: 'ads_advertiser_me',
    description: 'Get authenticated advertiser balance, campaigns, and stats (requires ADS_API_KEY)',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'ads_advertiser_stats',
    description: 'Fetch advertiser impressions, clicks, and spend breakdown (requires ADS_API_KEY)',
    inputSchema: {
      type: 'object',
      properties: {
        from: { type: 'string', description: 'Optional ISO start timestamp' },
        to: { type: 'string', description: 'Optional ISO end timestamp' },
      },
    },
  },
  {
    name: 'ads_create_campaign',
    description: 'Create an advertiser campaign (requires advertiser-scoped ADS_API_KEY)',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        status: { type: 'string', enum: ['draft', 'active', 'paused', 'ended'] },
        appIds: { type: 'array', items: { type: 'string' } },
        placements: { type: 'array', items: { type: 'string' } },
        bidType: { type: 'string', enum: ['cpm', 'cpc'] },
        bidUsdc: { type: 'number' },
        dailyBudgetUsdc: { type: 'number' },
        totalBudgetUsdc: { type: 'number' },
      },
      required: ['name', 'appIds', 'placements', 'bidType', 'bidUsdc'],
    },
  },
  {
    name: 'ads_create_creative',
    description: 'Create an ad creative on an owned campaign (requires advertiser-scoped ADS_API_KEY)',
    inputSchema: {
      type: 'object',
      properties: {
        campaignId: { type: 'string' },
        placement: { type: 'string' },
        title: { type: 'string' },
        body: { type: 'string' },
        href: { type: 'string' },
        imageUrl: { type: 'string' },
        thinkingText: { type: 'string' },
        weight: { type: 'number' },
      },
      required: ['campaignId', 'placement', 'title', 'href'],
    },
  },
  {
    name: 'ads_x402_challenge',
    description:
      'Open a USDC top-up order (HTTP 402 challenge), or settle it with paymentPayload {orderId, txHash}',
    inputSchema: {
      type: 'object',
      properties: {
        amountUsd: { type: 'number', description: 'Top-up amount in USD' },
        wallet: { type: 'string', description: 'Optional wallet override' },
        paymentPayload: { type: 'object', description: 'Optional settled payment payload' },
      },
      required: ['amountUsd'],
    },
  },
]

async function handleTool(
  name: string,
  args: Record<string, unknown>,
): Promise<unknown> {
  switch (name) {
    case 'ads_list_tools':
      return { tools }
    case 'ads_capabilities':
      return client.agent.capabilities()
    case 'ads_config':
      return client.ads.config()
    case 'ads_serve':
      return client.ads.serve({
        appId: String(args.appId ?? ''),
        placement: String(args.placement ?? 'sidebar'),
      })
    case 'ads_click':
      return client.ads.click({
        creativeId: args.creativeId ? String(args.creativeId) : undefined,
        impressionId: String(args.impressionId ?? ''),
        appId: args.appId ? String(args.appId) : undefined,
        placement: args.placement ? String(args.placement) : undefined,
      })
    case 'ads_advertiser_me':
      return client.advertiser.me()
    case 'ads_advertiser_stats':
      return client.advertiser.stats({
        from: args.from ? String(args.from) : undefined,
        to: args.to ? String(args.to) : undefined,
      })
    case 'ads_create_campaign':
      return client.advertiser.createCampaign({
        name: String(args.name ?? ''),
        status: args.status as CampaignStatus | undefined,
        appIds: Array.isArray(args.appIds) ? args.appIds.map(String) : [],
        placements: Array.isArray(args.placements)
          ? args.placements.map(String)
          : [],
        bidType: String(args.bidType ?? 'cpm') as BidType,
        bidUsdc: Number(args.bidUsdc ?? 0),
        dailyBudgetUsdc:
          args.dailyBudgetUsdc != null ? Number(args.dailyBudgetUsdc) : undefined,
        totalBudgetUsdc:
          args.totalBudgetUsdc != null ? Number(args.totalBudgetUsdc) : undefined,
      })
    case 'ads_create_creative':
      return client.advertiser.createCreative({
        campaignId: String(args.campaignId ?? ''),
        placement: String(args.placement ?? 'sidebar'),
        title: String(args.title ?? ''),
        body: args.body != null ? String(args.body) : undefined,
        href: String(args.href ?? ''),
        imageUrl: args.imageUrl != null ? String(args.imageUrl) : undefined,
        thinkingText:
          args.thinkingText != null ? String(args.thinkingText) : undefined,
        weight: args.weight != null ? Number(args.weight) : undefined,
      })
    case 'ads_x402_challenge':
      return client.x402.topUp({
        amountUsd: Number(args.amountUsd || 10),
        wallet: args.wallet ? String(args.wallet) : process.env.ADS_WALLET,
        paymentPayload:
          args.paymentPayload && typeof args.paymentPayload === 'object'
            ? (args.paymentPayload as object)
            : typeof args.paymentPayload === 'string'
              ? args.paymentPayload
              : undefined,
      })
    default:
      throw new Error(`Unknown tool: ${name}`)
  }
}

type JsonRpcRequest = {
  jsonrpc?: string
  id?: string | number | null
  method?: string
  params?: Record<string, unknown>
  // Legacy line-protocol fallback: {"tool":"ads_capabilities","args":{}}
  tool?: string
  args?: Record<string, unknown>
}

function writeJson(payload: unknown) {
  process.stdout.write(`${JSON.stringify(payload)}\n`)
}

async function handleJsonRpc(msg: JsonRpcRequest): Promise<void> {
  // Backwards-compatible line protocol: {"tool":"...","args":{}}
  if (typeof msg.tool === 'string' && !msg.jsonrpc) {
    try {
      const result = await handleTool(msg.tool, msg.args ?? {})
      writeJson({ ok: true, result })
    } catch (e) {
      writeJson({
        ok: false,
        error: e instanceof Error ? e.message : String(e),
      })
    }
    return
  }

  const id = msg.id ?? null
  const method = msg.method ?? ''

  // Notifications have no id and require no response
  if (method.startsWith('notifications/')) return

  try {
    switch (method) {
      case 'initialize': {
        writeJson({
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: '2024-11-05',
            capabilities: { tools: {} },
            serverInfo: {
              name: 'taffy-mcp',
              version,
            },
          },
        })
        return
      }
      case 'ping': {
        writeJson({ jsonrpc: '2.0', id, result: {} })
        return
      }
      case 'tools/list': {
        writeJson({ jsonrpc: '2.0', id, result: { tools } })
        return
      }
      case 'tools/call': {
        const params = msg.params ?? {}
        const name = String(params.name ?? '')
        const toolArgs =
          params.arguments && typeof params.arguments === 'object'
            ? (params.arguments as Record<string, unknown>)
            : {}
        try {
          const result = await handleTool(name, toolArgs)
          writeJson({
            jsonrpc: '2.0',
            id,
            result: {
              content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
              isError: false,
            },
          })
        } catch (err) {
          writeJson({
            jsonrpc: '2.0',
            id,
            result: {
              content: [
                {
                  type: 'text',
                  text: err instanceof Error ? err.message : String(err),
                },
              ],
              isError: true,
            },
          })
        }
        return
      }
      default: {
        writeJson({
          jsonrpc: '2.0',
          id,
          error: { code: -32601, message: `Method not found: ${method}` },
        })
      }
    }
  } catch (err) {
    writeJson({
      jsonrpc: '2.0',
      id,
      error: {
        code: -32603,
        message: err instanceof Error ? err.message : String(err),
      },
    })
  }
}

async function main() {
  const mode = process.argv[2]
  if (mode === 'list') {
    console.log(JSON.stringify({ tools }, null, 2))
    return
  }
  if (mode === 'call') {
    const name = process.argv[3]
    const raw = process.argv[4] || '{}'
    const args = JSON.parse(raw) as Record<string, unknown>
    const result = await handleTool(name, args)
    console.log(JSON.stringify(result, null, 2))
    return
  }

  console.error(
    '[taffy-mcp] ready — MCP JSON-RPC 2.0 stdio server (or CLI: list | call <tool> <json>)',
  )
  const readline = await import('node:readline')
  const rl = readline.createInterface({ input: process.stdin, terminal: false })
  for await (const line of rl) {
    const t = line.trim()
    if (!t) continue
    try {
      const msg = JSON.parse(t) as JsonRpcRequest
      await handleJsonRpc(msg)
    } catch (e) {
      writeJson({
        jsonrpc: '2.0',
        id: null,
        error: {
          code: -32700,
          message: e instanceof Error ? e.message : 'Parse error',
        },
      })
    }
  }
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
