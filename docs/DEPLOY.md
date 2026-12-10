# Deploy

One Node process serves the API and the console. It keeps everything in one
SQLite file, so run exactly one instance.

## With Docker

```bash
cp .env.example .env          # fill in the settings below
docker compose -f deploy/docker-compose.yml --env-file .env up -d --build
```

The compose file publishes no port. A Cloudflare Tunnel (`TUNNEL_TOKEN`) carries
traffic to `http://app:3040`, which gives HTTPS and each visitor's address
without opening the host. If you use another reverse proxy, publish port 3040 to
it alone and set `TRUST_PROXY` to the number of proxies in front.

## Without Docker

```bash
npm ci --legacy-peer-deps
npm run build
npm start
```

## Settings

| Variable | Purpose |
|----------|---------|
| `PUBLIC_SITE_URL` | `https://` address of this server |
| `CORS_ORIGINS` | The same origin |
| `ADS_PUBLISHER_APP_IDS` | Your apps |
| `ADS_APP_ORIGINS` | The sites each app serves from |
| `ADS_TREASURY_ADDRESS` | Receives USDC on Base. Use a wallet nothing else is paid into |
| `ADMIN_SECRET` | 16+ characters, for review and payouts |
| `REOWN_PROJECT_ID` | Wallet sign-in; allow your domain in the Reown project |
| `OPERATOR_NAME`, `CONTACT_EMAIL` | Printed in the legal pages |

Everything else is in [ENV.md](./ENV.md). Production refuses to start without a
strong admin secret, a valid treasury address, exact console origins, and an
origin or secret for every app. `/api/ready` checks the database.

## Checklist

- [ ] Treasury address checked character by character; send a small top-up first
- [ ] The server is reachable only through your proxy or tunnel
- [ ] The data volume is backed up (database and `media/`) and a restore tried
- [ ] Someone checks the review queue

See also [SECURITY.md](./SECURITY.md) and [OPERATIONS.md](./OPERATIONS.md).
