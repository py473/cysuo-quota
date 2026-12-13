import test from 'node:test'
import assert from 'node:assert/strict'
import { formatAmountForSpeech, formatBalanceText, formatMoney } from '../src/core/money.ts'
import { formatCountdown, formatDuration } from '../src/core/duration.ts'
import { periodView, periodAriaText } from '../src/core/period-view.ts'

test('money formatting matches the panel rules', () => {
  assert.equal(formatMoney(128.4567), '¥128.46')
  assert.equal(formatMoney(1234.5), '¥1,234.50')
  assert.equal(formatMoney(0), '¥0.00')
  assert.equal(formatMoney(-12.5), '-¥12.50')
  assert.equal(formatMoney(null), '—')
  assert.equal(formatBalanceText(null), '—')
  assert.equal(formatBalanceText(9.999), '¥10.00')
  assert.equal(formatAmountForSpeech(null), '暂无数值')
  assert.equal(formatAmountForSpeech(128.4567), '128.46 元')
})

test('duration text never goes negative and reads in hours and minutes', () => {
  assert.equal(formatDuration(90 * 60_000), '1 小时 30 分')
  assert.equal(formatDuration(2 * 3_600_000), '2 小时')
  assert.equal(formatDuration(41 * 60_000), '41 分')
  assert.equal(formatDuration(30_000), '不到 1 分')
  assert.equal(formatDuration(-5_000), '不到 1 分')
  assert.equal(formatDuration(63 * 3_600_000 + 20 * 60_000), '63 小时 20 分')
})

test('countdown keeps two digits', () => {
  assert.equal(formatCountdown(2 * 3_600_000 + 41 * 60_000), '2:41')
  assert.equal(formatCountdown(59_000), '00:59')
  assert.equal(formatCountdown(0), '00:00')
  assert.equal(formatCountdown(-1), '00:00')
})

test('period view maps peak to red and off-peak to green', () => {
  const peak = periodView(Date.parse('2026-12-14T02:00:00Z'))
  assert.equal(peak.period, 'peak')
  assert.equal(peak.badgeText, '高峰期')
  assert.equal(peak.accent, '#ef4444')
  assert.equal(peak.accentSoft, 'rgba(239,68,68,.12)')
  assert.equal(peak.nextLabel, '距低谷')
  assert.equal(peak.endsAtText, '12:00')

  const offpeak = periodView(Date.parse('2026-12-14T04:30:00Z'))
  assert.equal(offpeak.period, 'offpeak')
  assert.equal(offpeak.badgeText, '低谷期')
  assert.equal(offpeak.accent, '#10b981')
  assert.equal(offpeak.nextLabel, '距高峰')
  assert.equal(offpeak.endsAtText, '14:00')
})

test('weekend off-peak is labelled explicitly', () => {
  const weekend = periodView(Date.parse('2026-12-19T03:00:00Z'))
  assert.equal(weekend.badgeText, '低谷期 · 周末')
  assert.equal(weekend.nextAtText, '09:00')
})

test('aria text carries amount-free period facts', () => {
  const view = periodView(Date.parse('2026-12-14T02:00:00Z'))
  const aria = periodAriaText(view)
  assert.ok(aria.includes('当前时段 高峰期'), aria)
  assert.ok(aria.includes('12:00 进入低谷'), aria)
  assert.ok(aria.includes('还剩 2 小时'), aria)
})