/**
 * x402-shaped top-ups over payment orders: the 402 challenge opens an order,
 * the retry names the order and the transaction that paid it.
 */
import type { PaymentOrder } from 'taffy-ads/core'
import { getSettlementAdapter, minTopUpUsd } from './settlement.js'

export type X402Accept = {
  protocol: 'x402'
  version: 2
  network: string
  asset: string
  amount: string
  payTo: string
  extra?: Record<string, string>
}

export function x402Enabled(): boolean {
  if (process.env.X402_ENABLED === '0') return false
  try {
    return Boolean(getSettlementAdapter().treasury)
  } catch {
    return false
  }
}

/** What discovery documents may say before an order exists. */
export function x402Summary() {
  const adapter = getSettlementAdapter()
  return {
    network: adapter.network,
    asset: adapter.tokenAddress,
    symbol: adapter.symbol,
    minimumUsd: minTopUpUsd(),
  }
}

export function challengeBody(order: PaymentOrder) {
  const adapter = getSettlementAdapter()
  const accept: X402Accept = {
    protocol: 'x402',
    version: 2,
    network: adapter.network,
    asset: order.tokenAddress,
    amount: order.amountAtomic,
    payTo: order.treasury,
    extra: {
      symbol: adapter.symbol,
      chainId: String(order.chainId),
      orderId: order.orderId,
      expiresAt: order.expiresAt,
    },
  }
  return {
    error: 'Payment required',
    code: 'PAYMENT_REQUIRED',
    message: `Send exactly ${order.amountAtomic} atomic ${adapter.symbol} from the wallet, then retry with X-402-Payment`,
    x402Version: 2,
    accepts: [accept],
    order,
    minimumTopUpUsd: minTopUpUsd(),
    topUpInstructions: {
      step1: 'POST /api/ads/v1/x402/top-up with { amountUsd, wallet } (no payment header)',
      step2: `Transfer exactly accepts[0].amount on ${adapter.chainName} to accepts[0].payTo before accepts[0].extra.expiresAt`,
      step3: 'POST again with header X-402-Payment: base64({ x402Version, orderId, txHash })',
      documentation: '/docs/X402.md',
    },
  }
}

export function encodePaymentRequiredHeader(body: ReturnType<typeof challengeBody>): string {
  const { x402Version, error, accepts } = body
  return Buffer.from(JSON.stringify({ x402Version, error, accepts }), 'utf8').toString('base64')
}

export type PaymentPayload = {
  x402Version?: number
  orderId?: string
  txHash?: string
}

export function parsePaymentHeader(raw: string | undefined): PaymentPayload | null {
  if (!raw?.trim()) return null
  try {
    let text = raw.trim()
    if (!text.startsWith('{')) text = Buffer.from(text, 'base64').toString('utf8')
    const payment = JSON.parse(text) as PaymentPayload
    return payment.txHash?.startsWith('0x') && payment.orderId ? payment : null
  } catch {
    return null
  }
}
