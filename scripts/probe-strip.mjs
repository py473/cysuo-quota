import { spawn } from 'node:child_process'
import { mkdtemp, readFile, writeFile, mkdir } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..')
const EVIDENCE = path.join(ROOT, 'docs', 'plans', 'evidence')
const PORT = Number(process.env['PROBE_PORT'] ?? 9433)

const CHROME_CANDIDATES = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
]

const CASES = [
  { id: 'peak', atMs: Date.parse('2026-12-14T02:00:00Z'), expectBadge: '高峰期', expectColor: 'rgb(239, 68, 68)' },
  { id: 'offpeak', atMs: Date.parse('2026-12-14T04:30:00Z'), expectBadge: '低谷期', expectColor: 'rgb(16, 185, 129)' },
  { id: 'weekend', atMs: Date.parse('2026-12-19T03:00:00Z'), expectBadge: '低谷期 · 周末', expectColor: 'rgb(16, 185, 129)' },
  { id: 'friday-close', atMs: Date.parse('2026-12-18T10:00:00Z'), expectBadge: '低谷期', expectColor: 'rgb(16, 185, 129)' },
]

function findChrome() {
  for (const candidate of CHROME_CANDIDATES) {
    try {
      readFileSync(candidate)
      return candidate
    } catch {
      continue
    }
  }
  return null
}

