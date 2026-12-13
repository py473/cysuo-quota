import { periodAt, nextTransition, beijingClock } from '../../src/core/period.ts'

const SAMPLE = [
  '2026-12-14T00:59:59Z',
  '2026-12-14T01:00:00Z',
  '2026-12-14T03:59:59Z',
  '2026-12-14T04:00:00Z',
  '2026-12-14T05:59:59Z',
  '2026-12-14T06:00:00Z',
  '2026-12-14T09:59:59Z',
  '2026-12-14T10:00:00Z',
  '2026-12-18T10:00:00Z',
  '2026-12-19T02:00:00Z',
  '2026-12-20T15:59:59Z',
  '2026-12-31T10:00:00Z',
  '2028-02-29T01:00:00Z',
]

const rows = SAMPLE.map((iso) => {
  const nowMs = Date.parse(iso)
  return {
    iso,
    period: periodAt(nowMs),
    next: nextTransition(nowMs).atMs,
    clock: beijingClock(nowMs),
  }
})

process.stdout.write(JSON.stringify({ tz: process.env.TZ ?? '', rows }))