import { validateOutboundUrl } from './outbound-url.js'

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

const cases: Array<{ name: string; url: string }> = [
  { name: 'private IPv4', url: 'https://192.168.1.1/a.png' },
  { name: 'loopback IPv4', url: 'https://127.0.0.1/a.png' },
  { name: 'link-local IPv4', url: 'https://169.254.169.254/a.png' },
  { name: 'loopback IPv6', url: 'https://[::1]/a.png' },
  { name: 'URL credentials', url: 'https://user:pass@example.com/a.png' },
  { name: 'plain HTTP', url: 'http://example.com/a.png' },
]

for (const item of cases) {
  const error = await validateOutboundUrl(item.url)
  assert(error, `${item.name}: was allowed`)
  console.log(`ok  ${item.name}`)
}

console.log(`outbound-url.test.ts: all ${cases.length} passed`)
