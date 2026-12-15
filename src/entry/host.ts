import { readFileSync, writeFileSync, renameSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { systemClock } from '../data/clock.ts'

export const NS = 'cysuo-quota'

export const ROUTE_PREFIX = `/${NS}`

export const INGEST_PATH = `${ROUTE_PREFIX}/api/ingest`

export const LEGACY_INGEST_PATH = `/plugins/${NS}/api/ingest`

const DEFAULT_HOST = 'https://www.cysuo.com'

const BALANCE_PATH = '/kog/v1/te/wallet/account/balance'

const MIN_INTERVAL_MS = 15_000

const MAX_INTERVAL_MS = 1_800_000

const DEFAULT_INTERVAL_MS = 60_000

const UPSTREAM_TIMEOUT_MS = 15_000

const MAX_BODY_BYTES = 64 * 1024

const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'

const STATE_FILE_NAME = `${NS}.state.json`

interface SnapshotPayload {
  readonly available: number | null
  readonly cash: number | null
  readonly gift: number | null
  readonly pending: number | null
  readonly debt: number | null
  readonly arrears: boolean
  readonly currency: string
  readonly fetchedAt: string
}

interface PluginState {
  readonly cookie: string
  readonly csrf: string
  readonly host: string
  readonly intervalMs: number
  readonly snapshot: SnapshotPayload | null
}

export interface PublicState {
  readonly configured: boolean
  readonly host: string
  readonly intervalMs: number
  readonly hasCookie: boolean
  readonly cookieLength: number
  readonly cookieHint: string
  readonly csrfSet: boolean
  readonly hasSnapshot: boolean
  readonly snapshotAt: string
}

export interface BalanceFields {
  readonly available: number | null
  readonly debt: number | null
  readonly cash: number | null
  readonly gift: number | null
  readonly pending: number | null
  readonly arrears: boolean
  readonly currency: string
  readonly fields: readonly string[]
}

export type BalanceResult =
  | { readonly ok: true; readonly status: number; readonly available: number | null; readonly debt: number | null; readonly cash: number | null; readonly gift: number | null; readonly pending: number | null; readonly arrears: boolean; readonly currency: string; readonly fields: readonly string[]; readonly fetchedAt: string }
  | { readonly ok: false; readonly code: string; readonly status?: number; readonly message: string; readonly sample?: string }

const DEFAULT_STATE: PluginState = {
  cookie: '',
  csrf: '',
  host: DEFAULT_HOST,
  intervalMs: DEFAULT_INTERVAL_MS,
  snapshot: null,
}

export function dshHome(): string {
  const configured = (process.env['DSH_HOME'] ?? '').trim()
  return configured === '' ? path.join(os.homedir(), '.dsh') : configured
}

export function stateFilePath(): string {
  return path.join(dshHome(), STATE_FILE_NAME)
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function normalizeHost(value: unknown): string {
  const raw = typeof value === 'string' ? value.trim() : ''
  if (raw === '') return DEFAULT_HOST
  return raw.replace(/\/+$/, '')
}

export function clampInterval(value: unknown, fallback: number = DEFAULT_INTERVAL_MS): number {
  const numeric = Number(value)
  if (!Number.isFinite(numeric)) return fallback
  return Math.min(MAX_INTERVAL_MS, Math.max(MIN_INTERVAL_MS, Math.round(numeric)))
}

function normalizeSnapshot(value: unknown): SnapshotPayload | null {
  if (!isRecord(value)) return null
  const available = typeof value['available'] === 'number' ? value['available'] : null
  return {
    available,
    cash: typeof value['cash'] === 'number' ? value['cash'] : null,
    gift: typeof value['gift'] === 'number' ? value['gift'] : null,
    pending: typeof value['pending'] === 'number' ? value['pending'] : null,
    debt: typeof value['debt'] === 'number' ? value['debt'] : null,
    arrears: value['arrears'] === true,
    currency: typeof value['currency'] === 'string' ? value['currency'] : 'CNY',
    fetchedAt: typeof value['fetchedAt'] === 'string' ? value['fetchedAt'] : '',
  }
}

export function normalizeState(raw: unknown): PluginState {
  const source = isRecord(raw) ? raw : {}
  return {
    cookie: typeof source['cookie'] === 'string' ? source['cookie'].trim() : '',
    csrf: typeof source['csrf'] === 'string' ? source['csrf'].trim() : '',
    host: normalizeHost(source['host']),
    intervalMs: clampInterval(source['intervalMs']),
    snapshot: normalizeSnapshot(source['snapshot']),
  }
}

export function loadState(): PluginState {
  try {
    const parsed: unknown = JSON.parse(readFileSync(stateFilePath(), 'utf8'))
    return normalizeState(parsed)
  } catch {
    return { ...DEFAULT_STATE }
  }
}

export function saveState(next: PluginState): void {
  const file = stateFilePath()
  const text = JSON.stringify(next, null, 2)
  mkdirSync(path.dirname(file), { recursive: true })
  const temporary = `${file}.${process.pid}.tmp`
  writeFileSync(temporary, text, 'utf8')
  renameSync(temporary, file)
}

export function publicState(state: PluginState): PublicState {
  const cookie = state.cookie
  return {
    configured: cookie !== '',
    host: state.host,
    intervalMs: state.intervalMs,
    hasCookie: cookie !== '',
    cookieLength: cookie.length,
    cookieHint: cookie === '' ? '' : `已保存（${cookie.length} 字符）`,
    csrfSet: state.csrf !== '',
    hasSnapshot: state.snapshot !== null,
    snapshotAt: state.snapshot?.fetchedAt ?? '',
  }
}

function unwrap(payload: unknown): Readonly<Record<string, unknown>> {
  let body: unknown = payload
  if (isRecord(body)) {
    for (const key of ['data', 'result', 'body', 'wallet', 'account']) {
      const inner = body[key]
      if (isRecord(inner)) {
        body = inner
        break
      }
    }
  }
  return isRecord(body) ? body : {}
}

export function normalizeBalance(payload: unknown): BalanceFields {
  const source = unwrap(payload)
  const pickNumber = (keys: readonly string[]): number | null => {
    for (const key of keys) {
      const value = source[key]
      if (value === undefined || value === null || value === '') continue
      const numeric = Number(value)
      if (Number.isFinite(numeric)) return numeric
    }
    return null
  }
  return {
    available: pickNumber(['availableBalance', 'available', 'balance', 'amount', 'remainBalance', 'totalBalance']),
    debt: pickNumber(['debt', 'arrears', 'owed', 'unpaid', 'negative']),
    cash: pickNumber(['cashBalance', 'cash', 'principalBalance', 'rechargeBalance']),
    gift: pickNumber(['giftBalance', 'gift', 'rebateBalance', 'bonus']),
    pending: pickNumber(['pendingSettlement', 'pending', 'frozen', 'freezeBalance', 'settling']),
    arrears: source['arrears'] === true,
    currency: typeof source['currency'] === 'string' && source['currency'] !== '' ? source['currency'] : 'CNY',
    fields: Object.keys(source).slice(0, 40),
  }
}

function isUnauthorized(status: number): boolean {
  return status === 401 || status === 403 || status === 419
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export async function fetchBalance(state: PluginState): Promise<BalanceResult> {
  if (state.cookie === '') {
    return { ok: false, code: 'not-configured', message: '尚未配置会话凭据，请在「设置」里粘贴 Cookie，或用书签同步。' }
  }
  const url = `${state.host}${BALANCE_PATH}`
  const headers: Record<string, string> = {
    accept: 'application/json, text/plain, */*',
    'accept-language': 'zh-CN,zh;q=0.9,en;q=0.8',
    'user-agent': USER_AGENT,
    referer: `${state.host}/developer/wallet`,
    origin: state.host,
    cookie: state.cookie,
  }
  if (state.csrf !== '') headers['x-csrf-token'] = state.csrf

  let response: Response
  try {
    response = await fetch(url, {
      method: 'GET',
      headers,
      redirect: 'manual',
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    })
  } catch (error) {
    return { ok: false, code: 'network', message: `无法连接 ${url}：${errorMessage(error)}` }
  }

  const status = response.status
  const text = await response.text().catch(() => '')

  if (status >= 300 && status < 400) {
    return { ok: false, code: 'unauthorized', status, message: `上游要求跳转登录（HTTP ${status}），会话 Cookie 多半已过期。` }
  }
  if (isUnauthorized(status)) {
    return { ok: false, code: 'unauthorized', status, message: `上游拒绝（HTTP ${status}）：会话 Cookie 无效或已过期，请重新复制。` }
  }
  if (status < 200 || status >= 300) {
    const snippet = text.slice(0, 200).replace(/\s+/g, ' ').trim()
    return { ok: false, code: 'upstream', status, message: `上游返回 HTTP ${status}${snippet === '' ? '' : `：${snippet}`}` }
  }

  let payload: unknown
  try {
    payload = JSON.parse(text)
  } catch {
    return { ok: false, code: 'bad-json', status, message: '上游返回的不是 JSON，可能被风控页或代理拦截。', sample: text.slice(0, 200) }
  }

  const normalized = normalizeBalance(payload)
  return {
    ok: true,
    status,
    available: normalized.available,
    debt: normalized.debt,
    cash: normalized.cash,
    gift: normalized.gift,
    pending: normalized.pending,
    arrears: normalized.arrears,
    currency: normalized.currency,
    fields: normalized.fields,
    fetchedAt: new Date(systemClock.now()).toISOString(),
  }
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': String(Buffer.byteLength(body)),
  })
  res.end(body)
}

type BodyRead = { readonly ok: true; readonly value: Readonly<Record<string, unknown>> } | { readonly ok: false; readonly message: string }

function readJsonBody(req: IncomingMessage): Promise<BodyRead> {
  return new Promise((resolve) => {
    let size = 0
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        req.destroy()
        resolve({ ok: false, message: '请求体过大' })
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8').trim()
      if (text === '') {
        resolve({ ok: true, value: {} })
        return
      }
      try {
        const parsed: unknown = JSON.parse(text)
        resolve(isRecord(parsed) ? { ok: true, value: parsed } : { ok: false, message: '请求体必须是 JSON 对象' })
      } catch {
        resolve({ ok: false, message: '请求体不是合法 JSON' })
      }
    })
    req.on('error', () => {
      resolve({ ok: false, message: '读取请求体失败' })
    })
  })
}

