# Run it as your own network

Everything that names the operator is a run-time setting, so the same build or
container image serves any network. See [ENV.md](./ENV.md) for the full list.

```bash
NETWORK_NAME="Example Ads"
PUBLIC_SITE_URL=https://ads.example.com
BRAND_TAGLINE="Reach Example's readers."
BRAND_ACCENT="#ffb020"
BRAND_LOGO_URL=https://example.com/logo.png
OPERATOR_NAME="Example Ltd"
CONTACT_EMAIL=ads@example.com
REOWN_PROJECT_ID=...
ADS_PUBLISHER_APP_IDS=blog,chat
ADS_APP_ORIGINS=blog=https://blog.example.com,chat=https://chat.example.com
ADS_TREASURY_ADDRESS=0x...
```

The home page lists the apps in `ADS_PUBLISHER_APP_IDS`.

## Legal pages

`docs/TERMS.md`, `PRIVACY.md`, `ACCEPTABLE_USE.md` and `LEGAL.md` are templates.
`{{siteName}}`, `{{operator}}` and `{{contact}}` are filled in when the server
sends them. They are a starting point, not legal advice: have them reviewed for
your business and jurisdiction before taking money.

## Another token or chain

Add an adapter in `apps/api/src/settlement.ts`.
