import type { JsonResponse } from './http.ts'
import { getJson, isRecord, postJson, readBoolean, readIsoMs, readNumber, readString } from './http.ts'
import type { StopTicker } from './clock.ts'
import { startTicker } from './clock.ts'

export type Phase = 'boot' | 'loading' | 'ready' | 'unconfigured' | 'error'

export type Source = 'live' | 'snapshot' | null

export const MIN_INTERVAL_MS = 15_000

export const MAX_INTERVAL_MS = 1_800_000

export const DEFAULT_INTERVAL_MS = 60_000

export interface QuotaSnapshot {
  readonly phase: Phase
  readonly available: number | null
  readonly cash: number | null
  readonly gift: number | null
  readonly pending: number | null
  readonly debt: number | null
  readonly arrears: boolean
  readonly currency: string
  readonly fetchedAtMs: number | null
  readonly source: Source
  readonly message: string | null
  readonly intervalMs: number
  readonly configured: boolean
  readonly hasSnapshot: boolean
  readonly cookieHint: string
  readonly host: string
}

export interface VisibilityPort {
  readonly isVisible: () => boolean
  readonly onChange: (listener: () => void) => () => void
}

export interface SaveConfigInput {
  readonly cookie: string
  readonly host: string
  readonly intervalMs: number
}

export interface QuotaStore {
  readonly getSnapshot: () => QuotaSnapshot
  readonly subscribe: (listener: () => void) => () => void
  readonly refresh: (force: boolean) => void
  readonly saveConfig: (input: SaveConfigInput) => Promise<JsonResponse>
  readonly dispose: () => void
}

export const EMPTY_SNAPSHOT: QuotaSnapshot = {
  phase: 'boot',
  available: null,
  cash: null,
  gift: null,
  pending: null,
  debt: null,
  arrears: false,
  currency: 'CNY',
  fetchedAtMs: null,
  source: null,
  message: null,
  intervalMs: DEFAULT_INTERVAL_MS,
  configured: false,
  hasSnapshot: false,
  cookieHint: '',
  host: '',
}

export function clampInterval(value: number, fallback: number = DEFAULT_INTERVAL_MS): number {
  if (!Number.isFinite(value)) return fallback
  return Math.min(MAX_INTERVAL_MS, Math.max(MIN_INTERVAL_MS, Math.round(value)))
}

interface MetaFields {
  readonly intervalMs: number
  readonly configured: boolean
  readonly hasSnapshot: boolean
  readonly cookieHint: string
  readonly host: string
}

function parseMeta(json: unknown): MetaFields | null {
  if (!isRecord(json)) return null
  if (!readBoolean(json, 'ok')) return null
  const state = json['state']
  if (!isRecord(state)) return null
  return {
    intervalMs: clampInterval(readNumber(state, 'intervalMs') ?? DEFAULT_INTERVAL_MS),
    configured: readBoolean(state, 'configured'),
    hasSnapshot: readBoolean(state, 'hasSnapshot'),
    cookieHint: readString(state, 'cookieHint'),
    host: readString(state, 'host'),
  }
}

interface BalanceFields {
  readonly available: number | null
  readonly cash: number | null
  readonly gift: number | null
  readonly pending: number | null
  readonly debt: number | null
  readonly arrears: boolean
  readonly currency: string
  readonly fetchedAtMs: number | null
  readonly source: Source
}

function parseBalance(json: Readonly<Record<string, unknown>>): BalanceFields {
  return {
    available: readNumber(json, 'available'),
    cash: readNumber(json, 'cash'),
    gift: readNumber(json, 'gift'),
    pending: readNumber(json, 'pending'),
    debt: readNumber(json, 'debt'),
    arrears: readBoolean(json, 'arrears'),
    currency: readString(json, 'currency') || 'CNY',
    fetchedAtMs: readIsoMs(json, 'fetchedAt'),
    source: readString(json, 'source') === 'snapshot' ? 'snapshot' : 'live',
  }
}

export function browserVisibility(): VisibilityPort {
  return {
    isVisible: () => document.visibilityState === 'visible',
    onChange: (listener) => {
      const handler = (): void => {
        listener()
      }
      document.addEventListener('visibilitychange', handler)
      return () => {
        document.removeEventListener('visibilitychange', handler)
      }
    },
  }
}

