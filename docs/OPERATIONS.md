# Operations runbook

This is the release and incident runbook for operators. It complements
[ENV.md](./ENV.md), [DEPLOY.md](./DEPLOY.md), and [SECURITY.md](./SECURITY.md).

## Topology

One API process with SQLite. The ledger, payment orders, auth state
and rate limits are in one file. Do not run two API processes
against it.

## Release gate

Run from a clean checkout with Node 22–26:

```bash
npm ci --legacy-peer-deps
npm run audit
npm run typecheck
npm test
npm run build
npm pack -w taffy-ads --dry-run
```

The SDK tarball must install with ordinary `npm install` and expose the public
entry points listed in the `packages/ads/package.json` manifest.
Do not publish a tarball that contains `src/`, tests, or secrets.

## Deployment

1. Copy `.env.example` to a secret-managed production environment.
2. Set a real `ADMIN_SECRET`, exact `CORS_ORIGINS`, an origin or secret per
   app, `SETTLEMENT_ADAPTER=base-usdc`, and the treasury address.
3. Set `PUBLIC_SITE_URL`, `REOWN_PROJECT_ID`, `OPERATOR_NAME` and `CONTACT_EMAIL`.
4. Put the API behind TLS and a reverse proxy. Keep `HOST=127.0.0.1` unless
   the host firewall and proxy topology require another bind address.
5. Run `npm run typecheck`, `npm test`, and `npm run build` on the target host.
6. Start the API and wait for both endpoints:

```bash
curl -fsS https://ads.example.com/api/health
curl -fsS https://ads.example.com/api/ready
```

`/api/health` describes configuration; `/api/ready` verifies the ledger and
shared operational state can answer queries.

On `SIGINT` or `SIGTERM`, the API stops accepting new connections, drains the
HTTP server, closes the ledger/shared-state adapters, and exits. Give
the process manager enough termination grace (30 seconds is a reasonable
starting point) before force-killing it.

## Backups and restore drills

Use SQLite's online backup, and copy `media/` with it:

```bash
sqlite3 "$SQLITE_PATH" ".backup '$BACKUP_DIR/ads.sqlite'"
tar -czf "$BACKUP_DIR/ads-data-$(date -u +%Y%m%dT%H%M%SZ).tgz" -C "$DATA_DIR" .
```

Store backups encrypted and restore them into a fresh `DATA_DIR` to test them;
never experiment on the only live copy.

## Review and payouts

- **Creatives:** check the Admin review queue. Open links in a clean browser.
- **Publishers:** approve only sites you have looked at. Compare their views and
  clicks with what the site could plausibly get.
- **Invalid traffic:** reverse the affected days before paying
  (`POST /v1/admin/publishers/{appId}/reversals`). Advertisers are refunded.
- **Payouts:** send USDC from your own wallet, then record the transaction hash
  in Admin. Check the publisher's wallet address before sending.

## Incident response

1. Preserve logs, the database backup, deployment version, and relevant request
   IDs before changing state.
2. If credentials may be exposed, rotate `ADMIN_SECRET`, publisher HMAC
   secrets, and affected API keys. Revoke compromised API keys from the console
   or database under an approved maintenance procedure.
3. If payment verification or ledger integrity is uncertain, stop the API
   writer, disable public traffic at the proxy, and do not mark claims by hand.
   Claims must go through `claimAndCredit` after chain verification.
4. Restore into a fresh staging instance, verify balances and claimed top-ups,
   then document the production decision.

## Before public launch

The tests cannot prove these. Check and record each one:

- a small real USDC top-up on Base, console and x402;
- a restore drill from a backup;
- TLS, proxy headers (`TRUST_PROXY`), secret storage, alerting and log retention;
- alerts on unusual spend, clicks and views;
- legal entity, contact, privacy retention and jurisdiction in the legal pages.
