# Contributing

Thanks for improving this **open-source ad network framework**.

## Setup

```bash
cp .env.example .env
# Optional demo without chain:
# SETTLEMENT_ADAPTER=mock ALLOW_MOCK_SETTLEMENT=1
npm install --legacy-peer-deps
npm run dev
```

See [docs/ENV.md](docs/ENV.md) and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Guidelines

1. **No operator specifics** — Names, domains, logos and addresses are run-time settings, never code.
2. **Adapters** — New chains/tokens go behind `SettlementAdapter`, not hard-coded in the router.
3. **Tests** — Add unit tests next to pure logic when practical (`packages/ads`, `apps/api/src/*`).
4. **Secrets** — Never commit `.env` or real keys.
5. **API stability** — Prefer additive OpenAPI changes; document breaking changes in CHANGELOG.

## PR checklist

- [ ] `npm run typecheck` (or workspace typechecks) passes
- [ ] `npm test` passes
- [ ] `npm run check:env` passes
- [ ] `npm run audit` passes
- [ ] Docs updated if env or public API changed
- [ ] No operator-specific values in code or docs

## Code of conduct

See [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).
