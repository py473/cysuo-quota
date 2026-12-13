import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { collectText, createFakeReact, findByAttr } from './helpers/fake-react.ts'

const here = path.dirname(fileURLToPath(import.meta.url))
const clientPath = path.resolve(here, '..', 'client.js')

const PEAK_MS = Date.parse('2026-12-14T02:00:00Z')
const OFFPEAK_MS = Date.parse('2026-12-14T04:30:00Z')
const WEEKEND_MS = Date.parse('2026-12-19T03:00:00Z')

let clockMs = PEAK_MS
const realNow = Date.now
Date.now = () => clockMs
const clockModule = await import('../src/data/clock.ts')
clockModule.useClock({ now: () => clockMs })

const routes = new Map<string, () => unknown>()
const calls: string[] = []

const fakeReact = createFakeReact()

const listeners = new Map<string, () => void>()

const globalWindow = {
  __ModuleLoader__: {
    load(spec: { id: string; factory: (hostRequire: (id: string) => unknown) => unknown }) {
      globalWindow.loaded = spec
    },
  },
  loaded: undefined as undefined | { id: string; factory: (hostRequire: (id: string) => unknown) => unknown },
  setInterval: () => 1,
  clearInterval: () => undefined,
  setTimeout: () => 1,
  clearTimeout: () => undefined,
  location: { origin: 'http://127.0.0.1:65253' },
}

const globalDocument = {
  visibilityState: 'visible',
  addEventListener: (type: string, handler: () => void) => {
    listeners.set(type, handler)
  },
  removeEventListener: (type: string) => {
    listeners.delete(type)
  },
}

Object.defineProperty(globalThis, 'setInterval', { value: () => 1, configurable: true, writable: true })
Object.defineProperty(globalThis, 'clearInterval', { value: () => undefined, configurable: true, writable: true })

Object.assign(globalThis, {
  window: globalWindow,
  document: globalDocument,
})

Object.defineProperty(globalThis, 'navigator', {
  value: { clipboard: { writeText: async () => undefined } },
  configurable: true,
})

globalThis.fetch = async (url: string, init?: { method?: string; body?: string }) => {
  const method = init?.method ?? 'GET'
  const key = `${method} ${String(url)}`
  calls.push(key)
  const handler = routes.get(key)
  const body = handler === undefined ? undefined : handler()
  return {
    status: body === undefined ? 404 : 200,
    json: async () => body ?? null,
  }
}

await import(pathToFileURL(clientPath).href)

const loaded = globalWindow.loaded
if (loaded === undefined) throw new Error('client.js did not register with ModuleLoader')

const api = loaded.factory(() => fakeReact.api) as {
  name: string
  inject: readonly string[]
  apply: (ctx: unknown) => void
}

interface Registration {
  readonly options: Record<string, unknown>
  readonly component: unknown
}

const registrations: Registration[] = []
const selected: string[] = []

api.apply({
  slots: {
    inject: (_name: string, callback: () => undefined | (() => void)) => {
      callback()
      return () => undefined
    },
    register: (options: Record<string, unknown>, component?: unknown) => {
      registrations.push({ options, component })
      return () => undefined
    },
  },
  layout: {
    selectPanel: (panelId: string) => {
      selected.push(panelId)
    },
  },
})

const stripRegistration = registrations.find((entry) => entry.options['name'] === 'sidebar.footer.action')
if (stripRegistration === undefined) throw new Error('strip slot was not registered')

const stripFactory = stripRegistration.component as (owner: Record<string, unknown>) => unknown

function renderStrip(wide: boolean, atMs: number): { text: string; tree: unknown } {
  clockMs = atMs
  fakeReact.runtime.states.length = 0
  fakeReact.runtime.effects.length = 0
  fakeReact.resetIndex()
  const tree = stripFactory({ wide })
  return { text: collectText(tree).join(' '), tree }
}

function setBalance(available: number | null): void {
  routes.set('GET /plugins/cysuo-quota/api/state', () => ({
    ok: true,
    state: { configured: available !== null, host: 'https://www.cysuo.com', intervalMs: 60000, hasSnapshot: false, cookieHint: available === null ? '' : '已保存（36 字符）' },
  }))
  routes.set('GET /plugins/cysuo-quota/api/balance', () => (available === null
    ? { ok: false, code: 'not-configured', message: '尚未配置会话凭据' }
    : { ok: true, available, cash: available, gift: 0, pending: 0, debt: 0, arrears: false, currency: 'CNY', fetchedAt: new Date(PEAK_MS).toISOString() }))
}

async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 25))
}

test('client half keeps its module contract', () => {
  assert.equal(api.name, 'cysuo-quota')
  assert.deepEqual([...api.inject], ['slots', 'layout'])
  const names = registrations.map((entry) => entry.options['name'])
  assert.ok(names.includes('main'))
  assert.ok(names.includes('sidebar.panellist'))
  assert.ok(names.includes('sidebar.footer.action'))
  assert.equal(stripRegistration.options['id'], 'cysuo-quota-strip')
  assert.equal(stripRegistration.options['order'], 10)
})

