import { createServer } from 'node:http'
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'

const home = mkdtempSync(path.join(tmpdir(), 'cysuo-quota-'))
process.env.DSH_HOME = home

const plugin = await import('../index.js')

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

let upstreamMode = 'ok'
let upstreamHits = 0
let lastCookie = ''
let lastCsrf = ''

const upstream = createServer((req, res) => {
  upstreamHits += 1
  lastCookie = req.headers.cookie ?? ''
  lastCsrf = req.headers['x-csrf-token'] ?? ''
  if (req.url.startsWith('/kog/v1/te/wallet/account/balance')) {
    if (upstreamMode === 'unauthorized') {
      res.writeHead(401, { 'content-type': 'application/json' })
      res.end('')
      return
    }
    if (upstreamMode === 'empty') {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ data: { accountId: 'x' } }))
      return
    }
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' })
    res.end(JSON.stringify({
      code: 0,
      data: {
        availableBalance: 128.4567,
        cashBalance: 100,
        giftBalance: 28.4567,
        pendingSettlement: 3.2,
        debt: 0,
        arrears: false,
        currency: 'CNY',
      },
    }))
    return
  }
  res.writeHead(404)
  res.end()
})

await new Promise((resolve) => upstream.listen(0, '127.0.0.1', resolve))
const upstreamOrigin = `http://127.0.0.1:${upstream.address().port}`

const COOKIE = 'SESSION=abcdef123456; __Host-csrf=zzz'

writeFileSync(path.join(home, 'cysuo-quota.state.json'), JSON.stringify({
  cookie: COOKIE,
  csrf: '',
  host: upstreamOrigin,
  intervalMs: 45000,
}), 'utf8')

const routes = []
const fakeCtx = {
  inject(deps, callback) {
    assert.deepEqual(deps, ['webServer'], '宿主半应只依赖 webServer')
    callback({
      webServer: {
        register(route) {
          routes.push(route)
          return () => {}
        },
      },
      effect(fn) { fn() },
    })
    return () => {}
  },
}

plugin.apply(fakeCtx)

const prefixRoute = routes.find((route) => route.kind === 'prefix')
const legacyRoute = routes.find((route) => route.kind === 'exact')

check('API 走独立 prefix，不占用 core 的 /plugins/<pkg> 客户端产物路径', () => {
  assert.equal(routes.length, 2, '应注册 prefix + 兼容 exact 两条路由')
  assert.ok(prefixRoute, '缺少 prefix 路由')
  assert.equal(prefixRoute.path, '/cysuo-quota')
  assert.ok(!prefixRoute.path.startsWith('/plugins/'), `prefix 会遮蔽客户端产物：${prefixRoute.path}`)
  assert.equal(typeof prefixRoute.handler, 'function')
  assert.equal(prefixRoute.auth, 'anonymous')
})

check('保留书签兼容路由，且是 exact（不遮蔽同包其他路径）', () => {
  assert.ok(legacyRoute, '缺少书签兼容路由')
  assert.equal(legacyRoute.path, '/plugins/cysuo-quota/api/ingest')
  assert.equal(legacyRoute.auth, 'anonymous')
  assert.equal(typeof legacyRoute.handler, 'function')
})

const handler = (req, res) => {
  const pathname = new URL(req.url ?? '/', 'http://localhost').pathname
  if (pathname === legacyRoute.path) return legacyRoute.handler(req, res)
  if (pathname === prefixRoute.path || pathname.startsWith(`${prefixRoute.path}/`)) {
    return prefixRoute.handler(req, res)
  }
  res.writeHead(404)
  res.end()
}
const app = createServer((req, res) => {
  const fail = (error) => {
    res.writeHead(500)
    res.end(String(error && error.message))
  }
  try {
    const pending = handler(req, res)
    if (pending && typeof pending.catch === 'function') pending.catch(fail)
  } catch (error) {
    fail(error)
  }
})
await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve))
const origin = `http://127.0.0.1:${app.address().port}`
const base = `${origin}/cysuo-quota`
const legacyBase = `${origin}/plugins/cysuo-quota`

async function get(pathname) {
  const res = await fetch(base + pathname)
  const text = await res.text()
  let json = null
  try { json = JSON.parse(text) } catch {  }
  return { status: res.status, json, text }
}