export function createQuotaStore(visibility: VisibilityPort): QuotaStore {
  let snapshot: QuotaSnapshot = EMPTY_SNAPSHOT
  const listeners = new Set<() => void>()
  let ticker: StopTicker | null = null
  let inFlight = false
  let booted = false
  let refCount = 0
  let stopVisibility: (() => void) | null = null

  const notify = (): void => {
    for (const listener of listeners) listener()
  }

  const patch = (next: Partial<QuotaSnapshot>): void => {
    snapshot = { ...snapshot, ...next }
    notify()
  }

  const stopTimer = (): void => {
    if (ticker !== null) {
      ticker()
      ticker = null
    }
  }

  const refresh = (force: boolean): void => {
    if (inFlight) return
    inFlight = true
    if (!force && snapshot.phase !== 'ready') patch({ phase: 'loading', message: null })
    getJson('/balance')
      .then((response) => {
        const json = response.json
        if (!isRecord(json)) {
          patch({ phase: 'error', message: `宿主代理没有返回 JSON（${response.status}）。插件宿主半可能未加载，重启 DSH 后重试。` })
          return
        }
        if (!readBoolean(json, 'ok')) {
          const code = readString(json, 'code')
          patch({
            phase: code === 'not-configured' ? 'unconfigured' : 'error',
            message: readString(json, 'message') || '取数失败',
          })
          return
        }
        const fields = parseBalance(json)
        if (fields.available === null) {
          patch({
            phase: 'error',
            ...fields,
            message: '上游返回里没有可用余额字段，可能是账号未开通服务。',
          })
          return
        }
        patch({ phase: 'ready', ...fields, message: null })
      })
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : String(error)
        patch({ phase: 'error', message: `请求宿主代理失败：${message}` })
      })
      .finally(() => {
        inFlight = false
      })
  }

  const boot = (): void => {
    if (booted) return
    booted = true
    patch({ phase: 'loading', message: null })
    getJson('/state')
      .then((response) => {
        const meta = parseMeta(response.json)
        if (meta === null) {
          patch({ phase: 'error', message: `读不到插件状态（HTTP ${response.status}）。宿主半可能未加载，重启 DSH 后重试。` })
          return
        }
        const usable = meta.configured || meta.hasSnapshot
        patch({ ...meta, phase: usable ? 'loading' : 'unconfigured', message: null })
        if (usable) refresh(true)
        armTimer()
      })
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : String(error)
        patch({ phase: 'error', message: `连不上宿主代理：${message}` })
      })
  }

  const armTimer = (): void => {
    stopTimer()
    if (refCount === 0) return
    ticker = startTicker(snapshot.intervalMs, () => {
      if (visibility.isVisible()) refresh(true)
    })
  }

  const start = (): void => {
    refCount += 1
    if (refCount === 1) {
      stopVisibility = visibility.onChange(() => {
        if (visibility.isVisible()) refresh(true)
      })
    }
    boot()
    armTimer()
  }

  const stop = (): void => {
    refCount = Math.max(0, refCount - 1)
    if (refCount > 0) return
    stopTimer()
    if (stopVisibility !== null) {
      stopVisibility()
      stopVisibility = null
    }
  }

  return {
    getSnapshot: (): QuotaSnapshot => snapshot,
    subscribe: (listener) => {
      listeners.add(listener)
      start()
      return () => {
        listeners.delete(listener)
        stop()
      }
    },
    refresh,
    saveConfig: async (input): Promise<JsonResponse> => {
      const response = await postJson('/config', {
        cookie: input.cookie,
        host: input.host,
        intervalMs: clampInterval(input.intervalMs),
      })
      const meta = parseMeta(response.json)
      if (meta !== null) {
        patch(meta)
        armTimer()
        refresh(true)
      }
      return response
    },
    dispose: (): void => {
      listeners.clear()
      refCount = 0
      stopTimer()
      if (stopVisibility !== null) {
        stopVisibility()
        stopVisibility = null
      }
    },
  }
}

declare global {
  var __cysuoQuotaStore__: QuotaStore | undefined
}

export function sharedStore(visibility: VisibilityPort): QuotaStore {
  const existing = globalThis.__cysuoQuotaStore__
  if (existing !== undefined) return existing
  const created = createQuotaStore(visibility)
  globalThis.__cysuoQuotaStore__ = created
  return created
}

export const quotaStore: QuotaStore = sharedStore(browserVisibility())