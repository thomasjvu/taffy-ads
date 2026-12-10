/** Top-ups: console payment orders and x402 for agents. */
import { Hono } from 'hono'
import { clientIpForRateLimit } from 'taffy-ads/hono'
import { confirmOrder, openOrder, OrderError } from '../orders.js'
import { minTopUpUsd, settlementPublicConfig } from '../settlement.js'
import {
  challengeBody,
  encodePaymentRequiredHeader,
  parsePaymentHeader,
  x402Enabled,
} from '../x402.js'
import { requireAdvertiserWrite, type Env, type RouteDeps } from './context.js'

export function paymentRoutes({ store, orders, rateLimiter }: RouteDeps): Hono<Env> {
  const r = new Hono<Env>()

  // ── x402 top-up: the challenge opens an order, the retry settles it ──
  r.post('/v1/x402/top-up', async (c) => {
    const ip = clientIpForRateLimit(c)
    if (!(await rateLimiter(`x402-topup:${ip}`, 30, 60_000))) {
      return c.json({ error: 'rate limited' }, 429)
    }
    if (!x402Enabled()) return c.json({ error: 'x402 is not enabled' }, 503)
    const body = (await c.req.json().catch(() => ({}))) as {
      amountUsd?: number
      amountUsdc?: number
      wallet?: string
    }
    const payment = parsePaymentHeader(
      c.req.header('x-402-payment') || c.req.header('X-402-Payment') || undefined,
    )

    try {
      if (!payment) {
        // No sign-in needed: only this wallet's own transfer can pay the order,
        // and the credit goes to that wallet.
        const wallet = (
          body.wallet ||
          c.req.header('x-wallet-address') ||
          c.get('user')?.address ||
          ''
        ).toLowerCase()
        if (!/^0x[a-f0-9]{40}$/.test(wallet)) {
          return c.json(
            { error: 'wallet required', code: 'WALLET_REQUIRED', retryable: false },
            400,
          )
        }
        const order = openOrder(
          orders,
          wallet,
          Number(body.amountUsd ?? body.amountUsdc ?? minTopUpUsd()),
        )
        const challenge = challengeBody(order)
        c.header('PAYMENT-REQUIRED', encodePaymentRequiredHeader(challenge))
        return c.json(challenge, 402)
      }

      const result = await confirmOrder({
        book: orders,
        store,
        orderId: payment.orderId!,
        txHash: payment.txHash!,
      })
      if (result.status === 'pending') {
        return c.json({ ...result, retryable: true }, 202)
      }
      return c.json({ ok: true, ...result, rail: 'x402' })
    } catch (e) {
      if (!(e instanceof OrderError)) throw e
      return c.json(
        { error: e.message, code: 'X402_SETTLE_FAILED', retryable: e.status >= 500 },
        e.status,
      )
    }
  })

  // ── Payments ─────────────────────────────────────────────────────────
  r.get('/v1/payments/config', (c) => {
    try {
      return c.json(settlementPublicConfig())
    } catch (e) {
      return c.json(
        {
          error: e instanceof Error ? e.message : 'settlement config failed',
        },
        500,
      )
    }
  })

  r.post('/v1/payments/orders', async (c) => {
    const ip = clientIpForRateLimit(c)
    if (!(await rateLimiter(`payments-order:${ip}`, 30, 60_000))) {
      return c.json({ error: 'rate limited' }, 429)
    }
    const user = requireAdvertiserWrite(c)
    if (user instanceof Response) return user
    const body = (await c.req.json().catch(() => ({}))) as { amountUsdc?: number }
    try {
      return c.json(openOrder(orders, user.address, Number(body.amountUsdc)), 201)
    } catch (e) {
      if (!(e instanceof OrderError)) throw e
      return c.json({ error: e.message }, e.status)
    }
  })

  r.post('/v1/payments/orders/:id/confirm', async (c) => {
    const ip = clientIpForRateLimit(c)
    if (!(await rateLimiter(`payments-confirm:${ip}`, 60, 60_000))) {
      return c.json({ error: 'rate limited' }, 429)
    }
    const user = requireAdvertiserWrite(c)
    if (user instanceof Response) return user
    const body = (await c.req.json().catch(() => ({}))) as { txHash?: string }
    try {
      return c.json(
        await confirmOrder({
          book: orders,
          store,
          orderId: c.req.param('id'),
          txHash: String(body.txHash ?? ''),
          wallet: user.address,
        }),
      )
    } catch (e) {
      if (!(e instanceof OrderError)) throw e
      return c.json({ error: e.message }, e.status)
    }
  })

  return r
}
