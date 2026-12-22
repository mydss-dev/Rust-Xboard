import { useBlocker } from '@tanstack/react-router'
import { toast } from 'sonner'
import { confirmAction } from '@/components/confirm-action'
import { useRefreshHold } from '@/hooks/use-refresh-hold'
export function useUnsaved(dirty: boolean, busy = false) {
  useRefreshHold(dirty || busy)
  useBlocker({
    shouldBlockFn: async () => {
      if (busy) {
        toast.info('正在处理中，请稍候再离开')
        return true
      }
      return (
        dirty &&
        !(await confirmAction({
          title: '离开页面？',
          description: '未保存的更改将丢失。',
          confirmLabel: '放弃更改并离开',
          destructive: true,
        }))
      )
    },
    enableBeforeUnload: dirty || busy,
    disabled: !dirty && !busy,
  })
}
