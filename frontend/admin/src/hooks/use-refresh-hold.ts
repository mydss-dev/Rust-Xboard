import { useEffect } from 'react'
import { holdRefresh } from '@/app/auto-refresh'

export function useRefreshHold(paused: boolean, recovery = false) {
  useEffect(() => holdRefresh(paused, recovery), [paused, recovery])
}
