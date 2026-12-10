# Environment variables

All variables live in the **monorepo root** `.env` (copy from `.env.example`).

The API, the console dev server and the console itself all take their settings
from it. The console reads them at run time from `/api/site`, so one build works
for any operator.

Never commit real secrets. `.env` is gitignored; commit only `.env.example` and this doc.

---

## Runtime

| Variable | Default | Required | Description |
|----------|---------|----------|-------------|
| `PORT` | `3040` | no | API HTTP port |
| `HOST` | `127.0.0.1` | no | Bind address (`0.0.0.0` only behind a trusted proxy) |
| `DATA_DIR` | `./data` | no | Host data directory: SQLite database, approved images and waitlist |
| `NODE_ENV` | — | prod | Set `production` for secure cookies + static web dist |

## Your network

| Variable | Default | Required | Description |
|----------|---------|----------|-------------|
| `NETWORK_NAME` | `Taffy` | no | Name shown in the console, documents and sign-in message |
| `PUBLIC_SITE_URL` | `http://127.0.0.1:5174` | **yes (prod)** | Address of this server. Used in house ads, documents and the sign-in message |
| `BRAND_TAGLINE` | `Ads for apps, sites and AI agents. Funded in USDC.` | no | One line on the home page and in link previews |
| `BRAND_ACCENT` | `#c8ff00` | no | Accent color of the console |
| `BRAND_LOGO_URL` | `/logo.png` | no | Logo shown in the console |
| `OPERATOR_NAME` | `the operator of <name>` | for public use | Legal entity named in the terms and privacy policy |
| `CONTACT_EMAIL` | empty | for public use | Contact printed in the legal pages |
| `REOWN_PROJECT_ID` | empty | **yes (console)** | Reown project for wallet sign-in; allow your domain in it |
| `SESSION_COOKIE_NAME` | `ads_session` | no | Console session cookie |

## Settlement

| Variable | Default | Required | Description |
|----------|---------|----------|-------------|
| `SETTLEMENT_ADAPTER` | `base-usdc` | no | `base-usdc`, or `mock` (dev/demo only) |
| `ALLOW_MOCK_SETTLEMENT` | unset | no | Must be `1` or `true` for `SETTLEMENT_ADAPTER=mock`. Unset by default. Never set in production (mock is also blocked when `NODE_ENV=production`). |

### Files under `DATA_DIR`

| File | Purpose |
|------|---------|
| `ads.sqlite` | The database (override with `SQLITE_PATH`): campaigns, events, earnings, payment orders, claimed top-ups, sessions, API keys, rate limits |
| `media/` | Copies of approved creative images |
| `waitlist.json` | Waitlist entries |

**Top-up claims:** use `store.claimAndCredit` (atomic claim + credit). Never mark a claim without crediting.

### Store adapter

| Variable | Default | Description |
|----------|---------|-------------|
| `STORE_ADAPTER` | `sqlite` | Only `sqlite`; run one API writer |
| `SQLITE_PATH` | `$DATA_DIR/ads.sqlite` | SQLite file path |

---

## CORS

| Variable | Default | Required | Description |
|----------|---------|----------|-------------|
| `CORS_ORIGINS` | localhost Vite ports | **yes (prod)** | Exact origins of the console. Serve, view, click and media are public and need no entry |

## Publisher request authentication

| Variable | Default | Required | Description |
|----------|---------|----------|-------------|
| `ADS_APP_ORIGINS` | empty | **yes (prod)**, unless the app has a secret | `appId=https://origin` pairs, comma-separated; repeat an id for more origins. Limits browser serves |
| `ADS_PUBLISHER_SECRETS_JSON` | empty | no | JSON object mapping app IDs to 16+ character server-only HMAC secrets |
| `ADS_REQUIRE_PUBLISHER_SIGNATURE` | `0` | no | `1` refuses every unsigned serve, even from a registered origin |
| `ADS_VISITOR_SECRET` | from `ADMIN_SECRET` | no | Keys the daily visitor hash used for view and click caps |
| `ADS_EVENT_RETENTION_DAYS` | `90` | no | Delete raw impression/click rows older than this many days (1–3650) |

A browser embed needs only the app id; the `Origin` header is checked against
`ADS_APP_ORIGINS`. A server proxy (`createTaffyProxyHandler`) signs
`<timestamp>.<appId>.<placement>[.<visitorIp>]` with the app secret, which never
reaches the browser. Origin headers can be forged outside a browser, which is
why billing also depends on views, one-time clicks and per-visitor caps.

## Third-party publishers

| Variable | Default | Description |
|----------|---------|-------------|
| `ADS_PUBLISHER_REV_SHARE_BPS` | `7000` | Share offered to new publishers (0–9000); editable per publisher |
| `ADS_PAYOUT_HOLD_DAYS` | `14` | Days earnings are held for fraud review before they can be paid (1–90) |

## Rate limits / proxy

