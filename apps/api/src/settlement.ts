/**
 * Pluggable settlement adapters for top-up verification.
 * Production: base-usdc. Local demos and tests: mock.
 */
import {
  createPublicClient,
  decodeEventLog,
  http,
  isAddress,
  parseAbiItem,
  type Hash,
} from 'viem'
import { paymentNetwork } from './chain.js'

const transferEvent = parseAbiItem(
  'event Transfer(address indexed from, address indexed to, uint256 value)',
)

/** Tolerated difference between this server's clock and block timestamps. */
const CLOCK_SKEW_SECONDS = 60n

/** The transfer may still become acceptable; ask again later. */
export class PaymentPendingError extends Error {}
/** This transaction can never pay this order. */
export class PaymentMismatchError extends Error {}

export type TransferTerms = {
  payer: string
  treasury: string
  tokenAddress: string
  amountAtomic: bigint
  /** Epoch milliseconds. */
  createdAt: number
  expiresAt: number
}

/** The four chain reads verification needs. */
export type ChainReader = {
  getChainId(): Promise<number>
  getTransactionReceipt(args: { hash: Hash }): Promise<{
    status: 'success' | 'reverted'
    blockNumber: bigint
    blockHash: string
    logs: readonly { address: string; data: `0x${string}`; topics: readonly string[] }[]
  }>
  getBlockNumber(): Promise<bigint>
  getBlock(args: { blockNumber: bigint }): Promise<{ hash: string | null; timestamp: bigint }>
}

/**
 * Check that `txHash` is a settled transfer of exactly the order's amount, from
 * its payer to its treasury, mined while the order was open. Nothing the client
 * says is trusted beyond which transaction to look at.
 */
export async function verifyTransfer(
  client: ChainReader,
  config: { chainId: number; minConfirmations: number },
  txHash: string,
  terms: TransferTerms,
): Promise<void> {
  // An order made for one network must not be checked against another.
  if ((await client.getChainId()) !== config.chainId) {
    throw new Error(`RPC endpoint does not serve chain ${config.chainId}`)
  }
  const receipt = await client
    .getTransactionReceipt({ hash: txHash as Hash })
    .catch((error: { name?: string }) => {
      if (error?.name === 'TransactionReceiptNotFoundError') {
        throw new PaymentPendingError('transaction not mined yet')
      }
      throw error
    })
  if (receipt.status !== 'success') {
    throw new PaymentMismatchError('transaction failed on-chain')
  }
  const head = await client.getBlockNumber()
  if (head - receipt.blockNumber + 1n < BigInt(config.minConfirmations)) {
    throw new PaymentPendingError('waiting for confirmations')
  }
  const block = await client.getBlock({ blockNumber: receipt.blockNumber })
  // A different hash at that height means the chain reorganised.
  if (block.hash?.toLowerCase() !== receipt.blockHash.toLowerCase()) {
    throw new PaymentPendingError('block was reorganised')
  }
  if (
    block.timestamp < BigInt(Math.floor(terms.createdAt / 1000)) - CLOCK_SKEW_SECONDS ||
    block.timestamp > BigInt(Math.ceil(terms.expiresAt / 1000)) + CLOCK_SKEW_SECONDS
  ) {
    throw new PaymentMismatchError('transaction was mined outside the order window')
  }

  const paid = receipt.logs.some((log) => {
    if (log.address.toLowerCase() !== terms.tokenAddress) return false
    try {
      const { args } = decodeEventLog({
        abi: [transferEvent],
        data: log.data,
        topics: log.topics as [Hash, ...Hash[]],
      })
      return (
        args.from.toLowerCase() === terms.payer &&
        args.to.toLowerCase() === terms.treasury &&
        args.value === terms.amountAtomic
      )
    } catch {
      return false // unrelated logs are normal
    }
  })
  if (!paid) {
    throw new PaymentMismatchError(
      'no transfer of the exact order amount from your wallet to the treasury',
    )
  }
}

export type PaymentAssetMeta = {
  network: string
  asset: string
  metadata: { name: string; symbol: string; decimals: number }
}

export type SettlementAdapter = {
  id: string
  chainId: number
  chainName: string
  symbol: string
  network: string
  tokenAddress: string
  treasury: string | null
  paymentAsset: PaymentAssetMeta | null
  verifyTransfer(txHash: string, terms: TransferTerms): Promise<void>
}