async function post(pathname, body) {
  const res = await fetch(base + pathname, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  const text = await res.text()
  let json = null
  try { json = JSON.parse(text) } catch {  }
  return { status: res.status, json, text }
}

async function head(pathname) {
  const res = await fetch(base + pathname, { method: 'HEAD' })
  return res.status
}

const state = await get('/api/state')
check('GET /api/state 标记已配置并回显间隔', () => {
  assert.equal(state.status, 200)
  assert.equal(state.json.ok, true)
  assert.equal(state.json.state.configured, true)
  assert.equal(state.json.state.intervalMs, 45000)
})

check('GET /api/state 不泄露 Cookie 内容', () => {
  assert.ok(!state.text.includes('abcdef123456'), '响应体里出现了 Cookie 值')
  assert.ok(!state.text.includes('__Host-csrf'), '响应体里出现了 Cookie 名')
  assert.equal(state.json.state.cookieLength, COOKIE.length)
})

const balance = await get('/api/balance')
check('GET /api/balance 归一化出可用余额', () => {
  assert.equal(balance.status, 200)
  assert.equal(balance.json.ok, true)
  assert.equal(balance.json.available, 128.4567)
  assert.equal(balance.json.cash, 100)
  assert.equal(balance.json.gift, 28.4567)
  assert.equal(balance.json.pending, 3.2)
  assert.equal(balance.json.currency, 'CNY')
  assert.ok(balance.json.fetchedAt, '缺少 fetchedAt')
  assert.ok(upstreamHits > 0, '上游没有被请求')
})

check('上游收到的 Cookie 与保存的一致', () => {
  assert.equal(lastCookie, COOKIE, '代理没有把会话 Cookie 带到上游')
})

upstreamMode = 'unauthorized'
const unauthorized = await get('/api/balance')
check('上游 401 映射为 unauthorized', () => {
  assert.equal(unauthorized.json.ok, false)
  assert.equal(unauthorized.json.code, 'unauthorized')
  assert.equal(unauthorized.json.status, 401)
})

upstreamMode = 'empty'
const empty = await get('/api/balance')
check('上游无额度字段时 available 为 null（不臆造 0）', () => {
  assert.equal(empty.json.ok, true)
  assert.equal(empty.json.available, null)
})

upstreamMode = 'ok'

const cfg = await post('/api/config', { cookie: 'SESSION=newcookie999', intervalMs: 20000 })
check('POST /api/config 保存并回显', () => {
  assert.equal(cfg.status, 200)
  assert.equal(cfg.json.ok, true)
  assert.equal(cfg.json.state.configured, true)
  assert.equal(cfg.json.state.intervalMs, 20000)
})

check('配置已落盘', () => {
  const saved = JSON.parse(readFileSync(path.join(home, 'cysuo-quota.state.json'), 'utf8'))
  assert.equal(saved.cookie, 'SESSION=newcookie999')
  assert.equal(saved.intervalMs, 20000)
})

const clamp = await post('/api/config', { intervalMs: 1000 })
check('过小的间隔按 15 秒下限保存', () => {
  assert.equal(clamp.json.state.intervalMs, 15000)
})

const big = await post('/api/config', { intervalMs: 99999999 })
check('过大的间隔按 1800 秒上限保存', () => {
  assert.equal(big.json.state.intervalMs, 1800000)
})

const noop = await post('/api/config', {})
check('空对象表示不改动且仍合法', () => {
  assert.equal(noop.status, 200)
  assert.equal(noop.json.ok, true)
  assert.equal(noop.json.state.intervalMs, 1800000)
})

const badJson = await fetch(base + '/api/config', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: '{oops',
})
const badJsonStatus = badJson.status
const badJsonBody = await badJson.json().catch(() => null)
check('非法 JSON 返回 400 与 bad-request', () => {
  assert.equal(badJsonStatus, 400)
  assert.equal(badJsonBody && badJsonBody.code, 'bad-request')
})

const missing = await get('/api/nope')
check('未知路由返回 404 且带路由清单', () => {
  assert.equal(missing.status, 404)
  assert.equal(missing.json.code, 'not-found')
  assert.ok(Array.isArray(missing.json.routes))
})

const headStatus = await head('/api/state')
check('HEAD /api/state 返回 200', () => {
  assert.equal(headStatus, 200)
})

await post('/api/config', { cookie: '' })
const unconfigured = await get('/api/balance')
check('无 Cookie 时返回 not-configured', () => {
  assert.equal(unconfigured.json.ok, false)
  assert.equal(unconfigured.json.code, 'not-configured')
})

const autoGone = await post('/api/autodetect', {})
check('POST /api/autodetect 已下线（404）', () => {
  assert.equal(autoGone.status, 404)
  assert.equal(autoGone.json.code, 'not-found')
})

const clipGone = await post('/api/import-clipboard', {})
check('POST /api/import-clipboard 已下线（404）', () => {
  assert.equal(clipGone.status, 404)
  assert.equal(clipGone.json.code, 'not-found')
})

const probeGone = await get('/api/probe')
check('GET /api/probe 已下线（404）', () => {
  assert.equal(probeGone.status, 404)
  assert.equal(probeGone.json.code, 'not-found')
})

const routesGone = await get('/api/nope')
check('404 路由清单不再列出已移除的端点', () => {
  const list = routesGone.json.routes.join(' ')
  assert.ok(!list.includes('autodetect'), '路由清单里仍有 autodetect')
  assert.ok(!list.includes('import-clipboard'), '路由清单里仍有 import-clipboard')
  assert.ok(!list.includes('/api/probe'), '路由清单里仍有 probe')
})

const statePath = path.join(home, 'cysuo-quota.state.json')
const beforeCsrf = JSON.parse(readFileSync(statePath, 'utf8'))
beforeCsrf.csrf = 'legacy-csrf-token'
writeFileSync(statePath, JSON.stringify(beforeCsrf), 'utf8')

