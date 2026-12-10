/** Top-ups are USDC on Base. Set PAYMENT_NETWORK=base-sepolia to test. */
import { base, baseSepolia } from '@reown/appkit/networks'
import { site } from './site'

export const paymentChain = site().paymentNetwork === 'base-sepolia' ? baseSepolia : base
