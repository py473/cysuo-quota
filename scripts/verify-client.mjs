import { readFileSync } from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import { pathToFileURL, fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const clientPath = path.join(here, '..', 'client.js')

const failures = []
function check(name, fn) {
  try {
    fn()
    console.log(`  ok   ${name}`)
  } catch (error) {
    failures.push(`${name}: ${error.message}`)
    console.log(`  FAIL ${name}: ${error.message}`)
  }
}

let hookIndex = 0
const hookRuntime = { states: [], refs: [], effects: [] }

const fakeReact = {
  createElement(type, props, ...children) {
    const flat = children.length <= 1 ? children[0] : children
    return { type, props: Object.assign({}, props, flat === undefined ? {} : { children: flat }) }
  },
  useState(initial) {
    const idx = hookIndex++
    if (!(idx in hookRuntime.states)) hookRuntime.states[idx] = typeof initial === 'function' ? initial() : initial
    const set = (next) => {
      hookRuntime.states[idx] = typeof next === 'function' ? next(hookRuntime.states[idx]) : next
    }
    return [hookRuntime.states[idx], set]
  },
  useRef(initial) {
    const idx = hookIndex++
    if (!(idx in hookRuntime.refs)) hookRuntime.refs[idx] = { current: initial }
    return hookRuntime.refs[idx]
  },
  useEffect(fn) {
    const idx = hookIndex++
    if (!hookRuntime.effects.some((e) => e.idx === idx)) hookRuntime.effects.push({ idx, fn })
  },
  useMemo(factory) {
    return factory()
  },
  useCallback(callback) {
    return callback
  },
}

const listeners = new Map()
const realSetTimeout = globalThis.setTimeout

Object.defineProperty(globalThis, 'setInterval', { value: () => 1, writable: true, configurable: true })
Object.defineProperty(globalThis, 'clearInterval', { value: () => {}, writable: true, configurable: true })
Object.defineProperty(globalThis, 'setTimeout', { value: () => 0, writable: true, configurable: true })

globalThis.window = {
  __ModuleLoader__: {
    load(spec) {
      globalThis.window.__loaded = spec
    },
  },
  setInterval: () => 1,
  clearInterval: () => {},
  setTimeout: () => 0,
  clearTimeout: () => {},
  location: { origin: 'http://127.0.0.1:65253' },
}
globalThis.document = {
  visibilityState: 'visible',
  getElementById: () => null,
  createElement: () => ({ remove() {}, style: {}, appendChild() {} }),
  head: { appendChild() {} },
  addEventListener: (type, fn) => { listeners.set(type, fn) },
  removeEventListener: (type) => { listeners.delete(type) },
}

let routes = new Map()
const calls = []

globalThis.fetch = async (url, init) => {
  const method = (init && init.method) || 'GET'
  calls.push({ url: String(url), method })
  const key = `${method} ${String(url)}`
  const handler = routes.get(key)
  const body = handler ? handler(method === 'POST' && init ? init.body : undefined) : undefined
  return {
    status: body === undefined ? 404 : 200,
    json: async () => body ?? null,
    text: async () => JSON.stringify(body ?? ''),
  }
}

await import(pathToFileURL(clientPath).href)

check('通过 __ModuleLoader__ 自注册，且 id 正确', () => {
  assert.ok(globalThis.window.__loaded, '没有调用 __ModuleLoader__.load')
  assert.equal(globalThis.window.__loaded.id, 'cysuo-quota')
  assert.equal(typeof globalThis.window.__loaded.factory, 'function')
})

const api = globalThis.window.__loaded.factory((spec) => {
  assert.equal(spec, 'react', '只应 require react')
  return fakeReact
})

check('导出 name / inject / apply', () => {
  assert.equal(api.name, 'cysuo-quota')
  assert.ok(Array.isArray(api.inject), 'inject 必须是数组')
  assert.ok(api.inject.includes('slots'), 'inject 必须含 slots')
  assert.ok(api.inject.includes('layout'), 'inject 必须含 layout')
  assert.equal(typeof api.apply, 'function')
})

const registered = []
const selected = []
const fakeCtx = {
  slots: {
    inject(name, callback) {
      callback()
      return () => {}
    },
    register(options, component) {
      registered.push({ options, component })
      return () => {}
    },
  },
  layout: {
    selectPanel(panelId) {
      selected.push(panelId)
    },
  },
}

api.apply(fakeCtx)

check('注册主面板：main + key', () => {
  const main = registered.find((r) => r.options.name === 'main')
  assert.ok(main, '没有注册 main')
  assert.equal(main.options.key, 'cysuo-quota')
  assert.equal(typeof main.component, 'function')
})

check('注册左侧栏入口：sidebar.panellist + id/order/label', () => {
  const entry = registered.find((r) => r.options.name === 'sidebar.panellist')
  assert.ok(entry, '没有注册 sidebar.panellist')
  assert.equal(entry.options.id, 'cysuo-quota')
  assert.equal(typeof entry.options.order, 'number')
  assert.equal(entry.options.label(), '词元所额度')
})

check('注册侧栏底部余额条：sidebar.footer.action（登录账号上方）', () => {
  const strip = registered.find((r) => r.options.name === 'sidebar.footer.action')
  assert.ok(strip, '没有注册 sidebar.footer.action')
  assert.equal(strip.options.id, 'cysuo-quota-strip')
  assert.equal(typeof strip.options.order, 'number')
  assert.equal(typeof strip.component, 'function')
})

check('余额条宽形态渲染 data-cysuo-strip，窄形态渲染按钮', () => {
  const strip = registered.find((r) => r.options.name === 'sidebar.footer.action').component
  const wideTree = strip({ wide: true })
  assert.equal(wideTree.props['data-cysuo-strip'], 'wide')
  const railTree = strip({ wide: false })
  assert.equal(railTree.props['data-cysuo-strip'], 'rail')
  railTree.props.onClick()
  assert.deepEqual(selected, ['cysuo-quota'])
})

routes.set('GET /cysuo-quota/api/state', () => ({
  ok: true,
  state: {
    configured: true, host: 'https://www.cysuo.com', intervalMs: 60000,
    hasSnapshot: false, cookieHint: '已保存（36 字符）',
  },
}))
routes.set('GET /cysuo-quota/api/balance', () => ({
  ok: true, available: 128.4567, cash: 100, gift: 28.4567, pending: 3.2,
  debt: 0, arrears: false, currency: 'CNY', fetchedAt: '2026-12-06T01:04:07.000Z',
}))

function collectText(node, out = []) {
  if (node === null || node === undefined || node === false) return out
  if (typeof node === 'string' || typeof node === 'number') {
    out.push(String(node))
    return out
  }
  if (Array.isArray(node)) {
    for (const child of node) collectText(child, out)
    return out
  }
  if (typeof node === 'object' && 'props' in node) {
    if (typeof node.type === 'function') {
      collectText(node.type(node.props), out)
      return out
    }
    collectText(node.props.children, out)
  }
  return out
}

const Panel = registered.find((r) => r.options.name === 'main').component
const Icon = registered.find((r) => r.options.name === 'sidebar.panellist').component

function renderOnce(Component) {
  hookIndex = 0
  return Component({})
}

const first = renderOnce(Panel)
check('首屏渲染成功且含标题与待同步状态', () => {
  const text = collectText(first).join(' ')
  assert.ok(text.includes('词元所额度'), '缺少标题')
  assert.ok(text.includes('可用余额'), '缺少余额标签')
  assert.ok(text.includes('正在同步'), '缺少同步中状态：' + text.slice(0, 120))
})

await Promise.resolve()
for (const effect of hookRuntime.effects) effect.fn()
await new Promise((resolve) => realSetTimeout(resolve, 40))

const secondText = collectText(renderOnce(Panel)).join(' ')

check('触发一次 /state 与 /balance 请求', () => {
  const urls = calls.map((c) => c.url)
  assert.ok(urls.includes('/cysuo-quota/api/state'), '没请求 state')
  assert.ok(urls.includes('/cysuo-quota/api/balance'), '没请求 balance')
})

check('取数后显示格式化金额 ¥128.46', () => {
  assert.ok(secondText.includes('128.46'), '金额没渲染出来：' + secondText.slice(0, 200))
})

check('面板展示时段徽章与倒计时', () => {
  assert.ok(/高峰期|低谷期/.test(secondText), '缺少时段徽章：' + secondText.slice(0, 200))
  assert.ok(/距高峰|距低谷/.test(secondText), '缺少切换倒计时')
})

check('明细项按字段出现', () => {
  assert.ok(secondText.includes('现金余额'), '缺少现金余额')
  assert.ok(secondText.includes('赠送 / 返点'), '缺少赠送')
  assert.ok(secondText.includes('待结算'), '缺少待结算')
})

check('图标渲染 svg 且尊重 size', () => {
  const small = Icon({ size: 18, active: false })
  assert.equal(small.type, 'svg')
  assert.equal(small.props.width, 18)
  const big = Icon({ size: 24, active: true })
  assert.equal(big.props.width, 24)
})

const src = readFileSync(clientPath, 'utf8')

check('书签小工具仍指向 ingest 且基于当前 origin', () => {
  assert.ok(src.includes('javascript:'), '缺少 javascript: 书签构造')
  assert.ok(src.includes('/plugins/cysuo-quota/api/ingest'), '书签未指向 ingest')
  assert.ok(src.includes('credentials:"include"'), '书签没带上凭据')
  assert.ok(src.includes('window.open'), '书签未用 window.open 交付结果')
  assert.ok(src.includes('location.origin') || src.includes('location'), '书签应基于 location.origin 生成')
  assert.ok(!/127\.0\.0\.1:\d{4,5}/.test(src), '客户端不应写死本机端口')
})

check('客户端不再引用已移除的自动获取接口', () => {
  for (const gone of ['/autodetect', '/import-clipboard', '/api/probe']) {
    assert.ok(!src.includes(gone), '客户端仍在引用 ' + gone)
  }
  assert.ok(!/自动检测本机浏览器/.test(src), '仍残留「自动检测」按钮文案')
  assert.ok(!/从剪贴板导入/.test(src), '仍残留「从剪贴板导入」按钮文案')
})

check('客户端不再提交 apiKey / csrf 字段', () => {
  assert.ok(!/apiKey/.test(src), '仍残留 apiKey')
  assert.ok(!/\bcsrf\s*:/.test(src), '仍把 csrf 当作字段提交')
  assert.ok(!/draft\.csrf/.test(src), '仍在读写 draft.csrf')
})

check('客户端 API 基址不落在 /plugins/<pkg> 下（避免遮蔽客户端产物）', () => {
  assert.ok(src.includes('"/cysuo-quota/api"'), 'API 基址不是 /cysuo-quota/api')
  assert.ok(!src.includes('"/plugins/cysuo-quota/api"'), '仍在用会遮蔽产物的旧基址')
  const ingestHits = src.match(/\/plugins\/cysuo-quota\/api\/ingest/g) ?? []
  assert.ok(ingestHits.length > 0, '书签仍应指向兼容 ingest 路由')
})

check('产物不含任何注释', () => {
  assert.equal(src.includes('/* @__PURE__ */'), false, '仍带打包器注解')
  assert.equal(/^\s*\/\/ /mu.test(src), false, '仍带路径注释')
})

if (failures.length > 0) {
  console.error(`\n${failures.length} 项失败:`)
  for (const line of failures) console.error(' - ' + line)
  process.exit(1)
}
console.log('\n全部通过。')
