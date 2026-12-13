import type { QuotaSnapshot } from '../data/quota-store.ts'
import { quotaStore } from '../data/quota-store.ts'
import { useReact } from './runtime.ts'

export function useQuota(): QuotaSnapshot {
  const react = useReact()
  const initial = react.useState<QuotaSnapshot>(() => quotaStore.getSnapshot())
  const snapshot = initial[0]
  const setSnapshot = initial[1]
  react.useEffect(() => {
    return quotaStore.subscribe(() => {
      setSnapshot(quotaStore.getSnapshot())
    })
  }, [])
  return snapshot
}