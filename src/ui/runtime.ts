import type { ReactApi } from '../react.ts'

let bound: ReactApi | null = null

export function bindReactApi(next: ReactApi): void {
  bound = next
}

export function useReact(): ReactApi {
  if (bound === null) throw new Error('react runtime is not bound')
  return bound
}