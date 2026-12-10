/**
 * Top-up: open an order, send exactly its amount of USDC to the treasury, then
 * confirm. The transaction is remembered until credited, so closing the tab
 * after paying loses nothing.
 */
import { useCallback, useState } from 'react'
import { useSwitchChain, useWriteContract } from 'wagmi'
import { erc20Abi } from 'viem'
import { api } from './api'
import { paymentChain } from './chain'

const KEY = 'ads_pending_topup'

type Pending = { orderId: string; txHash: string; payer: string }

function load(payer: string | undefined): Pending | null {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Pending | null
    return value && value.payer === payer?.toLowerCase() ? value : null
  } catch {
    return null
  }
}

function save(value: Pending | null) {
  try {
    if (value) localStorage.setItem(KEY, JSON.stringify(value))
    else localStorage.removeItem(KEY)
  } catch {
    /* private mode */
  }
}

export function useTopUp(address: string | undefined) {
  const { switchChainAsync } = useSwitchChain()
  const { writeContractAsync } = useWriteContract()
  const [pending, setPending] = useState(() => load(address))

  /** Wait for confirmations. Returns null if it is still pending. */
  const confirm = useCallback(async (value: Pending) => {
    for (let attempt = 0; attempt < 45; attempt++) {
      const result = await api.confirmOrder(value.orderId, value.txHash)
      if (result.status === 'completed') {
        save(null)
        setPending(null)
        return result
      }
      await new Promise((resolve) => setTimeout(resolve, 4_000))
    }
    return null
  }, [])

  const topUp = useCallback(
    async (amountUsdc: number) => {
      if (!address) throw new Error('Connect a wallet first')
      const order = await api.createOrder(amountUsdc)
      let txHash: string
      if (order.chainId === 0) {
        // Mock settlement (local demos): no money moves.
        const bytes = crypto.getRandomValues(new Uint8Array(32))
        txHash = `0x${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`
      } else {
        if (order.chainId !== paymentChain.id) {
          throw new Error('The server expects a different payment network')
        }
        await switchChainAsync({ chainId: paymentChain.id })
        txHash = await writeContractAsync({
          chainId: paymentChain.id,
          address: order.tokenAddress as `0x${string}`,
          abi: erc20Abi,
          functionName: 'transfer',
          args: [order.treasury as `0x${string}`, BigInt(order.amountAtomic)],
        })
      }
      const value = { orderId: order.orderId, txHash, payer: address.toLowerCase() }
      save(value)
      setPending(value)
      return confirm(value)
    },
    [address, confirm, switchChainAsync, writeContractAsync],
  )

  return { topUp, confirm, pending }
}
