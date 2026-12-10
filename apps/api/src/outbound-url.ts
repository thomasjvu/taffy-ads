import dns from 'node:dns/promises'
import net from 'node:net'

type ParsedAddress = { address: string; family: number }

function ipv4ToBigInt(address: string): bigint | null {
  const parts = address.split('.')
  if (parts.length !== 4 || parts.some((part) => !/^\d+$/.test(part))) return null
  const octets = parts.map(Number)
  if (octets.some((octet) => octet < 0 || octet > 255)) return null
  return (
    (BigInt(octets[0]!) << 24n) |
    (BigInt(octets[1]!) << 16n) |
    (BigInt(octets[2]!) << 8n) |
    BigInt(octets[3]!)
  )
}

function ipv6ToBigInt(address: string): bigint | null {
  const lower = address.toLowerCase()
  const parts = lower.split('::')
  if (parts.length > 2) return null
  const left = parts[0] ? parts[0].split(':') : []
  const right = parts.length === 2 && parts[1] ? parts[1].split(':') : []
  const expanded = [...left]
  const missing = 8 - left.length - right.length
  if (missing < 0) return null
  if (parts.length === 2) expanded.push(...Array.from({ length: missing }, () => '0'))
  expanded.push(...right)
  if (expanded.length !== 8 || expanded.some((part) => !/^[0-9a-f]{1,4}$/.test(part))) return null
  return expanded.reduce((value, part) => (value << 16n) | BigInt(`0x${part}`), 0n)
}

function inRange(value: bigint, start: bigint, prefixLength: number, bits: number): boolean {
  const mask = ((1n << BigInt(bits)) - 1n) ^ ((1n << BigInt(bits - prefixLength)) - 1n)
  return (value & mask) === (start & mask)
}

function isPrivateOrReservedAddress(address: string): boolean {
  const mapped = address.toLowerCase().match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/)?.[1]
  const ipv4 = mapped ?? (net.isIPv4(address) ? address : null)
  if (ipv4) {
    const value = ipv4ToBigInt(ipv4)
    if (value == null) return true
    const ranges: Array<[bigint, number]> = [
      [0x00000000n, 8], // unspecified/current network
      [0x0a000000n, 8], // RFC1918
      [0x64400000n, 10], // shared address space
      [0x7f000000n, 8], // loopback
      [0xa9fe0000n, 16], // link local / cloud metadata
      [0xac100000n, 12], // RFC1918
      [0xc0000000n, 24], // IETF protocol assignments
      [0xc0000200n, 24], // TEST-NET-1
      [0xc0a80000n, 16], // RFC1918
      [0xc6120000n, 15], // benchmarking
      [0xc6336400n, 24], // TEST-NET-2
      [0xcb007100n, 24], // TEST-NET-3
      [0xe0000000n, 4], // multicast/reserved
    ]
    return ranges.some(([start, prefix]) => inRange(value, start, prefix, 32))
  }

  if (!net.isIPv6(address)) return true
  const value = ipv6ToBigInt(address)
  if (value == null) return true
  const ranges: Array<[string, number]> = [
    ['::', 128],
    ['::1', 128],
    ['fc00::', 7], // unique local
    ['fe80::', 10], // link local
    ['ff00::', 8], // multicast
    ['2001:db8::', 32], // documentation
    ['2001:2::', 48], // benchmarking
    ['2001:10::', 28], // ORCHIDv2
  ]
  return ranges.some(([start, prefix]) => {
    const startValue = ipv6ToBigInt(start)
    return startValue != null && inRange(value, startValue, prefix, 128)
  })
}

function hostError(hostname: string): string | null {
  const lower = hostname.toLowerCase().replace(/\.$/, '')
  if (!lower || lower === 'localhost' || lower.endsWith('.localhost') || lower.endsWith('.local')) {
    return 'hostname is not a public endpoint'
  }
  if (net.isIP(lower) && isPrivateOrReservedAddress(lower)) {
    return 'hostname resolves to a private or reserved address'
  }
  return null
}

export async function validateOutboundUrl(value: string): Promise<string | null> {
  let parsed: URL
  try {
    parsed = new URL(value)
  } catch {
    return 'invalid URL'
  }
  if (parsed.protocol !== 'https:') return 'URL must use HTTPS'
  if (parsed.username || parsed.password) return 'URL credentials are not allowed'
  const directError = hostError(parsed.hostname)
  if (directError) return directError

  let addresses: ParsedAddress[]
  try {
    addresses = await dns.lookup(parsed.hostname, { all: true, verbatim: true })
  } catch {
    return 'hostname could not be resolved'
  }
  if (!addresses.length || addresses.some((entry) => isPrivateOrReservedAddress(entry.address))) {
    return 'hostname resolves to a private or reserved address'
  }
  return null
}

export async function guardedOutboundFetch(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
  const error = await validateOutboundUrl(url)
  if (error) throw new Error(`blocked outbound URL: ${error}`)
  return fetch(input, { ...init, redirect: 'error' })
}
