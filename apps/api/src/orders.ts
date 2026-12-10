/**
 * Top-up orders. An order fixes who pays, how much and where before any money
 * moves; a transaction can only settle the order it matches exactly.
 */
import { createRequire } from 'node:module'
import fs from 'node:fs'
import path from 'node:path'
import { randomInt } from 'node:crypto'
import { nanoid } from 'nanoid'
import type { PaymentConfirmResponse, PaymentOrder } from 'taffy-ads/core'
import type { AdsStore } from 'taffy-ads/store'
import { atomicToUsdc, usdcToAtomic } from './amounts.js'
import {
  getSettlementAdapter,
  minTopUpUsd,
  PaymentMismatchError,
  PaymentPendingError,
} from './settlement.js'

const require = createRequire(import.meta.url)

export const ORDER_TTL_MS = 30 * 60_000
/** Expired orders are kept so a payment made in time can still be confirmed. */
const ORDER_RETENTION_MS = 30 * 24 * 60 * 60_000
const MAX_TOPUP_USD = 100_000

export type OrderRecord = {
  id: string
  wallet: string
  amountAtomic: string
  chainId: number
  tokenAddress: string
  treasury: string
  createdAt: number
  expiresAt: number
  txHash: string | null
}

export type OrderBook = {
  /** False when the wallet already has an open order for this exact amount. */
  insert(order: OrderRecord): boolean
  get(id: string): OrderRecord | null
  complete(id: string, txHash: string): void
}

export class OrderError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 404 | 409 | 502 | 503,
  ) {
    super(message)
  }
}

export function createMemoryOrderBook(): OrderBook {
  const orders = new Map<string, OrderRecord>()
  return {
    insert(order) {
      for (const [id, other] of orders) {
        if (other.expiresAt + ORDER_RETENTION_MS < order.createdAt) orders.delete(id)
        else if (
          other.wallet === order.wallet &&
          other.amountAtomic === order.amountAtomic &&
          other.expiresAt >= order.createdAt
        ) {
          return false
        }
      }
      orders.set(order.id, { ...order })
      return true
    },
    get: (id) => {
      const order = orders.get(id)
      return order ? { ...order } : null
    },
    complete(id, txHash) {
      const order = orders.get(id)
      if (order) order.txHash = txHash
    },
  }
}

export function createSqliteOrderBook(dbPath: string): OrderBook {
  const Database = require('better-sqlite3') as typeof import('better-sqlite3')
  fs.mkdirSync(path.dirname(dbPath), { recursive: true })
  const db = new Database(dbPath)
  db.pragma('journal_mode = WAL')
  db.pragma('busy_timeout = 5000')
  db.exec(`CREATE TABLE IF NOT EXISTS payment_orders (
    id TEXT PRIMARY KEY,
    wallet TEXT NOT NULL,
    amount_atomic TEXT NOT NULL,
    chain_id INTEGER NOT NULL,
    token_address TEXT NOT NULL,
    treasury TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    tx_hash TEXT
  )`)
  const insert = db.transaction((o: OrderRecord) => {
    db.prepare('DELETE FROM payment_orders WHERE expires_at < ?').run(
      o.createdAt - ORDER_RETENTION_MS,
    )
    const taken = db
      .prepare(
        'SELECT 1 FROM payment_orders WHERE wallet = ? AND amount_atomic = ? AND expires_at >= ?',
      )
      .get(o.wallet, o.amountAtomic, o.createdAt)
    if (taken) return false
    db.prepare(
      `INSERT INTO payment_orders
       (id, wallet, amount_atomic, chain_id, token_address, treasury, created_at, expires_at, tx_hash)
       VALUES (@id, @wallet, @amountAtomic, @chainId, @tokenAddress, @treasury, @createdAt, @expiresAt, @txHash)`,
    ).run(o)
    return true
  })
  return {
    insert: (order) => insert(order),
    get(id) {
      const row = db.prepare('SELECT * FROM payment_orders WHERE id = ?').get(id) as
        | Record<string, string | number | null>
        | undefined
      if (!row) return null
      return {
        id: String(row.id),
        wallet: String(row.wallet),
        amountAtomic: String(row.amount_atomic),
        chainId: Number(row.chain_id),
        tokenAddress: String(row.token_address),
        treasury: String(row.treasury),
        createdAt: Number(row.created_at),
        expiresAt: Number(row.expires_at),
        txHash: row.tx_hash == null ? null : String(row.tx_hash),
      }
    },
    complete(id, txHash) {
      db.prepare('UPDATE payment_orders SET tx_hash = ? WHERE id = ?').run(txHash, id)
    },
  }
}

