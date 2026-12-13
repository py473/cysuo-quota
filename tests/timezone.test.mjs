import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const probe = path.join(here, 'helpers', 'tz-probe.mjs')

const ZONES = ['UTC', 'Asia/Shanghai', 'America/New_York', 'Pacific/Kiritimati', 'Pacific/Pago_Pago']

function runZone(zone) {
  const raw = execFileSync(process.execPath, [probe], {
    encoding: 'utf8',
    env: { ...process.env, TZ: zone },
  })
  return JSON.parse(raw)
}

test('the Beijing period engine is independent of the host time zone', () => {
  const baseline = runZone('Asia/Shanghai')
  assert.equal(baseline.rows.length, 13)
  for (const zone of ZONES) {
    const observed = runZone(zone)
    assert.deepEqual(observed.rows, baseline.rows, `zone ${zone} disagreed`)
  }
})

test('a peak hour in Beijing stays peak on every host zone', () => {
  for (const zone of ZONES) {
    const observed = runZone(zone)
    const mondayNine = observed.rows.find((row) => row.iso === '2026-12-14T01:00:00Z')
    assert.equal(mondayNine.period, 'peak', `zone ${zone}`)
    assert.equal(mondayNine.clock, '09:00', `zone ${zone}`)
  }
})