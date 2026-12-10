/**
 * Waitlist: publishers (apps that want inventory) + purchasers (advertisers).
 */
import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'

export type WaitlistRole = 'publisher' | 'purchaser'

export type WaitlistEntry = {
  id: string
  role: WaitlistRole
  email: string
  name?: string
  /** Site / product name (publishers) or brand (purchasers) */
  project?: string
  note?: string
  wallet?: string
  createdAt: string
}

type Db = { entries: WaitlistEntry[] }

function dataDir() {
  return process.env.DATA_DIR ?? path.join(process.cwd(), 'data')
}

function filePath() {
  return path.join(dataDir(), 'waitlist.json')
}

function read(): Db {
  const p = filePath()
  if (!fs.existsSync(p)) return { entries: [] }
  const text = fs.readFileSync(p, 'utf8')
  if (!text.trim()) return { entries: [] }
  try {
    const raw = JSON.parse(text) as Partial<Db>
    return { entries: Array.isArray(raw.entries) ? raw.entries : [] }
  } catch {
    throw new Error('waitlist corrupt: invalid JSON')
  }
}

function write(db: Db) {
  const dir = dataDir()
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
  const p = filePath()
  if (fs.existsSync(p)) {
    try {
      fs.copyFileSync(p, `${p}.bak`)
    } catch {
      /* ignore */
    }
  }
  const tmp = `${p}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2), 'utf8')
  fs.renameSync(tmp, p)
}

function normalizeEmail(email: string) {
  return email.trim().toLowerCase()
}

export function addWaitlistEntry(input: {
  role: WaitlistRole
  email: string
  name?: string
  project?: string
  note?: string
  wallet?: string
}): { entry: WaitlistEntry; created: boolean } {
  const email = normalizeEmail(input.email)
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('valid email required')
  }
  if (input.role !== 'publisher' && input.role !== 'purchaser') {
    throw new Error('role must be publisher or purchaser')
  }

  const db = read()
  const existing = db.entries.find(
    (e) => e.email === email && e.role === input.role,
  )
  if (existing) {
    return { entry: existing, created: false }
  }

  const entry: WaitlistEntry = {
    id: `wl_${randomUUID().replace(/-/g, '').slice(0, 12)}`,
    role: input.role,
    email,
    name: input.name?.trim() || undefined,
    project: input.project?.trim() || undefined,
    note: input.note?.trim()?.slice(0, 500) || undefined,
    wallet: input.wallet?.trim().toLowerCase() || undefined,
    createdAt: new Date().toISOString(),
  }
  db.entries.unshift(entry)
  write(db)
  return { entry, created: true }
}

export function listWaitlist(role?: WaitlistRole): WaitlistEntry[] {
  const all = read().entries
  if (!role) return all
  return all.filter((e) => e.role === role)
}

export function waitlistCounts(): {
  total: number
  publishers: number
  purchasers: number
} {
  const all = read().entries
  return {
    total: all.length,
    publishers: all.filter((e) => e.role === 'publisher').length,
    purchasers: all.filter((e) => e.role === 'purchaser').length,
  }
}
