export { TaffyProvider, useTaffyConfig } from './context.js'
export type { TaffyConfig, TaffyProviderProps } from './context.js'
export { useAd } from './useAd.js'
export type { AdLinkProps, AdStatus, UseAdOptions, UseAdResult } from './useAd.js'
export { AdSlot } from './AdSlot.js'
export type { AdSlotProps } from './AdSlot.js'
export {
  ThinkingAd,
  useThinkingAd,
  shouldShowThinkingAds,
} from './ThinkingAd.js'
export type {
  ThinkingAdProps,
  UseThinkingAdOptions,
  UseThinkingAdResult,
} from './ThinkingAd.js'
export type {
  AdPlacement,
  BuiltinPlacement,
  Creative,
  ServePayload,
  ServeResponse,
  Campaign,
} from '../core/types.js'
export {
  BUILTIN_PLACEMENTS,
  normalizePlacement,
  LEGACY_PLACEMENT_MAP,
} from '../core/types.js'
