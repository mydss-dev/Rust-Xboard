import { useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { useAuth } from '@/features/auth/auth-context'
import { getPopupNotice } from '@/lib/api/services/knowledge'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { RichText } from '@/components/rich-text'

export function LoginNotice() {
  const { loginNoticePending, dismissLoginNotice, user } = useAuth()
  const query = useQuery({queryKey: ['login-popup-notice'], queryFn: getPopupNotice, enabled: loginNoticePending && !!user, staleTime: Infinity, refetchOnWindowFocus: false})
  useEffect(() => {
    if (!loginNoticePending || !user) return
    if (query.isError) {
      toast.error('登录公告加载失败')
      dismissLoginNotice()
    } else if (query.isSuccess && query.data === null) dismissLoginNotice()
  }, [loginNoticePending, user, query.isError, query.isSuccess, query.data, dismissLoginNotice])
  if (!loginNoticePending || !user || !query.data) return null
  return <Dialog open onOpenChange={open => {if (!open) dismissLoginNotice()}}>
    <DialogContent aria-describedby={undefined}>
      <DialogTitle className='pr-10 break-words'>{query.data.title}</DialogTitle>
      <div className='my-4 max-h-[50dvh] overflow-auto'><RichText content={query.data.content}/></div>
      <Button className='w-full' onClick={dismissLoginNotice}>我知道了</Button>
    </DialogContent>
  </Dialog>
}
