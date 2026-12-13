export type Style = Record<string, string | number>

export type Props = {
  readonly [key: string]: unknown
}

export type ElementNode = {
  readonly type: unknown
  readonly props: Props
}

export type Child = ElementNode | string | number | boolean | null | undefined | readonly Child[]

export type Component<P extends Props = Props> = (props: P) => Child

export type SetState<T> = (next: T | ((previous: T) => T)) => void

export type Ref<T> = { current: T }

export type EffectCleanup = () => void

export type EffectCallback = () => EffectCleanup | undefined

export interface ReactApi {
  readonly createElement: (type: unknown, props: Props | null, ...children: readonly Child[]) => ElementNode
  readonly useState: <T>(initial: T | (() => T)) => [T, SetState<T>]
  readonly useRef: <T>(initial: T) => Ref<T>
  readonly useEffect: (effect: EffectCallback, deps?: readonly unknown[]) => void
  readonly useMemo: <T>(factory: () => T, deps: readonly unknown[]) => T
  readonly useCallback: <T>(callback: T, deps: readonly unknown[]) => T
}

export type HostRequire = (id: string) => unknown

function isReactApiShape(value: unknown): value is ReactApi {
  if (typeof value !== 'object' || value === null) return false
  return 'createElement' in value && 'useState' in value && 'useEffect' in value && 'useRef' in value
}

export function requireReact(hostRequire: HostRequire): ReactApi {
  const loaded = hostRequire('react')
  if (!isReactApiShape(loaded)) throw new TypeError('react module is not available')
  return loaded
}

export function isElement(value: Child): value is ElementNode {
  return typeof value === 'object' && value !== null && 'type' in value && 'props' in value
}