export const API_BASE = '/plugins/cysuo-quota/api'

export interface JsonResponse {
  readonly status: number
  readonly json: unknown
}

export function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function readNumber(source: Readonly<Record<string, unknown>>, key: string): number | null {
  const raw = source[key]
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw
  if (typeof raw === 'string' && raw.trim() !== '') {
    const parsed = Number(raw)
    if (Number.isFinite(parsed)) return parsed
  }
  return null
}

export function readString(source: Readonly<Record<string, unknown>>, key: string): string {
  const raw = source[key]
  return typeof raw === 'string' ? raw : ''
}

export function readBoolean(source: Readonly<Record<string, unknown>>, key: string): boolean {
  return source[key] === true
}

export function readIsoMs(source: Readonly<Record<string, unknown>>, key: string): number | null {
  const raw = source[key]
  if (typeof raw !== 'string' || raw === '') return null
  const parsed = Date.parse(raw)
  return Number.isFinite(parsed) ? parsed : null
}

export async function getJson(path: string, init?: RequestInit): Promise<JsonResponse> {
  const response = await fetch(`${API_BASE}${path}`, {
    cache: 'no-store',
    headers: { accept: 'application/json' },
    ...init,
  })
  const json: unknown = await response.json().catch(() => null)
  return { status: response.status, json }
}

export async function postJson(path: string, body: unknown): Promise<JsonResponse> {
  return await getJson(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}