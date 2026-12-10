/** USDC amounts as numbers and as 6-decimal integer token units. */
export function usdcToAtomic(usdc: number): bigint {
  return BigInt(Math.round(usdc * 1e6))
}

export function atomicToUsdc(atomic: bigint): number {
  return Number(atomic) / 1e6
}
