/**
 * Top-up orders, on-chain verification and x402.
 * Run: node --import tsx apps/api/src/payments.test.ts
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { encodeAbiParameters, encodeEventTopics, parseAbiItem } from 'viem'
import { Hono } from 'hono'
import { createSqliteAdsStore } from 'taffy-ads/store/sqlite'
import type { PaymentOrder } from 'taffy-ads/core'

process.env.SETTLEMENT_ADAPTER = 'mock'
process.env.ALLOW_MOCK_SETTLEMENT = '1'
process.env.NODE_ENV = 'test'
process.env.AUTH_ALLOW_HEADER_USER = '1'
process.env.ADS_MIN_TOPUP_USDC = '5'
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ads-pay-'))

const { authMiddleware } = await import('./auth.js')
const { createExtraRoutes } = await import('./routes/index.js')
const { createSqliteOrderBook, openOrder, confirmOrder } = await import('./orders.js')
const { verifyTransfer, PaymentPendingError, PaymentMismatchError, treasuryAddress } =
  await import('./settlement.js')

const WALLET = '0x' + 'a'.repeat(40)
const OTHER = '0x' + 'b'.repeat(40)
const TREASURY = '0x' + 'c'.repeat(40)
const TOKEN = '0x' + 'd'.repeat(40)
const TX = '0x' + 'ab'.repeat(32)
const BLOCK_HASH = '0x' + '11'.repeat(32)

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ads-pay-'))
  const store = createSqliteAdsStore(path.join(dir, 't.sqlite'))
  const orders = createSqliteOrderBook(path.join(dir, 't.sqlite'))
  const app = new Hono()
  app.use('*', authMiddleware)
  app.route(
    '/',
    createExtraRoutes({
      store,
      orders,
      config: {
        defaultAppId: 'demo',
        publisherAppIds: ['demo'],
        minCpmUsdc: 0.5,
        minCpcUsdc: 0.01,
      },
      rateLimiter: () => true,
    }),
  )
  const post = (url: string, body: object, headers: Record<string, string> = {}) =>
    app.request(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    })
  return { store, orders, post }
}

const signedIn = { 'x-wallet-address': WALLET }

/** A chain holding one transfer. Override any field to break it. */
function fakeChain(
  over: {
    from?: string
    to?: string
    token?: string
    value?: bigint
    chainId?: number
    status?: 'success' | 'reverted'
    head?: bigint
    blockHash?: string
    minedAt?: number
    missing?: boolean
  } = {},
) {
  const event = parseAbiItem(
    'event Transfer(address indexed from, address indexed to, uint256 value)',
  )
  const topics = encodeEventTopics({
    abi: [event],
    args: {
      from: (over.from ?? WALLET) as `0x${string}`,
      to: (over.to ?? TREASURY) as `0x${string}`,
    },
  }) as string[]
  return {
    getChainId: async () => over.chainId ?? 8453,
    getTransactionReceipt: async () => {
      if (over.missing) {
        throw Object.assign(new Error('nope'), { name: 'TransactionReceiptNotFoundError' })
      }
      return {
        status: over.status ?? ('success' as const),
        blockNumber: 100n,
        blockHash: BLOCK_HASH,
        logs: [
          {
            address: over.token ?? TOKEN,
            topics,
            data: encodeAbiParameters([{ type: 'uint256' }], [over.value ?? 10_000_001n]),
          },
        ],
      }
    },
    getBlockNumber: async () => over.head ?? 200n,
    getBlock: async () => ({
      hash: over.blockHash ?? BLOCK_HASH,
      timestamp: BigInt(over.minedAt ?? 1_000_100),
    }),
  }
}

const terms = {
  payer: WALLET,
  treasury: TREASURY,
  tokenAddress: TOKEN,
  amountAtomic: 10_000_001n,
  createdAt: 1_000_000_000,
  expiresAt: 1_001_800_000,
}
const verify = (over: Parameters<typeof fakeChain>[0] = {}) =>
  verifyTransfer(fakeChain(over), { chainId: 8453, minConfirmations: 10 }, TX, terms)

