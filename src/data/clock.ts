export interface Clock {
  readonly now: () => number
}

declare global {
  var __cysuoClock__: Clock | undefined
}

const fallback: Clock = {
  now: () => Date.now(),
}

export function useClock(clock: Clock): void {
  globalThis.__cysuoClock__ = clock
}

export function clearClock(): void {
  globalThis.__cysuoClock__ = undefined
}

export const systemClock: Clock = {
  now: () => (globalThis.__cysuoClock__ ?? fallback).now(),
}

export type StopTicker = () => void

export function startTicker(stepMs: number, listener: () => void): StopTicker {
  const handle = globalThis.setInterval(listener, stepMs)
  return () => {
    globalThis.clearInterval(handle)
  }
}