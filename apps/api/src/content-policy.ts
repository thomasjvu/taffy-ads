/**
 * Lightweight creative policy checks (not a full classifier).
 * Enforces hard bans: CSAM/minors, obvious hate/abuse markers, scams.
 * Mature/NSFW is allowed when not otherwise prohibited.
 */

const BLOCKED: { re: RegExp; code: string; message: string }[] = [
  {
    re: /\b(csam|child\s*porn|child\s*sex|pedo(phile)?|preteen|underage\s*sex|loli(ta)?\s*sex|shotacon)\b/i,
    code: 'POLICY_CSAM',
    message: 'Content involving minors or CSAM is prohibited',
  },
  {
    re: /\b(kill\s+all\s+\w+|white\s*power|holocaust\s*deny|gas\s*the\s*\w+)\b/i,
    code: 'POLICY_HATE',
    message: 'Hate or violent extremist content is prohibited',
  },
  {
    re: /\b(free\s*crypto\s*giveaway|seed\s*phrase|connect\s*wallet\s*to\s*claim|double\s*your\s*(eth|btc|usdc|usdg))\b/i,
    code: 'POLICY_SCAM',
    message: 'Scam / phishing patterns are prohibited',
  },
  {
    re: /\b(non[-\s]?consensual\s+(nude|porn)|revenge\s*porn)\b/i,
    code: 'POLICY_ABUSE',
    message: 'Non-consensual intimate content is prohibited',
  },
]

export type PolicyResult =
  | { ok: true }
  | { ok: false; code: string; message: string }

export function checkCreativePolicy(parts: {
  title?: string
  body?: string
  href?: string
  thinkingText?: string
}): PolicyResult {
  const text = [parts.title, parts.body, parts.href, parts.thinkingText]
    .filter(Boolean)
    .join('\n')
  if (!text.trim()) return { ok: true }
  for (const rule of BLOCKED) {
    if (rule.re.test(text)) {
      return { ok: false, code: rule.code, message: rule.message }
    }
  }
  return { ok: true }
}