| Variable | Default | Required | Description |
|----------|---------|----------|-------------|
| `TRUST_PROXY` | unset | behind a proxy | Set `1` / `true` only behind a reverse proxy, or the number of proxies in front of the server. Without it every visitor behind the proxy shares one rate limit and one daily cap. The client address is then counted from the right of `X-Forwarded-For` (else `X-Real-IP`), so entries a client writes itself are ignored. IPv6 addresses are grouped by /64. When unset, limits use TCP peer from Node (`getConnInfo`), never client-supplied XFF. |
| `ADS_RATE_LIMIT_TEST_XFF` | unset | no | **Tests only.** When `1`, honor XFF without `TRUST_PROXY`. Never set in production. |

---

## Network / inventory

| Variable | Default | Required | Description |
|----------|---------|----------|-------------|
| `ADS_PUBLISHER_APP_IDS` | `demo` | yes | Your own `appId` values |
| `ADS_DEFAULT_APP_ID` | first app | no | Fallback app id |
| `ADS_MIN_CPM_USDC` | `0.5` | no | Min CPM bid (USD) |
| `ADS_MIN_CPC_USDC` | `0.01` | no | Min CPC bid (USD) |
| `ADS_MIN_TOPUP_USDC` | `5` | no | Min top-up (USD) |

---

## USDC on Base

Console top-ups and x402 both open a payment order with an exact amount, then
confirm it with the transaction hash.

| Variable | Default | Required | Description |
|----------|---------|----------|-------------|
| `ADS_TREASURY_ADDRESS` | — | **yes (prod)** | Wallet receiving USDC. Use one nothing else is paid into. A mixed-case address must have a valid checksum |
| `PAYMENT_NETWORK` | `base` | no | `base` or `base-sepolia` |
| `BASE_RPC_URL` | public RPC of the network | no | Used to verify transfers |
| `PAYMENT_MIN_CONFIRMATIONS` | `10` | no | Blocks before a transfer is credited (1–1000) |

## x402

| Variable | Default | Required | Description |
|----------|---------|----------|-------------|
| `X402_ENABLED` | on with a treasury | no | `0` turns x402 off |
| `X402_MIN_TOPUP_USD` | `5` | no | Used when `ADS_MIN_TOPUP_USDC` is unset |

---

## Auth (console session)

| Variable | Default | Required | Description |
|----------|---------|----------|-------------|
| `AUTH_ALLOW_HEADER_USER` | off | no | Set to `1` to allow bare `x-wallet-address` as identity in **non-production only**. Always ignored when `NODE_ENV=production`. Prefer signed session or API keys. |

Session mint: `POST /v1/auth/challenge` then `POST /v1/auth/session` with
`personal_sign` signature. Nonces are stored in the database.

---

## Admin

| Variable | Default | Required | Description |
|----------|---------|----------|-------------|
| `ADMIN_SECRET` | empty | **yes (prod)** | ≥16 chars; header `x-admin-secret` / Admin UI field |
| `ADMIN_WALLETS` | empty | local | Comma-separated `0x…` ops wallets |

**Behavior:**

1. If `ADMIN_SECRET` is set (≥16): only requests with that secret are admin (wallet list ignored for auth).
2. If `ADMIN_SECRET` is unset: any connected wallet listed in `ADMIN_WALLETS` gets `isAdmin: true` (local/dev only — do not use alone in production).

There is **no hardcoded admin wallet** in the codebase. Put your Reown address in `ADMIN_WALLETS` for local admin, e.g.:

```bash
ADMIN_WALLETS=0xYourConnectedWallet
ADMIN_SECRET=
```

---

## Console development

| Variable | Default | Description |
|----------|---------|-------------|
| `VITE_DEV_PORT` | `5174` | Vite dev port |
| `VITE_DEV_API_PROXY` | `http://127.0.0.1:3040` | API the dev server proxies to |

---

## MCP / agent CLI (`apps/mcp`)

| Variable | Default | Required | Description |
|----------|---------|----------|-------------|
| `ADS_API_BASE` | `http://127.0.0.1:3040/api/ads` | no | API prefix for tools |
| `ADS_WALLET` | — | for funded calls | Wallet address |
| `ADS_API_KEY` | — | optional | `sk_ads_…` from advertiser API keys |

---

## Production checklist

Invalid production security, settlement, origin, address, or payment numeric
settings fail during API startup rather than being deferred to the first
request.

- [ ] `NODE_ENV=production`
- [ ] `SETTLEMENT_ADAPTER=base-usdc` (never `mock`); leave `ALLOW_MOCK_SETTLEMENT` unset
- [ ] `HOST=127.0.0.1` + TLS reverse proxy (or managed host)
- [ ] `CORS_ORIGINS` exact prod origins only
- [ ] Every app in `ADS_PUBLISHER_APP_IDS` has an `ADS_APP_ORIGINS` entry or a secret
- [ ] `TRUST_PROXY=1` behind the reverse proxy
- [ ] `ADS_TREASURY_ADDRESS` real receive wallet
- [ ] `ADMIN_SECRET` long random; do not rely on `ADMIN_WALLETS` alone
- [ ] `PUBLIC_SITE_URL`, `REOWN_PROJECT_ID`, `OPERATOR_NAME`, `CONTACT_EMAIL`
- [ ] `DATA_DIR` on persistent volume
- [ ] Back up `DATA_DIR` (database, media, waitlist)

See also [DEPLOY.md](./DEPLOY.md), [SECURITY.md](./SECURITY.md), [X402.md](./X402.md).