/**
 * Where top-ups are paid. A mixed-case address must carry a valid checksum, so
 * a typo disables payments instead of sending money to a stranger.
 */
export function treasuryAddress(): string | null {
  const written = process.env.ADS_TREASURY_ADDRESS?.trim() ?? ''
  if (!isAddress(written) || /^0x0{40}$/i.test(written)) return null
  return written.toLowerCase()
}

export function minTopUpUsd(): number {
  const value = Number(
    process.env.ADS_MIN_TOPUP_USDC ?? process.env.X402_MIN_TOPUP_USD ?? 5,
  )
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error('X402/ADS minimum top-up must be a finite positive number')
  }
  return value
}

function minConfirmations(): number {
  const value = Number(process.env.PAYMENT_MIN_CONFIRMATIONS ?? 10)
  if (!Number.isInteger(value) || value < 1 || value > 1000) {
    throw new Error('PAYMENT_MIN_CONFIRMATIONS must be an integer from 1 to 1000')
  }
  return value
}

/** Credits without a chain: local demos only. */
function createMockAdapter(): SettlementAdapter {
  return {
    id: 'mock',
    chainId: 0,
    chainName: 'Mock',
    symbol: 'USD',
    network: 'mock',
    tokenAddress: '0x0000000000000000000000000000000000000000',
    treasury: treasuryAddress() ?? '0x0000000000000000000000000000000000000001',
    paymentAsset: null,
    async verifyTransfer(txHash) {
      if (!txHash.startsWith('0x')) {
        throw new PaymentMismatchError('mock adapter requires a 0x transaction id')
      }
    },
  }
}

function createBaseUsdcAdapter(): SettlementAdapter {
  const { chain, usdc, rpcUrl } = paymentNetwork()
  const confirmations = minConfirmations()
  const client = createPublicClient({
    chain,
    // A redirect would send the request, and any key in the URL, elsewhere.
    transport: http(rpcUrl, { fetchOptions: { redirect: 'error' }, timeout: 10_000 }),
  }) as unknown as ChainReader

  return {
    id: 'base-usdc',
    chainId: chain.id,
    chainName: chain.name,
    symbol: 'USDC',
    network: `eip155:${chain.id}`,
    tokenAddress: usdc,
    treasury: treasuryAddress(),
    paymentAsset: {
      network: `eip155:${chain.id}`,
      asset: usdc,
      metadata: { name: 'USD Coin', symbol: 'USDC', decimals: 6 },
    },
    verifyTransfer: (txHash, terms) =>
      verifyTransfer(
        client,
        { chainId: chain.id, minConfirmations: confirmations },
        txHash,
        terms,
      ),
  }
}

let cached: SettlementAdapter | null = null

export function settlementAdapterId(): string {
  return process.env.SETTLEMENT_ADAPTER?.trim().toLowerCase() || 'base-usdc'
}

export function getSettlementAdapter(): SettlementAdapter {
  if (cached) return cached
  const id = settlementAdapterId()
  if (id === 'mock') {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('SETTLEMENT_ADAPTER=mock is not allowed when NODE_ENV=production')
    }
    const allow = process.env.ALLOW_MOCK_SETTLEMENT
    if (allow !== '1' && allow !== 'true') {
      throw new Error('SETTLEMENT_ADAPTER=mock requires ALLOW_MOCK_SETTLEMENT=1 (dev/demo only)')
    }
    console.warn('[ads] SETTLEMENT_ADAPTER=mock: top-ups credit without a chain check (demo only)')
    cached = createMockAdapter()
    return cached
  }
  if (id === 'base-usdc') {
    cached = createBaseUsdcAdapter()
    return cached
  }
  throw new Error(`Unknown SETTLEMENT_ADAPTER="${id}". Use mock or base-usdc.`)
}

export function settlementPublicConfig() {
  const a = getSettlementAdapter()
  return {
    adapter: a.id,
    treasury: a.treasury,
    chainId: a.chainId,
    chainName: a.chainName,
    usdc: a.tokenAddress,
    symbol: a.symbol,
    network: a.network,
    minTopUpUsdc: minTopUpUsd(),
    presetsUsdc: [10, 50, 100],
    paymentAsset: a.paymentAsset,
  }
}
