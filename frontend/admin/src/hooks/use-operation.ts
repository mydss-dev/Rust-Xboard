import { useRef, useState } from 'react'
import { requiresReview } from '@/domain/mutation'
import { useRefreshHold } from '@/hooks/use-refresh-hold'
export function useOperation(prepare?: () => Promise<unknown>) {
  const running = useRef(false),
    blocked = useRef(false)
  const [busy, setBusy] = useState(false),
    [error, setError] = useState<unknown>(null),
    [reviewRequired, setReview] = useState(false),
    [verified, setVerified] = useState(false)
  useRefreshHold(busy || reviewRequired, reviewRequired)
  async function run<T>(
    action: () => Promise<T>,
    onSuccess?: (value: T) => void | Promise<void>,
  ): Promise<T | undefined> {
    if (running.current || blocked.current) return
    running.current = true
    setBusy(true)
    setError(null)
    setVerified(false)
    try {
      // Lists can cancel a stale background read before the action checks fresh server state.
      if (prepare) await prepare()
      const value = await action()
      await onSuccess?.(value)
      setVerified(true)
      return value
    } catch (error) {
      blocked.current = requiresReview(error)
      setReview(blocked.current)
      setError(error)
    } finally {
      running.current = false
      setBusy(false)
    }
  }
  function reset() {
    if (running.current) return
    blocked.current = false
    setReview(false)
    setError(null)
    setVerified(false)
  }
  return {
    busy,
    error,
    reviewRequired,
    verified,
    run,
    reset,
    clearVerified: () => setVerified(false),
  }
}
