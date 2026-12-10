/**
 * Base: the settlement network for top-ups. Stablecoin: native USDC.
 */
import { base, baseSepolia } from 'viem/chains'

export const NETWORKS = {
  base: {
    chain: base,
    usdc: '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913',
    rpcUrl: 'https://mainnet.base.org',
  },
  'base-sepolia': {
    chain: baseSepolia,
    usdc: '0x036cbd53842c5426634e7929541ec2318f3dcf7e',
    rpcUrl: 'https://sepolia.base.org',
  },
} as const

export type NetworkName = keyof typeof NETWORKS

export function paymentNetwork() {
  const name = (process.env.PAYMENT_NETWORK?.trim().toLowerCase() || 'base') as NetworkName
  const network = NETWORKS[name]
  if (!network) throw new Error('PAYMENT_NETWORK must be base or base-sepolia')
  return { ...network, rpcUrl: process.env.BASE_RPC_URL?.trim() || network.rpcUrl }
}
