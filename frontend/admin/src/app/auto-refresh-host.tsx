import { useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { onlineManager } from '@tanstack/react-query'
import { refreshVisibleQueries } from './auto-refresh'

export function AutoRefreshHost() {
  const client = useQueryClient()
  useEffect(() => {
    let timer: number | undefined
    let lastInputAt = -Infinity
    let composing = false
    const update = (trigger: 'interval' | 'return') => {
      const typing =
        composing ||
        (Date.now() - lastInputAt < 1_500 &&
          document.activeElement?.matches(
            'input, textarea, select, [contenteditable="true"], [role="combobox"]',
          ))
      const interacting = document.querySelector(
        '[role="dialog"], [role="menu"], [data-refresh-paused="true"]',
      )
      const paused =
        document.visibilityState !== 'visible' ||
        !onlineManager.isOnline() ||
        !!typing ||
        !!interacting
      void refreshVisibleQueries(client, paused, trigger)
    }
    const resume = () => {
      if (document.visibilityState !== 'visible' || !onlineManager.isOnline()) {
        clearInterval(timer)
        timer = undefined
        return
      }
      update('return')
      timer ??= window.setInterval(() => update('interval'), 5_000)
    }
    const input = () => {
      lastInputAt = Date.now()
    }
    const compositionStart = () => {
      composing = true
    }
    const compositionEnd = () => {
      composing = false
      input()
    }
    resume()
    window.addEventListener('focus', resume)
    document.addEventListener('visibilitychange', resume)
    document.addEventListener('input', input, true)
    document.addEventListener('compositionstart', compositionStart)
    document.addEventListener('compositionend', compositionEnd)
    const unsubscribe = onlineManager.subscribe(resume)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', resume)
      document.removeEventListener('visibilitychange', resume)
      document.removeEventListener('input', input, true)
      document.removeEventListener('compositionstart', compositionStart)
      document.removeEventListener('compositionend', compositionEnd)
      unsubscribe()
    }
  }, [client])
  return null
}
