import { browserVisibility } from '../data/quota-store.ts'
import { startTicker, systemClock } from '../data/clock.ts'
import { useReact } from './runtime.ts'

export const DEFAULT_TICK_MS = 15_000

export function useNowMs(stepMs: number = DEFAULT_TICK_MS): number {
  const react = useReact()
  const initial = react.useState<number>(() => systemClock.now())
  const nowMs = initial[0]
  const setNowMs = initial[1]
  react.useEffect(() => {
    const visibility = browserVisibility()
    const tick = (): void => {
      setNowMs(systemClock.now())
    }
    const stop = startTicker(stepMs, tick)
    const detach = visibility.onChange(() => {
      if (visibility.isVisible()) tick()
    })
    return (): void => {
      stop()
      detach()
    }
  }, [stepMs])
  return nowMs
}