export interface FakeElement {
  readonly type: unknown
  readonly props: Record<string, unknown>
}

interface HookRuntime {
  states: unknown[]
  refs: Array<{ current: unknown }>
  effects: Array<{ index: number; run: () => void | (() => void) }>
  index: number
}

export interface FakeReact {
  readonly api: Record<string, (...args: never[]) => unknown>
  readonly runtime: HookRuntime
  resetIndex: () => void
  runEffects: () => void
}

export function createFakeReact(): FakeReact {
  const runtime: HookRuntime = { states: [], refs: [], effects: [], index: 0 }

  const createElement = (type: unknown, props: Record<string, unknown> | null, ...children: unknown[]): FakeElement => {
    const flat = children.length <= 1 ? children[0] : children
    const merged: Record<string, unknown> = { ...(props ?? {}) }
    if (flat !== undefined) merged['children'] = flat
    return { type, props: merged }
  }

  const useState = (initial: unknown): unknown => {
    const index = runtime.index
    runtime.index += 1
    if ((index in runtime.states) === false) {
      runtime.states[index] = typeof initial === 'function' ? (initial as () => unknown)() : initial
    }
    const set = (next: unknown): void => {
      const previous = runtime.states[index]
      runtime.states[index] = typeof next === 'function' ? (next as (value: unknown) => unknown)(previous) : next
    }
    return [runtime.states[index], set]
  }

  const useRef = (initial: unknown): { current: unknown } => {
    const index = runtime.index
    runtime.index += 1
    if ((index in runtime.refs) === false) runtime.refs[index] = { current: initial }
    return runtime.refs[index]
  }

  const useEffect = (run: () => void | (() => void)): void => {
    const index = runtime.index
    runtime.index += 1
    if (runtime.effects.some((effect) => effect.index === index) === false) {
      runtime.effects.push({ index, run })
    }
  }

  const useMemo = (factory: () => unknown): unknown => factory()

  const useCallback = (callback: unknown): unknown => callback

  return {
    api: {
      createElement,
      useState,
      useRef,
      useEffect,
      useMemo,
      useCallback,
    } as unknown as Record<string, (...args: never[]) => unknown>,
    runtime,
    resetIndex: () => {
      runtime.index = 0
    },
    runEffects: () => {
      for (const effect of runtime.effects) effect.run()
    },
  }
}

export function collectText(node: unknown, out: string[] = []): string[] {
  if (node === null || node === undefined || node === false) return out
  if (typeof node === 'string' || typeof node === 'number') {
    out.push(String(node))
    return out
  }
  if (Array.isArray(node)) {
    for (const child of node) collectText(child, out)
    return out
  }
  if (typeof node === 'object' && node !== null && 'props' in node) {
    const element = node as FakeElement
    if (typeof element.type === 'function') {
      const rendered = (element.type as (props: Record<string, unknown>) => unknown)(element.props)
      collectText(rendered, out)
      return out
    }
    collectText(element.props['children'], out)
  }
  return out
}

export function findByAttr(node: unknown, attribute: string): FakeElement | null {
  if (typeof node !== 'object' || node === null) return null
  if (Array.isArray(node)) {
    for (const child of node) {
      const hit = findByAttr(child, attribute)
      if (hit !== null) return hit
    }
    return null
  }
  const element = node as FakeElement
  if (typeof element.type === 'function') {
    const rendered = (element.type as (props: Record<string, unknown>) => unknown)(element.props)
    return findByAttr(rendered, attribute)
  }
  if (element.props[attribute] !== undefined) return element
  return findByAttr(element.props['children'], attribute)
}