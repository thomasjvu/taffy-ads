# Security notes

## Trust model

| Surface | Trust |
|---------|-------|
| **Serve / view / click** | Public. Billing rules, origin checks and rate limits apply. |
| **Console** | Wallet `personal_sign` over a one-time server challenge, then an httpOnly session cookie. |
| **Agents** | API keys for advertiser calls; x402 credits only after an on-chain check. |
| **Publishers** | Browser origin, or an HMAC signature from their server. Third parties need approval. |
| **Admin** | `ADMIN_SECRET`; `ADMIN_WALLETS` only when no secret is set (local). |
| **Payments** | USDC on Base against a payment order. |

## What is enforced

### Billing

- Nothing is billed at serve time. CPM bills a reported view, CPC a click.
- Each impression bills at most once, only for the visitor it was served to,
  between 1 second and 24 hours after serving.
- Daily caps per visitor and campaign: 5 views, 1 click.
- Bots (including an empty user agent) and prefetches never bill. `HEAD` on a
  click link never bills.
- Per IP: 120 serves, 120 views, 60 clicks a minute.
- Money is stored as six-decimal micro-USD integers.

### Payments

- The order fixes payer, amount and treasury before money moves.
- The transfer must match exactly, be on the right chain and canonical block,
  have 10 confirmations, and be mined while the order was open.
- One transaction credits once.
- A mixed-case treasury address with a bad checksum disables payments.
- The server holds no private keys. Payouts are sent by the operator.

### Creatives

- Paid ads link to `https` only and run after human review; edits reset review.
- Approval is bound to what the reviewer saw.
- Images are copied to Taffy after a type check by content (no SVG), fetched
  through a guard that refuses private and reserved addresses.
- The SDK builds ad DOM from text nodes, never HTML from creative fields.

### Accounts and server

- One-time sign-in nonces; a session cookie and `x-wallet-address` must agree.
- Production ignores a bare wallet header and refuses mock settlement.
- `nosniff`, referrer, permissions and HSTS headers.

## What is not prevented

| Risk | Notes |
|------|-------|
| **Distributed click fraud** | A botnet or residential proxies with real browsers can pass every check. Bound it with daily budgets, review publisher traffic before payout, and reverse invalid earnings. |
| **A first-party proxy that lies** | Whoever holds a first-party secret can forward invented IPs. Keep those secrets on servers you control. |
| **Operator fraud on views** | A publisher can run the SDK on hidden or stacked placements. Visibility is measured in the visitor's browser and can be faked. Approve publishers by hand. |
| **Landing page swaps** | The advertiser controls the page behind the link after approval. |
| **DNS rebinding on image fetch** | The address check and the fetch resolve separately. Only an admin approval triggers a fetch. |
| **Origin headers outside browsers** | Any script can send one; the billing rules are what protect money. |

## Rate-limit IP

Without `TRUST_PROXY` the TCP peer is used and client headers are ignored. With
`TRUST_PROXY=1` the last `X-Forwarded-For` hop is used (`TRUST_PROXY=2` for two
proxies), so only enable it behind
a proxy that overwrites that header.

## Checklist

- [ ] `ADMIN_SECRET` of 16+ characters
- [ ] `SETTLEMENT_ADAPTER` is not `mock`; `ALLOW_MOCK_SETTLEMENT` unset
- [ ] Every app has an origin or a secret
- [ ] TLS proxy, `HOST=127.0.0.1`, `TRUST_PROXY=1`
- [ ] Treasury is a wallet nothing else is paid into
- [ ] Daily budgets set on paid campaigns; spend and click rates watched
- [ ] Backups restore: see [OPERATIONS.md](./OPERATIONS.md)
