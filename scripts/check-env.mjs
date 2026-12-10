// Every environment variable the code reads must be listed in the reference.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8')
const reference = read('.env.example') + read('docs/ENV.md')

const sources = execFileSync(
  'git',
  ['ls-files', '--cached', '--others', '--exclude-standard', 'apps', 'packages'],
  { cwd: root, encoding: 'utf8' },
)
  .split('\n')
  .filter((file) => /\.(ts|tsx|mjs)$/.test(file) && !file.includes('.test.'))
  .filter((file) => fs.existsSync(path.join(root, file)))

const names = new Set()
const patterns = [
  /process\.env\.([A-Z][A-Z0-9_]*)/g,
  /\b(?:setting|positive|readEnv)\(\s*['"]([A-Z][A-Z0-9_]*)/g,
  /\benv\.([A-Z][A-Z0-9_]*)/g,
]
for (const file of sources) {
  for (const pattern of patterns) {
    for (const match of read(file).matchAll(pattern)) names.add(match[1])
  }
}
const missing = [...names].filter((name) => !reference.includes(name)).sort()
assert.deepEqual(missing, [], `add to .env.example or docs/ENV.md: ${missing.join(', ')}`)
console.log(`environment reference covers all ${names.size} variables`)
