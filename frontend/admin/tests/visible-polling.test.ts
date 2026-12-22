import { afterEach, expect, it, vi } from 'vitest'
import { startVisiblePolling } from '../src/app/visible-polling'

const stops: (() => void)[] = []
afterEach(() => {
  stops.splice(0).forEach((stop) => stop())
  vi.useRealTimers()
})
function setup(read: (signal: AbortSignal) => Promise<void>, initiallyVisible = true) {
  vi.useFakeTimers()
  let shown = initiallyVisible
  let wake = () => {}
  const unsubscribe = vi.fn()
  const onError = vi.fn()
  const stop = startVisiblePolling({
    read,
    visible: () => shown,
    subscribe: (callback) => {
      wake = callback
      return unsubscribe
    },
    onError,
  })
  stops.push(stop)
  return {
    stop,
    onError,
    unsubscribe,
    wake: () => wake(),
    show: (value: boolean) => (shown = value),
  }
}

it('waits five seconds, never overlaps a slow read, and schedules after completion', async () => {
  let complete = () => {}
  const read = vi.fn(() => new Promise<void>((resolve) => (complete = resolve)))
  const state = setup(read)
  await vi.advanceTimersByTimeAsync(4_999)
  expect(read).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1)
  expect(read).toHaveBeenCalledTimes(1)
  await vi.advanceTimersByTimeAsync(20_000)
  state.wake()
  expect(read).toHaveBeenCalledTimes(1)
  complete()
  await vi.advanceTimersByTimeAsync(4_999)
  expect(read).toHaveBeenCalledTimes(1)
  await vi.advanceTimersByTimeAsync(1)
  expect(read).toHaveBeenCalledTimes(2)
})

it('does not read a hidden/offline view and checks immediately on return', async () => {
  const read = vi.fn(async () => {})
  const state = setup(read, false)
  await vi.advanceTimersByTimeAsync(60_000)
  expect(read).not.toHaveBeenCalled()
  state.show(true)
  state.wake()
  state.wake()
  expect(read).toHaveBeenCalledTimes(1)
})

it('aborts in-flight work on hide and unmount without reporting cancellation as failure', async () => {
  const signals: AbortSignal[] = []
  const read = vi.fn(
    (signal: AbortSignal) =>
      new Promise<void>((_resolve, reject) => {
        signals.push(signal)
        signal.addEventListener('abort', () => reject(Error('aborted')))
      }),
  )
  const state = setup(read)
  await vi.advanceTimersByTimeAsync(5_000)
  state.show(false)
  state.wake()
  expect(signals[0].aborted).toBe(true)
  await vi.advanceTimersByTimeAsync(30_000)
  expect(read).toHaveBeenCalledTimes(1)
  state.show(true)
  state.wake()
  state.stop()
  expect(signals[1].aborted).toBe(true)
  await vi.advanceTimersByTimeAsync(30_000)
  expect(state.onError).not.toHaveBeenCalled()
  expect(state.unsubscribe).toHaveBeenCalledTimes(1)
})

it('reports a failed read and continues polling without a busy loop', async () => {
  const read = vi.fn().mockRejectedValueOnce(Error('offline')).mockResolvedValue(undefined)
  const state = setup(read)
  await vi.advanceTimersByTimeAsync(5_000)
  expect(state.onError).toHaveBeenCalledTimes(1)
  await vi.advanceTimersByTimeAsync(4_999)
  expect(read).toHaveBeenCalledTimes(1)
  await vi.advanceTimersByTimeAsync(1)
  expect(read).toHaveBeenCalledTimes(2)
})

it('ignores a late rejection and does not restart after the view is disposed', async () => {
  let rejectRead = (_error: unknown) => {}
  const state = setup(() => new Promise<void>((_resolve, reject) => (rejectRead = reject)))
  await vi.advanceTimersByTimeAsync(5_000)
  state.stop()
  rejectRead(Error('late failure'))
  await vi.advanceTimersByTimeAsync(60_000)
  expect(state.onError).not.toHaveBeenCalled()
  expect(vi.getTimerCount()).toBe(0)
})
