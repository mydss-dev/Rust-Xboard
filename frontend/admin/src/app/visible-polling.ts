// Sequential reads for live views that must update independently of form drafts.
export function startVisiblePolling({
  read,
  visible,
  subscribe,
  onError,
  interval = 5_000,
}: {
  read: (signal: AbortSignal) => Promise<void>
  visible: () => boolean
  subscribe: (wake: () => void) => () => void
  onError: (error: unknown) => void
  interval?: number
}) {
  let stopped = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let request: AbortController | undefined
  function schedule() {
    clearTimeout(timer)
    if (!stopped && visible()) timer = setTimeout(() => void update(), interval)
  }
  async function update() {
    if (stopped || request || !visible()) return
    const current = new AbortController()
    request = current
    try {
      await read(current.signal)
    } catch (error) {
      if (!stopped && !current.signal.aborted) onError(error)
    } finally {
      request = undefined
      schedule()
    }
  }
  const unsubscribe = subscribe(() => {
    clearTimeout(timer)
    if (!visible()) request?.abort()
    else void update()
  })
  schedule()
  return () => {
    stopped = true
    clearTimeout(timer)
    request?.abort()
    unsubscribe()
  }
}