export function openOrder(
  book: OrderBook,
  wallet: string,
  amountUsdc: number,
  now = Date.now(),
): PaymentOrder {
  const min = minTopUpUsd()
  if (!Number.isFinite(amountUsdc) || amountUsdc < min || amountUsdc > MAX_TOPUP_USD) {
    throw new OrderError(`amountUsdc must be between ${min} and ${MAX_TOPUP_USD}`, 400)
  }
  const adapter = getSettlementAdapter()
  if (!adapter.treasury) throw new OrderError('top-ups are not configured', 503)
  const requested = usdcToAtomic(amountUsdc)

  // A few extra millionths tell apart two orders for the same round amount.
  for (let attempt = 0; attempt < 5; attempt++) {
    const order: OrderRecord = {
      id: `ord_${nanoid(16)}`,
      wallet: wallet.toLowerCase(),
      amountAtomic: String(requested + BigInt(randomInt(1, 10_000))),
      chainId: adapter.chainId,
      tokenAddress: adapter.tokenAddress,
      treasury: adapter.treasury,
      createdAt: now,
      expiresAt: now + ORDER_TTL_MS,
      txHash: null,
    }
    if (!book.insert(order)) continue
    return {
      orderId: order.id,
      chainId: order.chainId,
      tokenAddress: order.tokenAddress,
      treasury: order.treasury,
      payer: order.wallet,
      amountAtomic: order.amountAtomic,
      amountUsdc: atomicToUsdc(BigInt(order.amountAtomic)),
      expiresAt: new Date(order.expiresAt).toISOString(),
    }
  }
  throw new OrderError('could not allocate an order, try again', 503)
}

/** Settle an order. Safe to repeat. Pass `wallet` to require the order's owner. */
export async function confirmOrder(args: {
  book: OrderBook
  store: AdsStore
  orderId: string
  txHash: string
  wallet?: string
}): Promise<PaymentConfirmResponse> {
  const { book, store } = args
  const txHash = args.txHash.toLowerCase()
  if (!/^0x[a-f0-9]{64}$/.test(txHash)) throw new OrderError('Invalid tx hash', 400)
  const order = book.get(args.orderId)
  if (!order || (args.wallet && order.wallet !== args.wallet.toLowerCase())) {
    throw new OrderError('order not found', 404)
  }
  const creditedUsdc = atomicToUsdc(BigInt(order.amountAtomic))
  if (order.txHash) {
    if (order.txHash !== txHash) throw new OrderError('order is already paid', 409)
    const advertiser = await store.getAdvertiser(order.wallet)
    return { status: 'completed', creditedUsdc, balanceUsdc: advertiser?.balanceUsdc ?? 0 }
  }

  const adapter = getSettlementAdapter()
  if (adapter.chainId !== order.chainId) {
    throw new OrderError('order was made on another network', 409)
  }
  try {
    await adapter.verifyTransfer(txHash, {
      payer: order.wallet,
      treasury: order.treasury,
      tokenAddress: order.tokenAddress,
      amountAtomic: BigInt(order.amountAtomic),
      createdAt: order.createdAt,
      expiresAt: order.expiresAt,
    })
  } catch (error) {
    if (error instanceof PaymentPendingError) return { status: 'pending' }
    if (error instanceof PaymentMismatchError) throw new OrderError(error.message, 400)
    console.warn('[ads] payment check failed:', error instanceof Error ? error.name : error)
    throw new OrderError('could not reach the chain, try again', 502)
  }

  // The ledger is unique by transaction, so one payment credits once.
  const claim = await store.claimAndCredit({
    txHash,
    wallet: order.wallet,
    amountUsd: creditedUsdc,
  })
  if (!claim.ok) throw new OrderError('This transaction was already claimed', 409)
  book.complete(order.id, txHash)
  return { status: 'completed', creditedUsdc, balanceUsdc: claim.advertiser.balanceUsdc }
}
