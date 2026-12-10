/** Fallback limiter for hosts that do not pass a shared one (tests, embeds). */
const publicBuckets = new Map<string, number[]>()
let publicBucketCalls = 0
/** Longest window among callers (waitlist is 1h); used only for global GC. */
const PUBLIC_PRUNE_MAX_WINDOW_MS = 60 * 60 * 1000
export function allowPublicWrite(
  key: string,
  limit: number,
  windowMs: number,
): boolean {
  const now = Date.now()
  publicBucketCalls++
  if (publicBucketCalls % 100 === 0 || publicBuckets.size > 10_000) {
    for (const [k, ts] of publicBuckets) {
      const recent = ts.filter((t) => now - t < PUBLIC_PRUNE_MAX_WINDOW_MS)
      if (recent.length === 0) publicBuckets.delete(k)
      else if (recent.length !== ts.length) publicBuckets.set(k, recent)
    }
  }
  const times = (publicBuckets.get(key) ?? []).filter((t) => now - t < windowMs)
  if (times.length === 0) {
    publicBuckets.delete(key)
  }
  if (times.length >= limit) {
    if (times.length === 0) publicBuckets.delete(key)
    else publicBuckets.set(key, times)
    return false
  }
  times.push(now)
  publicBuckets.set(key, times)
  return true
}