const cases: Record<string, () => Promise<void>> = {
  async 'chain check accepts only the exact transfer'() {
    await verify()
    for (const bad of [
      { from: OTHER },
      { to: OTHER },
      { token: OTHER },
      { value: 10_000_000n },
      { value: 10_000_002n },
      { status: 'reverted' as const },
      { minedAt: 999_000 },
      { minedAt: 1_002_000 },
    ]) {
      await assert.rejects(verify(bad), PaymentMismatchError, Object.keys(bad)[0])
    }
    for (const waiting of [{ missing: true }, { head: 105n }, { blockHash: '0x' + '22'.repeat(32) }]) {
      await assert.rejects(verify(waiting), PaymentPendingError, Object.keys(waiting)[0])
    }
    await assert.rejects(verify({ chainId: 1 }), /does not serve chain/)
  },

  async 'order → confirm credits once, and repeating is safe'() {
    const { store, post } = setup()
    const res = await post('/v1/payments/orders', { amountUsdc: 10 }, signedIn)
    assert.equal(res.status, 201)
    const order = (await res.json()) as PaymentOrder
    assert.equal(order.payer, WALLET)
    assert.ok(order.amountUsdc > 10 && order.amountUsdc < 10.01)

    const url = `/v1/payments/orders/${order.orderId}/confirm`
    for (let i = 0; i < 2; i++) {
      const done = await (await post(url, { txHash: TX }, signedIn)).json()
      assert.deepEqual(done, {
        status: 'completed',
        creditedUsdc: order.amountUsdc,
        balanceUsdc: order.amountUsdc,
      })
    }
    assert.equal((await store.getAdvertiser(WALLET))!.balanceUsdc, order.amountUsdc)
  },

  async 'one transaction cannot pay two orders, and orders are private'() {
    const { post } = setup()
    const make = async () =>
      (await (await post('/v1/payments/orders', { amountUsdc: 10 }, signedIn)).json()) as PaymentOrder
    const first = await make()
    const second = await make()
    assert.notEqual(first.amountAtomic, second.amountAtomic)
    const confirm = (id: string, headers: Record<string, string>) =>
      post(`/v1/payments/orders/${id}/confirm`, { txHash: TX }, headers)
    assert.equal((await confirm(first.orderId, { 'x-wallet-address': OTHER })).status, 404)
    assert.equal((await confirm(first.orderId, signedIn)).status, 200)
    assert.equal((await confirm(second.orderId, signedIn)).status, 409)
    assert.equal((await confirm(first.orderId, {})).status, 401)
    assert.equal((await post('/v1/payments/orders', { amountUsdc: 1 }, signedIn)).status, 400)
    assert.equal((await post('/v1/payments/orders', { amountUsdc: 10 })).status, 401)
  },

  async 'x402: the challenge opens an order and the retry settles it'() {
    const { store, post } = setup()
    const challenge = await post('/v1/x402/top-up', { amountUsd: 10, wallet: WALLET })
    assert.equal(challenge.status, 402)
    const { accepts } = (await challenge.json()) as {
      accepts: { amount: string; extra: { orderId: string } }[]
    }
    const header = Buffer.from(
      JSON.stringify({ x402Version: 2, orderId: accepts[0]!.extra.orderId, txHash: TX }),
    ).toString('base64')
    const settle = () => post('/v1/x402/top-up', {}, { 'x-402-payment': header })
    assert.equal((await settle()).status, 200)
    assert.equal((await settle()).status, 200)
    assert.equal(
      (await store.getAdvertiser(WALLET))!.balanceUsdc,
      Number(accepts[0]!.amount) / 1e6,
    )
    assert.equal((await post('/v1/x402/top-up', { amountUsd: 10 })).status, 400)
  },

  async 'orders survive a restart'() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ads-pay-'))
    const db = path.join(dir, 't.sqlite')
    const order = openOrder(createSqliteOrderBook(db), WALLET, 10)
    const result = await confirmOrder({
      book: createSqliteOrderBook(db),
      store: createSqliteAdsStore(db),
      orderId: order.orderId,
      txHash: TX,
    })
    assert.equal(result.status, 'completed')
  },

  async 'a mistyped treasury address disables payments'() {
    const set = (value: string) => {
      process.env.ADS_TREASURY_ADDRESS = value
      return treasuryAddress()
    }
    assert.equal(set('0x52908400098527886E0F7030069857D2E4169EE7'), '0x52908400098527886e0f7030069857d2e4169ee7')
    assert.equal(set('0x52908400098527886e0F7030069857D2E4169Ee7'), null)
    assert.equal(set('0x' + '0'.repeat(40)), null)
    assert.equal(set(''), null)
    delete process.env.ADS_TREASURY_ADDRESS
  },
}

let failed = 0
for (const [name, run] of Object.entries(cases)) {
  try {
    await run()
    console.log(`ok  ${name}`)
  } catch (error) {
    failed++
    console.error(`FAIL ${name}`)
    console.error(error)
  }
}
if (failed) process.exit(1)
console.log(`payments.test.ts: all ${Object.keys(cases).length} passed`)
