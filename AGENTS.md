# AGENTS.md

Short guide for coding agents working in this repo.

## Layout

| Path | Role |
|------|------|
| `packages/ads` | The published SDK `taffy-ads`: client, React slots, embed, Hono router, stores |
| `apps/api` | Host server: routes, payments, review, admin |
| `apps/web` | Home page and console (Vite) |
| `apps/mcp` | Agent tools over stdio |
| `docs/` | Operator docs and legal templates, served at `/docs/` |
| `deploy/` | Container deployment |

## Commands

```bash
npm install --legacy-peer-deps
npm test
npm run typecheck
npm run build
npm run dev          # api + web
```

## Money rules (hard)

- Top-ups (payment orders and x402) credit **only** via `store.claimAndCredit`.
- Bill only in `confirmView` / `settleClick`, with rules shared through `store/rules.ts`. Never bill at serve time.
- **Never** mark a tx claimed without crediting the balance in the same atomic unit.
- The SQL `claimed_topups` table is the record of claims.
- Admin balance tweaks may use `creditAdvertiser` / `debitAdvertiser`; payment claims must not.

## Production / secrets

- `ADMIN_SECRET` ≥16 chars in production; do not rely on `ADMIN_WALLETS` alone.
- `SETTLEMENT_ADAPTER=mock` requires `ALLOW_MOCK_SETTLEMENT=1` and is forbidden when `NODE_ENV=production`.
- `AUTH_ALLOW_HEADER_USER` never in production (ignored when `NODE_ENV=production`).
- Never commit secrets. `.env` is gitignored; only `.env.example` + docs.

## Conventions

- Apps import public `taffy-ads/...` exports only (see `packages/ads/package.json`).
- No operator names, domains or addresses in code or docs; they are run-time settings.
- A new environment variable goes in `.env.example` and `docs/ENV.md` (`npm run check:env`).
- Prefer small conventional commits.