const csrfKeep = await post('/api/config', { cookie: 'SESSION=keepcsrf1' })
check('保存配置时保留旧 state 里的 csrf', () => {
  assert.equal(csrfKeep.json.ok, true)
  const saved = JSON.parse(readFileSync(statePath, 'utf8'))
  assert.equal(saved.cookie, 'SESSION=keepcsrf1')
  assert.equal(saved.csrf, 'legacy-csrf-token', '旧 csrf 被丢弃了')
})

check('state 摘要只报告 csrf 是否存在，不回传其值', () => {
  assert.equal(csrfKeep.json.state.csrfSet, true)
  assert.ok(!JSON.stringify(csrfKeep.json).includes('legacy-csrf-token'), '摘要里回显了 csrf 值')
})

lastCsrf = ''
await get('/api/balance')
check('请求上游时带上保留的 csrf 头', () => {
  assert.equal(lastCsrf, 'legacy-csrf-token')
})
const csrfCleared = await post('/api/config', { cookie: '' })
check('清空 Cookie 的调用同样不丢 csrf', () => {
  assert.equal(csrfCleared.json.ok, true)
  const saved = JSON.parse(readFileSync(statePath, 'utf8'))
  assert.equal(saved.csrf, 'legacy-csrf-token')
})

await post('/api/config', { cookie: COOKIE })

async function ingest(query) {
  const res = await fetch(legacyBase + '/api/ingest' + query)
  return { status: res.status, html: await res.text() }
}

const ingestNone = await ingest('')
check('ingest 不带数据返回 400', () => {
  assert.equal(ingestNone.status, 400)
  assert.ok(ingestNone.html.includes('缺少数据'))
})

const badEnc = encodeURIComponent(Buffer.from('这不 是 json', 'utf8').toString('base64'))
const ingestBad = await ingest(`?d=${badEnc}`)
check('ingest 非法 JSON 返回 400 且提示解析失败', () => {
  assert.equal(ingestBad.status, 400)
  assert.ok(ingestBad.html.includes('解析失败'))
})

const noField = encodeURIComponent(Buffer.from(JSON.stringify({ data: { accountId: 'x' } }), 'utf8').toString('base64'))
const ingestNoField = await ingest(`?d=${noField}`)
check('ingest 无余额字段时提示且不写快照', () => {
  assert.equal(ingestNoField.status, 200)
  assert.ok(ingestNoField.html.includes('没有余额字段'))
})

const goodPayload = encodeURIComponent(Buffer.from(JSON.stringify({
  code: 0,
  data: { availableBalance: 66.88, cashBalance: 60, giftBalance: 6.88, debt: 0, arrears: false, currency: 'CNY' },
}), 'utf8').toString('base64'))
const ingestOk = await ingest(`?d=${goodPayload}`)
check('ingest 成功时回执含金额', () => {
  assert.equal(ingestOk.status, 200)
  assert.ok(ingestOk.html.includes('已同步'))
  assert.ok(ingestOk.html.includes('66.88'))
})

const legacyPost = await fetch(`${legacyBase}/api/ingest`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: '{}',
})
check('书签兼容路由只接受 GET', () => {
  assert.equal(legacyPost.status, 404)
})

const legacyState = await fetch(`${legacyBase}/api/state`)
check('旧 /plugins/<pkg>/api/state 不再由插件接管，让位给客户端产物', () => {
  assert.equal(legacyState.status, 404)
})

const prefixIngest = await fetch(`${base}/api/ingest?d=${goodPayload}`)
check('新 prefix 下 ingest 同样可用', () => {
  assert.equal(prefixIngest.status, 200)
})

check('快照已落盘', () => {
  const saved = JSON.parse(readFileSync(path.join(home, 'cysuo-quota.state.json'), 'utf8'))
  assert.equal(saved.snapshot.available, 66.88)
  assert.equal(saved.snapshot.cash, 60)
  assert.ok(saved.snapshot.fetchedAt, '缺少 fetchedAt')
})

await post('/api/config', { cookie: '', authorization: '' })
const snapOnly = await get('/api/balance')
check('无凭据时余额接口降级返回快照并标注 source', () => {
  assert.equal(snapOnly.json.ok, true)
  assert.equal(snapOnly.json.source, 'snapshot')
  assert.equal(snapOnly.json.available, 66.88)
})

const stateSnap = await get('/api/state')
check('state 暴露 hasSnapshot 与 snapshotAt', () => {
  assert.equal(stateSnap.json.state.hasSnapshot, true)
  assert.equal(stateSnap.json.state.configured, false)
  assert.ok(stateSnap.json.state.snapshotAt.length > 0)
})

await new Promise((resolve) => app.close(resolve))
await new Promise((resolve) => upstream.close(resolve))
rmSync(home, { recursive: true, force: true })

if (failures.length > 0) {
  console.error(`\n${failures.length} 项失败:`)
  for (const line of failures) console.error(' - ' + line)
  process.exit(1)
}
console.log('\n全部通过。')
