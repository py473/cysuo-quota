import type { Period } from './period.ts'
import { beijingClock, periodState } from './period.ts'
import { formatDuration } from './duration.ts'

export const TONE = {
  peak: '#ef4444',
  peakSoft: 'rgba(239,68,68,.12)',
  offpeak: '#10b981',
  offpeakSoft: 'rgba(16,185,129,.12)',
}

export interface PeriodView {
  readonly period: Period
  readonly badgeText: string
  readonly accent: string
  readonly accentSoft: string
  readonly nextLabel: string
  readonly nextInText: string
  readonly endsAtText: string
  readonly nextAtText: string
}

export function periodView(nowMs: number): PeriodView {
  const state = periodState(nowMs)
  const peak = state.period === 'peak'
  const nextIsPeak = state.nextPeriod === 'peak'
  return {
    period: state.period,
    badgeText: peak ? '高峰期' : state.isWeekend ? '低谷期 · 周末' : '低谷期',
    accent: peak ? TONE.peak : TONE.offpeak,
    accentSoft: peak ? TONE.peakSoft : TONE.offpeakSoft,
    nextLabel: nextIsPeak ? '距高峰' : '距低谷',
    nextInText: formatDuration(state.remainingMs),
    endsAtText: beijingClock(state.nextChangeAtMs),
    nextAtText: beijingClock(state.nextChangeAtMs),
  }
}

export function periodAriaText(view: PeriodView): string {
  const target = view.nextLabel === '距高峰' ? '高峰' : '低谷'
  return `当前时段 ${view.badgeText}，北京时间 ${view.endsAtText} 进入${target}，还剩 ${view.nextInText}`
}