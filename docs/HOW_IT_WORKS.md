# How Taffy works

Serving, billing, publisher earnings and the limits that keep them honest.

## Roles

| Role | What they do |
|------|--------------|
| **Advertiser** | Funds a balance in USDC, creates campaigns and creatives |
| **First-party app** | The operator's own app, listed in `ADS_PUBLISHER_APP_IDS` |
| **Third-party publisher** | Someone else's site; applies, is approved, earns a share |
| **Operator** | Reviews creatives, approves publishers, sends payouts |
| **House** | Free internal promos (`house: true`), never billed |

## Placements

`sidebar` (strip in app chrome), `native_feed` (card in a grid) and
`llm_thinking` (a line shown while a model is generating). Operators can allow
more ids. Keep ads out of the conversation itself.

## Flow

```
GET  /v1/serve?appId=&placement=   pick a creative, record an unbilled impression
POST /v1/view  { impressionId }    ad was at least half visible for 1s → bill CPM
GET  /v1/r/{impressionId}          redirect to the advertiser → bill CPC
```

**Serving never costs the advertiser anything.** The SDK sends the view for you
and uses the redirect as the link target, so middle-click and popup blockers
behave normally. `POST /v1/click` exists for in-app links that must not leave
the page.

## What bills

An event bills only if all of these hold:

- the impression exists and has not already billed that event;
- it comes from the same visitor the ad was served to;
- it is at least 1 second after serving and within 24 hours;
- the caller does not look like a bot or a prefetch;
- the visitor is under the daily cap for that campaign (5 views, 1 click);
- the campaign has budget and the advertiser has balance.

A visitor is a keyed hash of their network (IPv6 grouped by /64) that changes
daily. Raw IP addresses are not stored.

## Eligibility

A creative can be served when it is active and approved, its campaign is active,
targets this `appId` and placement, is within budget, and is either house or
funded. One eligible creative is picked, weighted by `creative.weight`.

## Creative review

New paid creatives are `pending`. So is any edit to the title, body, link, image
or thinking text. The operator approves or rejects. On approval the image is
downloaded (PNG, JPEG, GIF or WebP, up to 1 MB) and served by Taffy, so it
cannot change afterwards and advertisers never see your visitors' IP addresses.
The page a link leads to is outside Taffy's control; check it when reviewing.

## Who may serve

- **Browser embeds** need only the `appId`. The `Origin` header must be one
  registered for that app.
- **Server proxies** sign requests with the app's secret and, for first-party
  apps, forward the visitor's IP inside the signature.
- **Third-party publishers** embed from the browser. A forwarded IP from them is
  ignored, because they could invent visitors.

## Money

1. An advertiser opens a payment order and sends exactly that amount of USDC on
   Base from their wallet. After 10 confirmations it is credited.
2. Each billed event moves money from the advertiser balance to campaign spend.
3. For a third-party publisher, their share is added to an earnings ledger per
   campaign and day.
4. Earnings are held (14 days by default). The operator can reverse a range for
   invalid traffic, which refunds the advertisers.
5. The operator pays from their own wallet and records the transaction hash.
   The server holds no private keys.

## API

| Method | Path | Auth |
|--------|------|------|
| GET | `/v1/config`, `/v1/serve`, `/v1/embed.js`, `/v1/r/{id}` | public |
| POST | `/v1/view`, `/v1/click` | public |
| POST | `/v1/payments/orders`, `/v1/payments/orders/{id}/confirm` | wallet session or API key |
| POST | `/v1/x402/top-up` | the on-chain payment itself |
| GET/POST | `/v1/advertiser/…` | wallet session or API key |
| POST/GET | `/v1/publisher/apply`, `/v1/publisher/me` | wallet session |
| GET/POST/PATCH | `/v1/admin/…` | admin secret |

Rate limits per IP: 120 serves, 120 views and 60 clicks a minute.

## Limits of these protections

They stop one machine from draining a campaign and stop unseen ads from billing.
They do not stop someone with many IP addresses and a real browser. Daily
budgets bound the damage, and the payout hold gives you time to look at a
publisher's traffic before paying.

See also [PRICING.md](./PRICING.md) and [SECURITY.md](./SECURITY.md).