test('strip renders the balance line inside the sidebar footer slot', async () => {
  setBalance(128.4567)
  const first = renderStrip(true, PEAK_MS)
  assert.ok(first.text.includes('词元所'))
  fakeReact.runEffects()
  await settle()
  const second = renderStrip(true, PEAK_MS)
  assert.ok(second.text.includes('¥128.46'), `amount missing: ${second.text}`)
  const row = findByAttr(second.tree, 'data-cysuo-strip')
  assert.ok(row !== null)
  assert.equal(row?.props['data-cysuo-strip'], 'wide')
  assert.equal(row?.props['role'], 'status')
  assert.equal(row?.props['aria-live'], 'polite')
})

test('peak period paints the dot red and shows the badge', () => {
  const peak = renderStrip(true, PEAK_MS)
  const dot = findByAttr(peak.tree, 'data-cysuo-dot')
  assert.ok(dot !== null)
  assert.equal((dot?.props['style'] as Record<string, string>)['background'], '#ef4444')
  assert.ok(peak.text.includes('高峰期'), peak.text)
  assert.ok(peak.text.includes('至 12:00'), peak.text)
})

test('off-peak period paints the dot green', () => {
  const offpeak = renderStrip(true, OFFPEAK_MS)
  const dot = findByAttr(offpeak.tree, 'data-cysuo-dot')
  assert.ok(dot !== null)
  assert.equal((dot?.props['style'] as Record<string, string>)['background'], '#10b981')
  assert.ok(offpeak.text.includes('低谷期'), offpeak.text)
  assert.ok(offpeak.text.includes('至 14:00'), offpeak.text)
})

test('weekend off-peak names the weekend explicitly', () => {
  const weekend = renderStrip(true, WEEKEND_MS)
  assert.ok(weekend.text.includes('低谷期 · 周末'), weekend.text)
  const dot = findByAttr(weekend.tree, 'data-cysuo-dot')
  assert.equal((dot?.props['style'] as Record<string, string>)['background'], '#10b981')
})

test('the row height matches the sidebar footer rhythm', () => {
  const rendered = renderStrip(true, PEAK_MS)
  const row = findByAttr(rendered.tree, 'data-cysuo-strip')
  assert.equal((row?.props['style'] as Record<string, string>)['height'], '39px')
})

test('rail form renders a button that opens the panel', () => {
  const rail = renderStrip(false, PEAK_MS)
  const button = findByAttr(rail.tree, 'data-cysuo-strip')
  assert.ok(button !== null)
  assert.equal(button?.props['data-cysuo-strip'], 'rail')
  assert.equal(button?.props['type'], 'button')
  const label = String(button?.props['aria-label'])
  assert.ok(label.includes('词元所余额'), label)
  const onClick = button?.props['onClick'] as () => void
  onClick()
  assert.deepEqual(selected, ['cysuo-quota'])
})

test('failure state keeps the badge and replaces the amount', async () => {
  routes.set('GET /plugins/cysuo-quota/api/balance', () => ({ ok: false, code: 'unauthorized', message: '上游拒绝（HTTP 401）' }))
  const before = renderStrip(true, PEAK_MS)
  assert.ok(before.text.includes('高峰'))
  const storeModule = await import('../src/data/quota-store.ts')
  storeModule.quotaStore.refresh(true)
  await settle()
  const after = renderStrip(true, PEAK_MS)
  assert.ok(after.text.includes('同步失败'), after.text)
})

test('missing credentials render a dash instead of zero', async () => {
  setBalance(null)
  const storeModule = await import('../src/data/quota-store.ts')
  storeModule.quotaStore.refresh(true)
  await settle()
  const rendered = renderStrip(true, PEAK_MS)
  assert.ok(rendered.text.includes('—'), rendered.text)
  assert.equal(rendered.text.includes('¥0.00'), false)
})

test('every rendered strip stays free of comments in the built artifact', async () => {
  const source = await readFile(clientPath, 'utf8')
  assert.equal(source.indexOf('/*'), -1)
  assert.equal(/^\s*\/\//mu.test(source), false)
})


test('the row keeps a compact footprint for narrow sidebars', () => {
  const rendered = renderStrip(true, PEAK_MS)
  const label = rendered.text.indexOf('词元所')
  assert.ok(label >= 0)
  assert.equal(rendered.text.includes('词元所余额'), false)
  const row = findByAttr(rendered.tree, 'data-cysuo-strip')
  const style = row?.props['style'] as Record<string, string>
  assert.equal(style['gap'], '6px')
  assert.equal(style['padding'], '0')
})

Date.now = realNow