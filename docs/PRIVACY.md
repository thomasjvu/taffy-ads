# Privacy Policy — {{siteName}}

**Last updated:** 2026-07-15

This policy describes how {{siteName}} (“Service”) handles information when you use our website, console, APIs, or publisher embeds.

## 1. Who we are

{{siteName}} is operated by {{operator}}.

## 2. Data we process

| Category | Examples | Why |
|----------|---------|-----|
| **Wallet / account** | Wallet address, session cookie, optional API key metadata | Auth, balances, campaigns |
| **Campaign data** | Campaigns, creatives, bids, budgets, hrefs | Deliver and bill ads |
| **Payment data** | Tx hashes, claimed top-ups, amounts, chain ids | Verify funding; prevent double-claim |
| **Ad events** | Impressions, views, clicks, appId, placement, timestamps, billed amounts, a daily keyed hash of the visitor's network (not the IP address) | Billing, analytics, fraud |
| **Waitlist** | Email, name, project, role, note | Early access |
| **Technical** | IP address, user-agent, rate-limit counters | Security, abuse prevention |
| **Admin ops** | Admin secret usage logs (operational) | Network operations |

We do **not** intentionally collect government IDs or card numbers. Payments are **on-chain stablecoins**, not card rails.

## 3. How we use data

- Provide serve/click, balances, and console features  
- Prevent fraud, abuse, and policy violations  
- Comply with law and enforce Terms / Acceptable Use  
- Improve reliability and documentation  

We do **not** sell personal information as a business model.

## 4. Sharing

We may share data with:

- **Infrastructure providers** (hosting, RPC, analytics if configured) under contract  
- **Publishers / advertisers** only as needed to operate campaigns (e.g. aggregate stats)  
- **Authorities** when legally required (including CSAM reporting obligations)  
- **Successors** in a merger or asset transfer with notice where required  

## 5. Cookies & local storage

- Session cookies for console auth  
- Local preferences (e.g. sidebar collapsed)  
- Wallet connection state via Reown / browser wallets  

Public serve/click from cross-origin publishers typically use `credentials: omit` (no cookies).

## 6. Retention

- Network ledger & claims: retained while the Service operates and for legitimate legal/accounting needs  
- Rate-limit buckets: retained while their SQL rows are active; stale buckets are periodically pruned
- Waitlist: until removed or Service shutdown  
- You may request deletion of waitlist email where applicable; blockchain txs are public and cannot be erased by us  

## 7. Security

We use TLS in production, access controls for admin, and claim-idempotency for payments. No method is 100% secure. Report issues via responsible channels.

## 8. Children

The Service is **not directed to children under 13** (or higher age where required). Sexual content involving minors is strictly prohibited (see Acceptable Use). Publishers must apply their own age gates.

## 9. International transfers

Data may be processed in regions where we or our processors operate. Use of the Service means you understand those transfers.

## 10. Your choices

- Disconnect wallet / log out  
- Stop embedding the SDK  
- Request waitlist removal  
- For agents: rotate API keys when available  

## 11. Changes

We will update this page and the “Last updated” date when material changes occur.

## 12. Contact

Privacy requests: {{contact}}.