function ingestPage(title: string, text: string, ok: boolean): string {
  const accent = ok ? '#10b981' : '#ef4444'
  const closeDelay = ok ? 1600 : 3200
  return `<!doctype html><meta charset="utf-8"><title>${title}</title><style>body{font:14px/1.6 system-ui,"Microsoft YaHei",sans-serif;margin:0;display:grid;place-items:center;height:100vh;background:#0f1115;color:#e6e6e6}.box{text-align:center;padding:24px 28px;border-radius:12px;border:1px solid rgba(127,127,127,.25);background:rgba(127,127,127,.08)}.b{font-size:22px;font-weight:700;margin-bottom:6px;color:${accent}}</style><div class="box"><div class="b">${title}</div><div>${text}</div></div><script>setTimeout(function(){window.close()},${closeDelay})</script>`
}

function sendHtml(res: ServerResponse, status: number, body: string): void {
  res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' })
  res.end(body)
}

function handleIngest(res: ServerResponse, encoded: string): void {
  if (encoded === '') {
    sendHtml(res, 400, ingestPage('缺少数据', '这次请求没有带余额内容。', false))
    return
  }
  let payload: unknown
  try {
    payload = JSON.parse(Buffer.from(encoded, 'base64').toString('utf8'))
  } catch {
    sendHtml(res, 400, ingestPage('解析失败', '内容不是合法 JSON，请重新点一次书签。', false))
    return
  }
  const normalized = normalizeBalance(payload)
  if (normalized.available === null) {
    sendHtml(res, 200, ingestPage('没有余额字段', '页面返回里找不到可用余额，可能还没开通服务。', false))
    return
  }
  const state = loadState()
  const next = normalizeState({
    ...state,
    snapshot: {
      available: normalized.available,
      cash: normalized.cash,
      gift: normalized.gift,
      pending: normalized.pending,
      debt: normalized.debt,
      arrears: normalized.arrears,
      currency: normalized.currency,
      fetchedAt: new Date(systemClock.now()).toISOString(),
    },
  })
  try {
    saveState(next)
  } catch (error) {
    sendHtml(res, 500, ingestPage('保存失败', errorMessage(error), false))
    return
  }
  sendHtml(res, 200, ingestPage('已同步', `可用余额 ¥${normalized.available.toFixed(2)}`, true))
}