async function waitForEndpoint(port, deadlineMs) {
  const started = Date.now()
  while (Date.now() - started < deadlineMs) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/version`)
      if (response.ok) return await response.json()
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 200))
    }
  }
  throw new Error('devtools endpoint did not come up')
}

function connect(webSocketDebuggerUrl) {
  const socket = new WebSocket(webSocketDebuggerUrl)
  let seq = 0
  const pending = new Map()
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(event.data)
    if (message.id === undefined) return
    const slot = pending.get(message.id)
    if (slot === undefined) return
    pending.delete(message.id)
    if (message.error !== undefined) slot.reject(new Error(`${message.error.message}`))
    else slot.resolve(message.result)
  })
  const ready = new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true })
    socket.addEventListener('error', reject, { once: true })
  })
  function send(method, params, sessionId) {
    seq += 1
    const id = seq
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject })
      socket.send(JSON.stringify({ id, method, params, ...(sessionId === undefined ? {} : { sessionId }) }))
    })
  }
  return { socket, ready, send }
}

const FAKE_REACT_SOURCE = `(() => {
  const holder = { states: [], refs: [], effects: [], index: 0 }
  const api = {
    createElement(type, props, ...children) {
      const flat = children.length <= 1 ? children[0] : children
      const merged = Object.assign({}, props || {})
      if (flat !== undefined) merged.children = flat
      return { type, props: merged }
    },
    useState(initial) {
      const index = holder.index++
      if (!(index in holder.states)) holder.states[index] = typeof initial === 'function' ? initial() : initial
      const set = (next) => {
        holder.states[index] = typeof next === 'function' ? next(holder.states[index]) : next
      }
      return [holder.states[index], set]
    },
    useRef(initial) {
      const index = holder.index++
      if (!(index in holder.refs)) holder.refs[index] = { current: initial }
      return holder.refs[index]
    },
    useEffect(run) {
      const index = holder.index++
      if (!holder.effects.some((effect) => effect.index === index)) holder.effects.push({ index, run })
    },
    useMemo(factory) { return factory() },
    useCallback(callback) { return callback }
  }
  window.__fakeReact = api
  window.__holder = holder
  window.__ModuleLoader__ = { load(spec) { window.__spec = spec } }
})()`

const RENDER_SOURCE = `(() => {
  function render(node, parent) {
    if (node === null || node === undefined || node === false) return
    if (typeof node === 'string' || typeof node === 'number') {
      parent.appendChild(document.createTextNode(String(node)))
      return
    }
    if (Array.isArray(node)) {
      for (const child of node) render(child, parent)
      return
    }
    if (typeof node === 'object') {
      if (typeof node.type === 'function') {
        render(node.type(node.props), parent)
        return
      }
      const element = document.createElement(String(node.type))
      const props = node.props || {}
      for (const key of Object.keys(props)) {
        if (key === 'children' || key.startsWith('on') || key === 'key') continue
        if (key === 'style') {
          Object.assign(element.style, props[key])
          continue
        }
        element.setAttribute(key, String(props[key]))
      }
      render(props.children, element)
      parent.appendChild(element)
    }
  }
  window.__render = render
})()`

const PROBE_SOURCE = `(() => {
  const api = window.__spec.factory(() => window.__fakeReact)
  const registrations = []
  api.apply({
    slots: {
      inject(_name, callback) { callback(); return () => undefined },
      register(options, component) { registrations.push({ options, component }); return () => undefined }
    },
    layout: { selectPanel(panelId) { window.__selected = panelId } }
  })
  const strip = registrations.find((entry) => entry.options.name === 'sidebar.footer.action')
  if (!strip) return { ok: false, reason: 'strip slot missing' }
  window.__strip = strip.component
  return {
    ok: true,
    slots: registrations.map((entry) => entry.options.name),
    stripId: strip.options.id,
    stripOrder: strip.options.order
  }
})()`

function stageSource(width) {
  return `(() => {
  document.body.innerHTML = ''
  document.body.style.margin = '0'
  document.body.style.background = '#f9fafb'
  const frame = document.createElement('div')
  frame.id = 'sidebar'
  frame.style.width = '${width}px'
  frame.style.padding = '6px 8px'
  frame.style.boxSizing = 'border-box'
  frame.style.display = 'flex'
  frame.style.flexDirection = 'column'
  frame.style.justifyContent = 'flex-end'
  frame.style.height = '120px'
  frame.style.gap = '4px'
  frame.style.fontFamily = 'system-ui, "Microsoft YaHei", sans-serif'
  frame.style.color = '#1f2328'
  const footer = document.createElement('div')
  footer.id = 'footer-actions'
  footer.style.display = 'flex'
  footer.style.width = '100%'
  const settingsArea = document.createElement('div')
  settingsArea.id = 'settings-area'
  settingsArea.style.display = 'flex'
  settingsArea.style.alignItems = 'center'
  settingsArea.style.gap = '8px'
  settingsArea.style.height = '36px'
  settingsArea.innerHTML = '<span style="font-size:13px">登录账号</span>'
  frame.appendChild(footer)
  frame.appendChild(settingsArea)
  document.body.appendChild(frame)
  return true
})()`
}

function probeScript(atMs, wide) {
  return `(() => {
    window.__cysuoClock__ = { now: () => ${atMs} }
    window.__holder.states.length = 0
    window.__holder.effects.length = 0
    window.__holder.index = 0
    const host = document.getElementById('footer-actions')
    host.innerHTML = ''
    window.__render(window.__strip({ wide: ${wide} }), host)
    for (const effect of window.__holder.effects) {
      const cleanup = effect.run()
      if (typeof cleanup === 'function') window.__holder.effects.push({ index: -1, run: cleanup })
    }
    return true
  })()`
}


function rerenderScript(atMs, wide) {
  return `(() => {
    window.__cysuoClock__ = { now: () => ${atMs} }
    window.__holder.states.length = 0
    window.__holder.effects.length = 0
    window.__holder.index = 0
    const host = document.getElementById('footer-actions')
    host.innerHTML = ''
    window.__render(window.__strip({ wide: ${wide} }), host)
    return true
  })()`
}

function settleScript(available) {
  return `(async () => {
    window.__cysuoClock__ = window.__cysuoClock__ || { now: () => ${Date.now()} }
    const store = window.__cysuoStore
    await new Promise((resolve) => setTimeout(resolve, 60))
    window.__holder.states.length = 0
    window.__holder.effects.length = 0
    window.__holder.index = 0
    const host = document.getElementById('footer-actions')
    host.innerHTML = ''
    window.__render(window.__strip({ wide: true }), host)
    return ${available}
  })()`
}

async function main() {
  const chrome = findChrome()
  if (chrome === null) {
    if (process.argv.includes('--allow-missing-browser')) {
      console.log('probe skipped: no chromium executable found')
      return
    }
    throw new Error('no chromium executable found; pass --allow-missing-browser to skip')
  }
  const profileDir = await mkdtemp(path.join(tmpdir(), 'cysuo-probe-'))
  const child = spawn(chrome, [
    '--headless=new',
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${profileDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-gpu',
    'about:blank',
  ], { stdio: 'ignore' })

  const version = await waitForEndpoint(PORT, 15000)
  const client = connect(version.webSocketDebuggerUrl)
  await client.ready

  const target = await client.send('Target.createTarget', { url: 'about:blank' })
  const attached = await client.send('Target.attachToTarget', { targetId: target.targetId, flatten: true })
  const sessionId = attached.sessionId
  const page = (method, params) => client.send(method, params, sessionId)

  await page('Page.enable')
  await page('Runtime.enable')

  const evaluate = async (expression) => {
    const result = await page('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (result.exceptionDetails !== undefined) {
      throw new Error(JSON.stringify(result.exceptionDetails.exception ?? result.exceptionDetails.text))
    }
    return result.result.value
  }

  const clientSource = await readFile(path.join(ROOT, 'client.js'), 'utf8')

  await page('Page.navigate', { url: 'about:blank' })
  await new Promise((resolve) => setTimeout(resolve, 400))

  await evaluate(FAKE_REACT_SOURCE)
  await evaluate(RENDER_SOURCE)
  await evaluate(clientSource)
  const contract = await evaluate(PROBE_SOURCE)
  if (contract.ok !== true) throw new Error(`probe contract failed: ${JSON.stringify(contract)}`)

  await evaluate(`(() => {
    window.fetch = async (url) => {
      const text = String(url)
      if (text.includes('/state')) {
        return { status: 200, json: async () => ({ ok: true, state: { configured: true, host: 'https://www.cysuo.com', intervalMs: 60000, hasSnapshot: false, cookieHint: '已保存（36 字符）' } }) }
      }
      return { status: 200, json: async () => ({ ok: true, available: 128.4567, cash: 100, gift: 28.4567, pending: 3.2, debt: 0, arrears: false, currency: 'CNY', fetchedAt: '2026-12-14T02:00:00Z' }) }
    }
    return true
  })()`)

  await evaluate(stageSource(361))

  await mkdir(EVIDENCE, { recursive: true })

  const observed = []
  for (const item of CASES) {
    await evaluate(probeScript(item.atMs, true))
    await new Promise((resolve) => setTimeout(resolve, 150))
    await evaluate(rerenderScript(item.atMs, true))
    await new Promise((resolve) => setTimeout(resolve, 60))
    const facts = await evaluate(`(() => {
      const row = document.querySelector('[data-cysuo-strip]')
      const dot = document.querySelector('[data-cysuo-dot]')
      const badge = document.querySelector('[data-cysuo-badge]')
      const amount = document.querySelector('[data-cysuo-amount]')
      if (!row || !dot || !badge) return { missing: true }
      const rowStyle = getComputedStyle(row)
      const dotStyle = getComputedStyle(dot)
      const badgeStyle = getComputedStyle(badge)
      const rect = row.getBoundingClientRect()
      return {
        text: row.textContent,
        rowHeight: rowStyle.height,
        rowWidth: Math.round(rect.width),
        dotColor: dotStyle.backgroundColor,
        badgeText: badge.textContent,
        badgeColor: badgeStyle.color,
        amountText: amount ? amount.textContent : null,
        overflow: row.scrollWidth > row.clientWidth + 1,
        parentSlot: row.parentElement ? row.parentElement.id : null,
        settingsBelow: (() => {
          const area = document.getElementById('settings-area')
          if (!area) return null
          return Math.round(area.getBoundingClientRect().top - rect.bottom)
        })()
      }
    })()`)
    observed.push({ id: item.id, ...facts })

    const shot = await page('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
    await writeFile(path.join(EVIDENCE, `strip-${item.id}.png`), Buffer.from(shot.data, 'base64'), { encoding: 'base64' })
  }

  await evaluate(probeScript(CASES[0].atMs, false))
  await new Promise((resolve) => setTimeout(resolve, 100))
  const rail = await evaluate(`(() => {
    const node = document.querySelector('[data-cysuo-strip]')
    if (!node) return { missing: true }
    const style = getComputedStyle(node)
    return { tag: node.tagName, width: style.width, height: style.height, label: node.getAttribute('aria-label') }
  })()`)
  const railShot = await page('Page.captureScreenshot', { format: 'png' })
  await writeFile(path.join(EVIDENCE, 'strip-rail.png'), Buffer.from(railShot.data, 'base64'), { encoding: 'base64' })

  const WIDTHS = [361, 240]
  const responsive = []
  for (const width of WIDTHS) {
    await evaluate(stageSource(width))
    await evaluate(probeScript(CASES[0].atMs, true))
    await new Promise((resolve) => setTimeout(resolve, 150))
    await evaluate(rerenderScript(CASES[0].atMs, true))
    await new Promise((resolve) => setTimeout(resolve, 60))
    const fact = await evaluate(`(() => {
      const row = document.querySelector('[data-cysuo-strip]')
      if (!row) return { missing: true }
      const rect = row.getBoundingClientRect()
      const tail = row.lastElementChild
      return {
        width: ${width},
        rowWidth: Math.round(rect.width),
        contentWidth: row.scrollWidth,
        overflow: row.scrollWidth > row.clientWidth + 1,
        tailClipped: tail === null ? null : tail.scrollWidth > tail.clientWidth + 1,
        text: row.textContent
      }
    })()`)
    responsive.push(fact)
  }

  const measured = await evaluate(`(() => {
    const ctx = document.createElement('canvas').getContext('2d')
    const read = (font, text) => {
      ctx.font = font
      return Math.round(ctx.measureText(text).width * 10) / 10
    }
    const family = 'system-ui, "Microsoft YaHei", sans-serif'
    return {
      oldLabel: read('500 13px ' + family, '词元所余额'),
      newLabel: read('500 12px ' + family, '词元所'),
      oldTail: read('11px ' + family, '距低谷 2 小时'),
      newTail: read('11px ' + family, '至 12:00')
    }
  })()`)

  const failures = []
  for (const item of CASES) {
    const row = observed.find((entry) => entry.id === item.id)
    if (row === undefined || row.missing === true) {
      failures.push(`${item.id}: strip element missing`)
      continue
    }
    if (row.badgeText !== item.expectBadge) failures.push(`${item.id}: badge ${row.badgeText} != ${item.expectBadge}`)
    if (row.dotColor !== item.expectColor) failures.push(`${item.id}: dot ${row.dotColor} != ${item.expectColor}`)
    if (row.rowHeight !== '39px') failures.push(`${item.id}: height ${row.rowHeight}`)
    if (row.overflow === true) failures.push(`${item.id}: row overflows its slot`)
    if (row.amountText !== '¥128.46') failures.push(`${item.id}: amount ${row.amountText}`)
    if (row.settingsBelow === null || row.settingsBelow < 0) failures.push(`${item.id}: row overlaps the account row`)
  }
  if (rail.tag !== 'BUTTON') failures.push(`rail: node is ${rail.tag}`)
  for (const entry of responsive) {
    if (entry.missing === true) {
      failures.push(`width ${entry.width}: strip element missing`)
      continue
    }
    if (entry.overflow === true) failures.push(`width ${entry.width}: row overflows (${entry.contentWidth} > ${entry.rowWidth})`)
    if (entry.tailClipped === true) failures.push(`width ${entry.width}: trailing text is clipped`)
    if (String(entry.text).includes('词元所余额')) failures.push(`width ${entry.width}: long label still rendered`)
  }

  console.log(JSON.stringify({ contract, observed, rail, responsive, measured, failures }, null, 2))

  client.socket.close()
  child.kill()

  if (failures.length > 0) {
    console.error(`probe failed: ${failures.length}`)
    process.exit(1)
  }
  console.log('probe passed')
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})