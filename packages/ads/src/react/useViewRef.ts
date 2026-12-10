import { useCallback, useRef } from 'react'
import { trackView } from '../browser/track.js'

/** Callback ref that reports a view once the ad has really been on screen. */
export function useViewRef(
  baseUrl: string,
  impressionId: string | undefined,
  fetchImpl?: typeof fetch,
) {
  const stop = useRef<() => void>(undefined)
  return useCallback(
    (element: Element | null) => {
      stop.current?.()
      stop.current =
        element && impressionId
          ? trackView(element, baseUrl, impressionId, fetchImpl)
          : undefined
    },
    [baseUrl, impressionId, fetchImpl],
  )
}
