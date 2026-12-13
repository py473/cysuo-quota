export interface SlotOwnerProps {
  readonly wide?: boolean
  readonly size?: number
  readonly active?: boolean
}

export interface SlotsApi {
  readonly inject: (name: string, callback: () => undefined | (() => void)) => () => void
  readonly register: (options: Record<string, unknown>, component?: unknown) => () => void
}

export interface LayoutApi {
  readonly selectPanel: (panelId: string) => void
}

export interface ClientContext {
  readonly slots: SlotsApi
  readonly layout: LayoutApi
}

export interface ModuleSpec {
  readonly id: string
  readonly factory: (hostRequire: (id: string) => unknown) => unknown
}

export interface ModuleLoaderApi {
  readonly load: (spec: ModuleSpec) => void
}

declare global {
  interface Window {
    __ModuleLoader__?: ModuleLoaderApi
  }
}

export function loaderOf(target: Window): ModuleLoaderApi {
  const loader = target.__ModuleLoader__
  if (loader === undefined) throw new Error('ModuleLoader is not available')
  return loader
}