async function handleConfig(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const body = await readJsonBody(req)
  if (!body.ok) {
    sendJson(res, 400, { ok: false, code: 'bad-request', message: body.message })
    return
  }
  const patch = body.value
  const current = loadState()
  const next = normalizeState({
    cookie: typeof patch['cookie'] === 'string' ? patch['cookie'] : current.cookie,
    host: typeof patch['host'] === 'string' ? patch['host'] : current.host,
    intervalMs: patch['intervalMs'] === undefined ? current.intervalMs : patch['intervalMs'],
    snapshot: current.snapshot,
    csrf: current.csrf,
  })
  try {
    saveState(next)
  } catch (error) {
    sendJson(res, 500, { ok: false, code: 'save-failed', message: `写入状态文件失败：${errorMessage(error)}` })
    return
  }
  sendJson(res, 200, { ok: true, state: publicState(next) })
}

async function handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const method = (req.method ?? 'GET').toUpperCase()
  const url = new URL(req.url ?? '/', 'http://localhost')
  const rest = url.pathname.slice(ROUTE_PREFIX.length).replace(/\/+$/, '') || '/'

  if (method === 'OPTIONS') {
    res.writeHead(204, { 'cache-control': 'no-store' })
    res.end()
    return
  }
  if (method === 'HEAD') {
    res.writeHead(200, { 'cache-control': 'no-store', 'content-type': 'application/json; charset=utf-8' })
    res.end()
    return
  }
  if (method === 'GET' && rest === '/api/state') {
    sendJson(res, 200, { ok: true, state: publicState(loadState()), stateFilePath: stateFilePath() })
    return
  }
  if (method === 'GET' && rest === '/api/balance') {
    const state = loadState()
    if (state.cookie === '' && state.snapshot !== null) {
      sendJson(res, 200, { ok: true, source: 'snapshot', ...state.snapshot })
      return
    }
    sendJson(res, 200, await fetchBalance(state))
    return
  }
  if (method === 'GET' && rest === '/api/ingest') {
    handleIngest(res, url.searchParams.get('d') ?? '')
    return
  }
  if (method === 'POST' && rest === '/api/config') {
    await handleConfig(req, res)
    return
  }
  sendJson(res, 404, {
    ok: false,
    code: 'not-found',
    message: `未找到 ${method} ${rest}`,
    routes: ['GET /api/state', 'GET /api/balance', 'GET /api/ingest', 'POST /api/config'],
  })
}

