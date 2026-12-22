import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Monitor, RefreshCw, ChevronDown } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { getAccountSessions, removeAccountSession } from '@/lib/api/services/sessions'
import type { AccountSession } from '@/lib/api/normalizers/sessions'
import { formatDateTime } from '@/lib/format'
export function AccountSessions({grouped=false}:{grouped?:boolean}) {
  const [open, setOpen] = useState(false)
  const [selected, setSelected] = useState<AccountSession | null>(null)
  const client = useQueryClient()
  const query = useQuery({ queryKey: ['account-sessions'], queryFn: getAccountSessions, enabled: open, retry: false })
  const remove = useMutation({
    mutationFn: removeAccountSession, retry: false,
    onSuccess: () => { setSelected(null); void client.invalidateQueries({ queryKey: ['account-sessions'] }); toast.success('会话已移除') },
    onError: () => toast.error('移除失败，请刷新列表后重试'),
  })
  return <><details className={'account-setting-disclosure account-sessions '+(grouped?'account-group-disclosure':'ios-group')} onToggle={event => setOpen(event.currentTarget.open)}>
    <summary><span className='ios-row-icon ios-tone-blue'><Monitor/></span><span className='account-disclosure-label'>登录设备</span><span className='account-disclosure-tail'><ChevronDown/></span></summary>
    <div className='account-setting-body'><div className='mb-3 flex items-center justify-between gap-3'><p className='text-xs text-muted-foreground'>查看账户的活跃登录会话</p><Button variant='ghost' size='icon' aria-label='刷新登录设备' disabled={query.isFetching} onClick={() => void query.refetch()}><RefreshCw className='size-4'/></Button></div>
      {query.isPending ? <p role='status' className='text-sm text-muted-foreground'>正在加载会话…</p> : query.isError ? <div role='alert' className='text-sm text-muted-foreground'>登录设备暂不可用<Button variant='ghost' onClick={() => void query.refetch()}>重试</Button></div> : query.data?.length ? <ul className='session-list'>{query.data.map(session => <li key={session.id}><div className='min-w-0 flex-1'><p className='break-words text-sm'>{session.name}{session.current && <span className='ml-2 text-xs text-primary'>当前会话</span>}</p><p className='mt-1 text-xs text-muted-foreground'>{session.lastUsedAt ? '最近活动 ' + formatDateTime(session.lastUsedAt) : session.createdAt ? '创建于 ' + formatDateTime(session.createdAt) : '暂无时间记录'}</p></div><Button variant='ghost' className='shrink-0 text-xs' onClick={() => setSelected(session)}>移除</Button></li>)}</ul> : <p className='text-sm text-muted-foreground'>暂无活跃会话</p>}
    </div>
  </details><Dialog open={selected != null} onOpenChange={value => { if (!value && !remove.isPending) setSelected(null) }}><DialogContent><DialogHeader><DialogTitle>移除此登录会话？</DialogTitle><DialogDescription>{selected?.current ? '这是当前会话，移除后需要重新登录。' : '该设备需要重新登录后才能继续访问账户。'}</DialogDescription></DialogHeader><div className='mt-5 flex gap-3'><Button variant='outline' className='flex-1' disabled={remove.isPending} onClick={() => setSelected(null)}>取消</Button><Button variant='destructive' className='flex-1' disabled={remove.isPending} onClick={() => { if (selected) remove.mutate(selected.id) }}>{remove.isPending ? '移除中…' : '确认移除'}</Button></div></DialogContent></Dialog></>
}
