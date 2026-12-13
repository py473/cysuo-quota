export type Period = 'peak' | 'offpeak'

export interface PeakWindow {
  readonly startMinute: number
  readonly endMinute: number
}

export const BEIJING_OFFSET_MS = 28_800_000

export const DAY_MS = 86_400_000

export const PEAK_WINDOWS: readonly PeakWindow[] = [
  { startMinute: 540, endMinute: 720 },
  { startMinute: 840, endMinute: 1080 },
]

const BOUNDARY_MINUTES: readonly number[] = [540, 720, 840, 1080]

const SATURDAY = 6

const SUNDAY = 0

export interface BeijingParts {
  readonly weekday: number
  readonly minuteOfDay: number
  readonly dayIndex: number
}

export interface Transition {
  readonly atMs: number
  readonly nextPeriod: Period
}

export interface PeriodState {
  readonly period: Period
  readonly isWeekend: boolean
  readonly nextChangeAtMs: number
  readonly nextPeriod: Period
  readonly remainingMs: number
}

export function beijingParts(nowMs: number): BeijingParts {
  const shifted = nowMs + BEIJING_OFFSET_MS
  const date = new Date(shifted)
  return {
    weekday: date.getUTCDay(),
    minuteOfDay: date.getUTCHours() * 60 + date.getUTCMinutes(),
    dayIndex: Math.floor(shifted / DAY_MS),
  }
}

export function isWeekend(weekday: number): boolean {
  return weekday === SUNDAY || weekday === SATURDAY
}

export function periodAt(nowMs: number): Period {
  const parts = beijingParts(nowMs)
  if (isWeekend(parts.weekday)) return 'offpeak'
  const inWindow = PEAK_WINDOWS.some((window) => parts.minuteOfDay >= window.startMinute && parts.minuteOfDay < window.endMinute)
  return inWindow ? 'peak' : 'offpeak'
}

export function nextTransition(nowMs: number): Transition {
  const anchor = beijingParts(nowMs)
  const dayStartMs = anchor.dayIndex * DAY_MS - BEIJING_OFFSET_MS
  for (let offset = 0; offset <= 8; offset += 1) {
    const startOfDay = dayStartMs + offset * DAY_MS
    const weekday = new Date(startOfDay + BEIJING_OFFSET_MS).getUTCDay()
    if (isWeekend(weekday)) continue
    for (const minute of BOUNDARY_MINUTES) {
      const atMs = startOfDay + minute * 60_000
      if (atMs <= nowMs) continue
      const opensPeak = minute === 540 || minute === 840
      return { atMs, nextPeriod: opensPeak ? 'peak' : 'offpeak' }
    }
  }
  throw new RangeError('nextTransition: no boundary within nine days')
}

export function periodState(nowMs: number): PeriodState {
  const parts = beijingParts(nowMs)
  const transition = nextTransition(nowMs)
  return {
    period: periodAt(nowMs),
    isWeekend: isWeekend(parts.weekday),
    nextChangeAtMs: transition.atMs,
    nextPeriod: transition.nextPeriod,
    remainingMs: transition.atMs - nowMs,
  }
}

export function beijingClock(atMs: number): string {
  const shifted = new Date(atMs + BEIJING_OFFSET_MS)
  const hours = String(shifted.getUTCHours()).padStart(2, '0')
  const minutes = String(shifted.getUTCMinutes()).padStart(2, '0')
  return `${hours}:${minutes}`
}