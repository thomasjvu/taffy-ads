// `npm audit` for runtime dependencies, minus advisories we have looked at and
// cannot fix yet. Anything else high or critical fails the build.
import { execFileSync } from 'node:child_process'

const ACCEPTED = {
  // The wallet libraries (viem, Reown, x402) still pin zod 3. We never validate
  // untrusted collections with their copy; our own input checks use zod 4.
  'https://github.com/advisories/GHSA-mrhx-c7xc-m3w5': 'zod 3 inside wallet libraries',
}

function audit() {
  try {
    return execFileSync('npm', ['audit', '--omit=dev', '--json'], { encoding: 'utf8' })
  } catch (error) {
    // npm exits non-zero when it finds anything; the report is still on stdout.
    return error.stdout
  }
}

const { vulnerabilities } = JSON.parse(audit())
if (!vulnerabilities) throw new Error('npm audit returned no report')

const found = new Map()
for (const entry of Object.values(vulnerabilities)) {
  for (const advisory of entry.via) {
    if (typeof advisory !== 'object') continue
    if (!['high', 'critical'].includes(advisory.severity)) continue
    if (!(advisory.url in ACCEPTED)) found.set(advisory.url, `${advisory.name}: ${advisory.title}`)
  }
}

for (const [url, title] of found) console.error(`${title}\n  ${url}`)
console.log(`${found.size} high or critical advisories (${Object.keys(ACCEPTED).length} accepted)`)
process.exitCode = found.size ? 1 : 0
