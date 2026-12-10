/**
 * Load monorepo root `.env` before any other module reads process.env.
 * Import this file first from `index.ts`.
 */
import { config as loadEnv } from 'dotenv'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
loadEnv({ path: path.join(root, '.env') })
// Optional override: apps/api/.env
loadEnv({ path: path.join(root, 'apps/api/.env') })
loadEnv()

// Compose and CI pass unset settings through as empty strings.
for (const [name, value] of Object.entries(process.env)) {
  if (value === '') delete process.env[name]
}
