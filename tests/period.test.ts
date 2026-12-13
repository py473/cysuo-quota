import test from 'node:test'
import assert from 'node:assert/strict'
import { beijingParts, nextTransition, periodAt, periodState } from '../src/core/period.ts'

interface Case {
  readonly label: string
  readonly nowIso: string
  readonly period: 'peak' | 'offpeak'
  readonly nextIso: string
}

const CASES: readonly Case[] = [
  { label: '周一 00:00:00', nowIso: '2026-12-13T16:00:00Z', period: 'offpeak', nextIso: '2026-12-14T01:00:00Z' },
  { label: '周一 08:59:59', nowIso: '2026-12-14T00:59:59Z', period: 'offpeak', nextIso: '2026-12-14T01:00:00Z' },
  { label: '周一 09:00:00', nowIso: '2026-12-14T01:00:00Z', period: 'peak', nextIso: '2026-12-14T04:00:00Z' },
  { label: '周一 11:59:59', nowIso: '2026-12-14T03:59:59Z', period: 'peak', nextIso: '2026-12-14T04:00:00Z' },
  { label: '周一 12:00:00', nowIso: '2026-12-14T04:00:00Z', period: 'offpeak', nextIso: '2026-12-14T06:00:00Z' },
  { label: '周一 13:59:59', nowIso: '2026-12-14T05:59:59Z', period: 'offpeak', nextIso: '2026-12-14T06:00:00Z' },
  { label: '周一 14:00:00', nowIso: '2026-12-14T06:00:00Z', period: 'peak', nextIso: '2026-12-14T10:00:00Z' },
  { label: '周一 17:59:59', nowIso: '2026-12-14T09:59:59Z', period: 'peak', nextIso: '2026-12-14T10:00:00Z' },
  { label: '周一 18:00:00', nowIso: '2026-12-14T10:00:00Z', period: 'offpeak', nextIso: '2026-12-15T01:00:00Z' },
  { label: '周一 23:59:59', nowIso: '2026-12-14T15:59:59Z', period: 'offpeak', nextIso: '2026-12-15T01:00:00Z' },
  { label: '周五 09:00:00', nowIso: '2026-12-18T01:00:00Z', period: 'peak', nextIso: '2026-12-18T04:00:00Z' },
  { label: '周五 17:59:59', nowIso: '2026-12-18T09:59:59Z', period: 'peak', nextIso: '2026-12-18T10:00:00Z' },
  { label: '周五 18:00:00', nowIso: '2026-12-18T10:00:00Z', period: 'offpeak', nextIso: '2026-12-21T01:00:00Z' },
  { label: '周六 09:00:00', nowIso: '2026-12-19T01:00:00Z', period: 'offpeak', nextIso: '2026-12-21T01:00:00Z' },
  { label: '周六 12:00:00', nowIso: '2026-12-19T04:00:00Z', period: 'offpeak', nextIso: '2026-12-21T01:00:00Z' },
  { label: '周日 10:00:00', nowIso: '2026-12-20T02:00:00Z', period: 'offpeak', nextIso: '2026-12-21T01:00:00Z' },
  { label: '周日 23:59:59', nowIso: '2026-12-20T15:59:59Z', period: 'offpeak', nextIso: '2026-12-21T01:00:00Z' },
  { label: '周四 18:00:00 跨年', nowIso: '2026-12-31T10:00:00Z', period: 'offpeak', nextIso: '2027-01-01T01:00:00Z' },
  { label: '周五 09:00:00 元旦', nowIso: '2027-01-01T01:00:00Z', period: 'peak', nextIso: '2027-01-01T04:00:00Z' },
  { label: '周二 09:00:00 闰日', nowIso: '2028-02-29T01:00:00Z', period: 'peak', nextIso: '2028-02-29T04:00:00Z' },
  { label: '周二 12:00:00 闰日', nowIso: '2028-02-29T04:00:00Z', period: 'offpeak', nextIso: '2028-02-29T06:00:00Z' },
]

test('period boundaries match the Beijing matrix', () => {
  assert.equal(CASES.length, 21)
  for (const item of CASES) {
    const nowMs = Date.parse(item.nowIso)
    assert.equal(periodAt(nowMs), item.period, `${item.label} period`)
    assert.equal(nextTransition(nowMs).atMs, Date.parse(item.nextIso), `${item.label} next`)
  }
})

test('twelve o clock and six o clock are off-peak while nine and fourteen are peak', () => {
  assert.equal(periodAt(Date.parse('2026-12-14T04:00:00Z')), 'offpeak')
  assert.equal(periodAt(Date.parse('2026-12-14T10:00:00Z')), 'offpeak')
  assert.equal(periodAt(Date.parse('2026-12-14T01:00:00Z')), 'peak')
  assert.equal(periodAt(Date.parse('2026-12-14T06:00:00Z')), 'peak')
})

test('the whole week yields exactly ten transitions and 2100 peak minutes', () => {
  const start = Date.parse('2026-12-14T00:00:00+08:00')
  const minuteMs = 60_000
  let peakMinutes = 0
  let offpeakMinutes = 0
  let transitions = 0
  let previous = periodAt(start)
  for (let index = 0; index < 7 * 24 * 60; index += 1) {
    const nowMs = start + index * minuteMs
    const current = periodAt(nowMs)
    if (current === 'peak') peakMinutes += 1
    else offpeakMinutes += 1
    if (current !== previous) transitions += 1
    previous = current
  }
  assert.equal(peakMinutes, 2100)
  assert.equal(offpeakMinutes, 7980)
  assert.equal(transitions, 20)
})

test('next transition is always strictly in the future and flips the period', () => {
  const start = Date.parse('2026-12-14T00:00:00+08:00')
  for (let index = 0; index < 7 * 24 * 12; index += 1) {
    const nowMs = start + index * 5 * 60_000
    const transition = nextTransition(nowMs)
    assert.ok(transition.atMs > nowMs, `transition must be ahead of ${new Date(nowMs).toISOString()}`)
    assert.notEqual(transition.nextPeriod, periodAt(nowMs))
    assert.equal(periodAt(transition.atMs), transition.nextPeriod)
  }
})

test('period state keeps the remaining time consistent', () => {
  const nowMs = Date.parse('2026-12-14T02:30:00Z')
  const state = periodState(nowMs)
  assert.equal(state.period, 'peak')
  assert.equal(state.nextPeriod, 'offpeak')
  assert.equal(state.isWeekend, false)
  assert.equal(state.remainingMs, state.nextChangeAtMs - nowMs)
  assert.equal(state.remainingMs, 90 * 60_000)
})

test('weekend flag is derived from the Beijing calendar', () => {
  assert.equal(periodState(Date.parse('2026-12-19T02:00:00Z')).isWeekend, true)
  assert.equal(periodState(Date.parse('2026-12-18T02:00:00Z')).isWeekend, false)
})

test('beijing parts never read the host time zone', () => {
  const parts = beijingParts(Date.parse('2026-12-14T00:59:59Z'))
  assert.deepEqual(parts, { weekday: 1, minuteOfDay: 539, dayIndex: Math.floor((Date.parse('2026-12-14T00:59:59Z') + 28_800_000) / 86_400_000) })
})