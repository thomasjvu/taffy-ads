import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createSharedStateStore } from './shared-state.js'

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ads-shared-state-'))
const sqlitePath = path.join(dataDir, 'ads.sqlite')
const first = await createSharedStateStore({
  adapter: 'sqlite',
  dataDir,
  sqlitePath,
})
const second = await createSharedStateStore({
  adapter: 'sqlite',
  dataDir,
  sqlitePath,
})

try {
  await first.putSession('session-hash', {
    address: '0x1111111111111111111111111111111111111111',
    chainId: 4663,
    expiresAt: Date.now() + 60_000,
  })
  assert.equal((await second.getSession('session-hash'))?.chainId, 4663)

  await second.putChallenge({
    address: '0x1111111111111111111111111111111111111111',
    nonce: 'nonce-1',
    message: 'auth\nNonce: nonce-1',
    issuedAt: new Date().toISOString(),
    expiresAt: Date.now() + 60_000,
  })
  assert.ok(await first.getChallenge('nonce-1'))
  assert.equal(await first.consumeChallenge('nonce-1', Date.now()), true)
  assert.equal(await second.consumeChallenge('nonce-1', Date.now()), false)

  await first.putApiKey({
    id: 'key_1',
    hash: 'hash-1',
    prefix: 'sk_ads_test',
    wallet: '0x1111111111111111111111111111111111111111',
    scope: 'read',
    createdAt: new Date().toISOString(),
  })
  assert.equal((await second.resolveApiKey('hash-1'))?.scope, 'read')
  assert.equal(
    await first.revokeApiKey(
      'key_1',
      '0x1111111111111111111111111111111111111111',
      new Date().toISOString(),
    ),
    true,
  )
  assert.equal(await second.resolveApiKey('hash-1'), null)

  assert.equal(await first.allowRateLimit('shared-bucket', 2, 60_000), true)
  assert.equal(await second.allowRateLimit('shared-bucket', 2, 60_000), true)
  assert.equal(await first.allowRateLimit('shared-bucket', 2, 60_000), false)
  console.log('shared-state.test.ts: cross-instance SQLite state passed')
} finally {
  await first.close()
  await second.close()
}