interface WebServerRoute {
  readonly kind: 'exact' | 'prefix'
  readonly path: string
  readonly handler: (req: IncomingMessage, res: ServerResponse) => void
  readonly auth?: 'anonymous' | 'required' | 'deny'
}

interface WebServerApi {
  readonly register: (route: WebServerRoute) => () => void
}

interface WebContext {
  readonly webServer: WebServerApi
  readonly effect: (run: () => () => void, label: string) => void
}

export interface HostContext {
  readonly inject: (services: readonly string[], callback: (webCtx: WebContext) => void) => void
}

export const name = NS

export function apply(ctx: HostContext): void {
  ctx.inject(['webServer'], (webCtx) => {
    webCtx.effect(
      () => webCtx.webServer.register({
        kind: 'prefix',
        path: ROUTE_PREFIX,
        handler: (req, res): void => { void handleRequest(req, res) },
        auth: 'anonymous',
      }),
      `${NS}: balance proxy routes`,
    )
    webCtx.effect(
      () => webCtx.webServer.register({
        kind: 'exact',
        path: LEGACY_INGEST_PATH,
        handler: (req, res): void => {
          if ((req.method ?? 'GET').toUpperCase() !== 'GET') {
            sendJson(res, 404, { ok: false, code: 'not-found', message: '书签同步只接受 GET' })
            return
          }
          handleIngest(res, new URL(req.url ?? '/', 'http://localhost').searchParams.get('d') ?? '')
        },
        auth: 'anonymous',
      }),
      `${NS}: legacy bookmark ingest route`,
    )
  })
}
