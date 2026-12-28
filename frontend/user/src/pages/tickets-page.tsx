import { isWaitingTicket } from '@/lib/api/ticket-images'
import { TicketImageUploader, TicketMessageImages } from '@/components/ticket-images'
import { appConfig } from '@/lib/config'
import { getTicketImageEnabled, uploadTicketImage } from '@/lib/api/services/tickets'
import { useSearchParams } from 'react-router-dom'
import { useAppNavigation,usePageState } from '@/features/navigation/navigation-context'
import { useIsMobile } from '@/hooks/use-mobile'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Plus, Search, RefreshCw, Send, X } from 'lucide-react'
import { toast } from 'sonner'
import { PageHeader } from '@/components/page-header'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  closeTicket,
  createTicket,
  getTicketDetail,
  getTickets,
  replyTicket,
} from '@/lib/api/services/tickets'
import { formatDateTime } from '@/lib/format'
import type { Ticket as TicketItem, TicketDetail } from '@/lib/api/types'

type TicketFilter = 'all' | 'open' | 'closed' | 'pending'
type TicketLevel = '0' | '1' | '2'

const levelOptions: Array<{ value: TicketLevel; label: string }> = [
  { value: '0', label: '低级' },
  { value: '1', label: '中级' },
  { value: '2', label: '高级' },
]

const replyStatusMap: Record<number, { label: string; variant: 'success' | 'warning'; summary: string }> = {
  1: { label: '已回复', variant: 'success', summary: '最近一条消息已得到处理或答复' },
  0: { label: '待回复', variant: 'warning', summary: '当前仍在等待客服继续处理' },
}

function sortTicketsByUpdatedAt(tickets: TicketItem[]) {
  return [...tickets].sort((a, b) => b.updated_at - a.updated_at)
}

function getReplyStatus(ticket: TicketItem | TicketDetail) {
  if (ticket.status === 1) {
    return {label:'已关闭',variant:'secondary' as const}
  }
  return replyStatusMap[ticket.reply_status] ?? replyStatusMap[0]
}

function updateTicketInList(tickets: TicketItem[] | undefined, ticketId: number, updater: (ticket: TicketItem) => TicketItem) {
  if (!tickets) return tickets
  return sortTicketsByUpdatedAt(tickets.map((ticket) => (ticket.id === ticketId ? updater(ticket) : ticket)))
}

function appendReplyToDetail(detail: TicketDetail | undefined, message: string, createdAt: number, images: string[]) {
  if (!detail) return detail

  return {
    ...detail,
    reply_status: 0,
    updated_at: createdAt,
    message: [
      ...detail.message,
      {
        message,
        images,
        created_at: createdAt,
        is_me: true,
      },
    ],
  }
}

function getErrorMessage(error: unknown, fallback: string) {
  if (typeof error === 'object' && error !== null) {
    const maybeResponse = 'response' in error ? (error as { response?: { data?: { message?: unknown } } }).response : undefined
    const message = maybeResponse?.data?.message
    if (typeof message === 'string' && message.trim()) return message

    const directMessage = 'message' in error ? (error as { message?: unknown }).message : undefined
    if (typeof directMessage === 'string' && directMessage.trim()) return directMessage
  }

  return fallback
}

export function TicketsPage() {
  const isMobile=useIsMobile()
  const queryClient = useQueryClient()
  const [keyword, setKeyword] = usePageState('search','')
  const [filter, setFilter] = usePageState<TicketFilter>('filter','all')
  const [params,setParams]=useSearchParams()
  const {back}=useAppNavigation()
  const ticketParam=params.get('ticket')
  const routeTicketId=ticketParam&&/^\d+$/.test(ticketParam)?Number(ticketParam):null
  const mobileDetailOpen=isMobile&&routeTicketId!=null
  const setMobileDetailOpen=(open:boolean)=>{if(!open&&!replyUploading&&!replyTicketMutation.isPending){setReplyMessage('');setReplyImages([]);back()}}
  const openConversation=(id:number)=>{if(replyUploading||replyTicketMutation.isPending)return;setSelectedTicketId(id);setReplyMessage('');setReplyImages([]);if(isMobile)setParams(current=>{const next=new URLSearchParams(current);next.set('ticket',String(id));return next})}
  const [selectedTicketId, setSelectedTicketId] = usePageState<number | null>('selected-ticket',null)
  const [createOpen, setCreateOpen] = useState(false)
  const [newSubject, setNewSubject] = useState('')
  const [newLevel, setNewLevel] = useState<TicketLevel>('0')
  const [newMessage, setNewMessage] = useState('')
  const [replyMessage, setReplyMessage] = useState('')
  const [newImages, setNewImages] = useState<string[]>([])
  const [replyImages, setReplyImages] = useState<string[]>([])
  const [newUploading, setNewUploading] = useState(false)
  const [replyUploading, setReplyUploading] = useState(false)
  const imageConfig = useQuery({queryKey: ['ticket-image-enabled'], queryFn: getTicketImageEnabled})
  const imageEnabled = imageConfig.isSuccess && imageConfig.data
  const selectedTicketRef=useRef(selectedTicketId)
  selectedTicketRef.current=selectedTicketId
  useEffect(()=>setReplyImages([]),[selectedTicketId])
  const imageOrigin = new URL(appConfig.apiBaseUrl, window.location.origin).origin
  const [closeConfirmOpen, setCloseConfirmOpen] = useState(false)
  const conversationRef = useRef<HTMLDivElement | null>(null)
  const backRef = useRef<HTMLButtonElement | null>(null)
  const messageListRef = useRef<HTMLDivElement | null>(null)
  const replyTextareaRef = useRef<HTMLTextAreaElement | null>(null)

  const ticketsQuery = useQuery({ queryKey: ['tickets'], queryFn: getTickets })
  const tickets = useMemo(() => sortTicketsByUpdatedAt(ticketsQuery.data ?? []), [ticketsQuery.data])

  useEffect(() => {
    if (routeTicketId!=null){setSelectedTicketId(routeTicketId);return}
    if (!tickets.length) {
      setSelectedTicketId(null)
      return
    }

    setSelectedTicketId((current) => {
      if (current && tickets.some((ticket) => ticket.id === current)) return current
      return tickets[0].id
    })
  }, [tickets,routeTicketId,setSelectedTicketId])

  const filteredTickets = useMemo(() => {
    const search = keyword.trim().toLowerCase()

    return tickets.filter((ticket) => {
      const matchesKeyword = search
        ? `${ticket.id} ${ticket.subject}`.toLowerCase().includes(search)
        : true

      const matchesFilter = (() => {
        switch (filter) {
          case 'open':
            return ticket.status === 0
          case 'closed':
            return ticket.status === 1
          case 'pending':
            return isWaitingTicket(ticket)
          default:
            return true
        }
      })()

      return matchesKeyword && matchesFilter
    })
  }, [filter, keyword, tickets])

  const detailQuery = useQuery({
    queryKey: ['ticket-detail', selectedTicketId],
    queryFn: () => getTicketDetail(selectedTicketId as number),
    enabled: selectedTicketId != null,
  })

  const createTicketMutation = useMutation({
    mutationFn: createTicket,
    onSuccess: async () => {
      toast.success('工单已提交')
      setCreateOpen(false)
      setNewSubject('')
      setNewLevel('0')
      setNewMessage('')
      setNewImages([])
      await queryClient.invalidateQueries({ queryKey: ['tickets'] })
    },
    onError: (error) => {
      toast.error(getErrorMessage(error, '提交工单失败，请稍后重试'))
    },
  })

  const replyTicketMutation = useMutation({
    mutationFn: ({ id, message, images }: { id: number; message: string; images: string[] }) => replyTicket(id, message, images),
    onSuccess: (_data, variables) => {
      const now = Math.floor(Date.now() / 1000)

      queryClient.setQueryData<TicketItem[]>(['tickets'], (current) => updateTicketInList(current, variables.id, (ticket) => ({
        ...ticket,
        reply_status: 0,
        updated_at: now,
      })))

      queryClient.setQueryData<TicketDetail | undefined>(['ticket-detail', variables.id], (current) => appendReplyToDetail(current, variables.message, now, variables.images))

      void queryClient.invalidateQueries({ queryKey: ['tickets'], refetchType: 'inactive' })
      void queryClient.invalidateQueries({ queryKey: ['ticket-detail', variables.id], refetchType: 'inactive' })

      toast.success('工单回复已提交')
      setReplyMessage('')
      setReplyImages([])
      replyTextareaRef.current?.focus()
    },
    onError: (error) => {
      toast.error(getErrorMessage(error, '回复失败，请稍后重试'))
    },
  })

  const closeTicketMutation = useMutation({
    mutationFn: closeTicket,
    onSuccess: (_data, ticketId) => {
      const now = Math.floor(Date.now() / 1000)

      queryClient.setQueryData<TicketItem[]>(['tickets'], (current) => updateTicketInList(current, ticketId, (ticket) => ({
        ...ticket,
        status: 1,
        updated_at: now,
      })))

      queryClient.setQueryData<TicketDetail | undefined>(['ticket-detail', ticketId], (current) => {
        if (!current) return current
        return {
          ...current,
          status: 1,
          updated_at: now,
        }
      })

      void queryClient.invalidateQueries({ queryKey: ['tickets'], refetchType: 'inactive' })
      void queryClient.invalidateQueries({ queryKey: ['ticket-detail', ticketId], refetchType: 'inactive' })

      toast.success('工单已关闭')
      setCloseConfirmOpen(false)
    },
    onError: (error) => {
      toast.error(getErrorMessage(error, '关闭工单失败，请稍后重试'))
    },
  })

  useEffect(()=>{if(!mobileDetailOpen)setCloseConfirmOpen(false)},[mobileDetailOpen])
  const detail = detailQuery.data
  useEffect(() => {
    if (!mobileDetailOpen) return
    const viewport = window.visualViewport
    const sync = () => {
      const el = conversationRef.current
      if (!el) return
      el.style.setProperty('--conversation-height', (viewport?.height ?? window.innerHeight)+'px')
      el.style.setProperty('--conversation-top', (viewport?.offsetTop ?? 0)+'px')
    }
    sync()
    viewport?.addEventListener('resize',sync)
    viewport?.addEventListener('scroll',sync)
    return () => { viewport?.removeEventListener('resize',sync); viewport?.removeEventListener('scroll',sync) }
  }, [mobileDetailOpen,isMobile])
  useEffect(() => {
    const el=replyTextareaRef.current
    if(el){el.style.height='auto';el.style.height=Math.min(88,Math.max(44,el.scrollHeight))+'px'}
  },[replyMessage,selectedTicketId])


  useEffect(() => {
    if (!detail?.message?.length) return
    const container = messageListRef.current
    if (!container) return
    container.scrollTop = container.scrollHeight
  }, [detail?.id, detail?.message?.length])

  const pendingCount = tickets.filter((ticket) => isWaitingTicket(ticket)).length

  function handleCreateTicket() {
    if (newUploading || createTicketMutation.isPending || (newImages.length > 0 && !imageEnabled)) return
    if (!newSubject.trim()) {
      toast.error('请输入工单主题')
      return
    }

    if (!newMessage.trim()) {
      toast.error('请输入工单内容')
      return
    }

    createTicketMutation.mutate({
      subject: newSubject.trim(),
      level: Number(newLevel),
      message: newMessage.trim(),
      ...(newImages.length ? {images:newImages} : {}),
    })
  }

  function handleReplyTicket() {
    if (replyUploading || replyTicketMutation.isPending || (replyImages.length > 0 && !imageEnabled)) return
    if (!selectedTicketId) {
      toast.error('请先选择工单')
      return
    }

    if (!replyMessage.trim()) {
      toast.error('请输入回复内容')
      return
    }

    replyTicketMutation.mutate({ id: selectedTicketId, message: replyMessage.trim(), images: replyImages })
  }

  function handleCloseTicket() {
    if (!selectedTicketId) {
      toast.error('请先选择工单')
      return
    }

    closeTicketMutation.mutate(selectedTicketId)
  }

  function handleReplyKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault()
      handleReplyTicket()
    }
  }

  const conversationContent = <>
            <header className='ticket-conversation-header'>
              <Button ref={backRef} variant='ghost' size='icon' className='md:hidden shrink-0' aria-label='返回工单列表' onClick={()=>setMobileDetailOpen(false)} disabled={replyUploading||replyTicketMutation.isPending}><ArrowLeft className='size-5'/></Button>
              <div className='min-w-0 flex-1'><h2 className='line-clamp-2 break-words text-[15px] font-semibold'>{detail?.subject??'工单详情'}</h2>{detail&&<p className='mt-1 text-xs text-muted-foreground'>#{detail.id} · {getReplyStatus(detail).label} · {levelOptions.find(i=>Number(i.value)===detail.level)?.label??'普通'}优先级</p>}</div>
              <Button variant='ghost' size='icon' aria-label='刷新详情' disabled={detailQuery.isFetching||!selectedTicketId} onClick={()=>void detailQuery.refetch()}><RefreshCw className='size-4'/></Button>
              {detail?.status===0&&<Button variant='ghost' size='icon' aria-label='关闭工单' onClick={()=>setCloseConfirmOpen(true)}><X className='size-4'/></Button>}
            </header>
            <div ref={messageListRef} className='ticket-messages' aria-label='消息记录' aria-busy={detailQuery.isFetching}>
              {detailQuery.isPending&&selectedTicketId?<p className='text-sm text-muted-foreground' role='status'>正在加载会话…</p>:detailQuery.isError?<div role='alert' className='text-sm'>会话加载失败<Button variant='ghost' onClick={()=>void detailQuery.refetch()}>重试</Button></div>:detail?detail.message.length?detail.message.map((message,index)=><article key={message.id??index} className={'ticket-message '+(message.is_me?'is-me':'')}><p className='mb-1 text-[11px] text-muted-foreground'>{message.is_me?'我':'客服'} · {formatDateTime(message.created_at)}</p><div className='ticket-bubble'>{message.message}<TicketMessageImages images={message.images} linkedImages={message.linked_images} origin={imageOrigin}/></div></article>):<p className='text-sm text-muted-foreground'>暂无消息</p>:<p className='text-sm text-muted-foreground'>选择一条工单查看会话</p>}
            </div>
            {detail&&<div className='ticket-composer'>
              {detail.status===0?<><TicketImageUploader value={replyImages} onChange={urls=>{if(selectedTicketRef.current===selectedTicketId)setReplyImages(urls)}} onBusy={setReplyUploading} upload={uploadTicketImage} enabled={imageEnabled} busy={replyUploading} origin={imageOrigin} disabled={replyTicketMutation.isPending}/><textarea ref={replyTextareaRef} value={replyMessage} onChange={e=>setReplyMessage(e.target.value)} onKeyDown={handleReplyKeyDown} aria-label='回复内容' placeholder='输入回复…' rows={1} disabled={replyTicketMutation.isPending} /><Button size='icon' aria-label='发送回复' onClick={handleReplyTicket} disabled={replyTicketMutation.isPending||replyUploading||!replyMessage.trim()||(replyImages.length>0&&!imageEnabled)}><Send className='size-5'/></Button><span className='ticket-keyboard-hint'>Ctrl / ⌘ + Enter 发送</span></>:<p className='py-2 text-center text-sm text-muted-foreground'>工单已关闭</p>}
            </div>}
  </>
  return (
    <div className={'ios-page ticket-page '+(mobileDetailOpen?'ticket-conversation-open':'')}>
      <PageHeader title='工单支持' actions={!isMobile&&<Button onClick={()=>setCreateOpen(true)}><Plus className='size-4'/>新建工单</Button>}/>

      <div className='space-y-4 px-4 lg:px-6'>
        <div className='ticket-list-toolbar flex items-center justify-between gap-3 text-sm text-muted-foreground'><span className='min-w-0 truncate'>{ticketsQuery.isPending?'加载中…':ticketsQuery.isError?'暂不可用':tickets.length+' 条工单 · '+pendingCount+' 条待回复'}</span>{isMobile?<Button className='shrink-0' onClick={()=>setCreateOpen(true)}><Plus className='size-4'/><span>新建工单</span></Button>:<Button variant='ghost' size='icon' aria-label='刷新工单' onClick={()=>void ticketsQuery.refetch()} disabled={ticketsQuery.isFetching}><RefreshCw className='size-4'/></Button>}</div>
        <div className='ticket-workspace'>
          <section className='ticket-list-panel space-y-3' aria-label='工单列表'>
            <div className='relative'><Search className='absolute left-3 top-3.5 size-4 text-muted-foreground'/><Input className={isMobile?'pl-9 pr-14':'pl-9'} aria-label='搜索工单' placeholder='搜索主题或编号' value={keyword} onChange={e=>setKeyword(e.target.value)}/>{isMobile&&<Button className='absolute top-0 right-0' variant='ghost' size='icon' aria-label='刷新工单' onClick={()=>void ticketsQuery.refetch()} disabled={ticketsQuery.isFetching}><RefreshCw className='size-4'/></Button>}</div>
            <div className='ios-filter flex gap-1'>{([{value:'all',label:'全部'},{value:'pending',label:'待回复'},{value:'open',label:'进行中'},{value:'closed',label:'已关闭'}] as const).map(item=><Button key={item.value} variant={filter===item.value?'secondary':'ghost'} onClick={()=>setFilter(item.value)}>{item.label}</Button>)}</div>
            <div className='ios-group ticket-list'>
              {ticketsQuery.isPending?<p className='p-5 text-sm text-muted-foreground' role='status'>正在加载工单…</p>:ticketsQuery.isError?<div className='p-5 text-sm' role='alert'>工单加载失败<Button variant='ghost' onClick={()=>void ticketsQuery.refetch()}>重试</Button></div>:filteredTickets.length?filteredTickets.map(ticket=><button key={ticket.id} type='button' className={'ticket-list-row '+(selectedTicketId===ticket.id?'is-selected':'')} onClick={()=>openConversation(ticket.id)}><span className='flex min-w-0 items-start justify-between gap-3'><span className='line-clamp-2 min-w-0 break-words text-[15px] font-medium'>{ticket.subject}</span><Badge variant={getReplyStatus(ticket).variant}>{getReplyStatus(ticket).label}</Badge></span><span className='mt-2 flex justify-between gap-2 text-xs text-muted-foreground'><span>#{ticket.id}</span><time>{formatDateTime(ticket.updated_at)}</time></span></button>):<p className='p-5 text-sm text-muted-foreground'>暂无符合条件的工单</p>}
            </div>
          </section>
          {isMobile?<Dialog open={mobileDetailOpen} onOpenChange={setMobileDetailOpen}><DialogContent ref={conversationRef} className='ticket-conversation ticket-mobile-conversation' showCloseButton={false} onOpenAutoFocus={event=>{event.preventDefault();backRef.current?.focus()}} onCloseAutoFocus={event=>{event.preventDefault();document.querySelector<HTMLButtonElement>('.ticket-list-row.is-selected')?.focus()}}><DialogTitle className='sr-only'>工单会话</DialogTitle><DialogDescription className='sr-only'>查看消息并回复工单</DialogDescription>{conversationContent}</DialogContent></Dialog>:<div ref={conversationRef} className='ticket-conversation' aria-label='工单会话'>{conversationContent}</div>}
        </div>
      </div>
      <Dialog open={createOpen} onOpenChange={open=>{if(!newUploading)setCreateOpen(open)}}>
        <DialogContent className='border-border bg-card shadow-2xl shadow-slate-200/70 dark:border-border dark:bg-card dark:shadow-black/30'>
          <DialogHeader>
            <DialogTitle>新建工单</DialogTitle>
            <DialogDescription>填写工单信息后提交。</DialogDescription>
          </DialogHeader>
          <div className='space-y-4'>
            <div className='space-y-2'>
              <div className='text-sm font-medium text-foreground dark:text-foreground'>工单主题</div>
              <Input
                value={newSubject}
                onChange={(event) => setNewSubject(event.target.value)}
                placeholder='请输入工单主题'
                className='bg-card dark:bg-input/30'
              />
            </div>
            <div className='space-y-2'>
              <div className='text-sm font-medium text-foreground dark:text-foreground'>工单等级</div>
              <Select value={newLevel} onValueChange={(value) => setNewLevel(value as TicketLevel)}>
                <SelectTrigger className='bg-card dark:bg-input/30'>
                  <SelectValue placeholder='请选择工单等级' />
                </SelectTrigger>
                <SelectContent>
                  {levelOptions.map((item) => (
                    <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className='space-y-2'>
              <div className='text-sm font-medium text-foreground dark:text-foreground'>工单内容</div>
              <textarea
                value={newMessage}
                onChange={(event) => setNewMessage(event.target.value)}
                rows={6}
                placeholder='请描述你遇到的问题'
                className='min-h-36 w-full rounded-3xl border border-border bg-background/85 px-4 py-3 text-sm text-foreground outline-none transition focus:border-primary/40 focus:ring-2 focus:ring-primary/10 dark:border-border/70 dark:bg-card dark:text-foreground'
              />
            </div>
            <TicketImageUploader value={newImages} onChange={setNewImages} onBusy={setNewUploading} upload={uploadTicketImage} enabled={imageEnabled} busy={newUploading} origin={imageOrigin} disabled={createTicketMutation.isPending}/>
            <div className='flex flex-col gap-3 sm:flex-row'>
              <Button className='w-full sm:w-auto' onClick={handleCreateTicket} disabled={createTicketMutation.isPending||newUploading||(newImages.length>0&&!imageEnabled)}>{createTicketMutation.isPending ? '提交中...' : '提交工单'}</Button>
              <Button variant='outline' className='w-full bg-card sm:w-auto dark:bg-transparent' disabled={newUploading} onClick={() => setCreateOpen(false)}>取消</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={closeConfirmOpen} onOpenChange={setCloseConfirmOpen}>
        <DialogContent className='border-border bg-card shadow-2xl shadow-slate-200/70 dark:border-border dark:bg-card dark:shadow-black/30'>
          <DialogHeader>
            <DialogTitle>确认关闭工单</DialogTitle>
            <DialogDescription>关闭后该工单将进入已关闭状态，通常无法继续回复。请确认是否继续。</DialogDescription>
          </DialogHeader>
          <div className='space-y-4'>
            <div className='break-words rounded-2xl border border-border bg-background/90 p-4 text-sm text-muted-foreground dark:border-border/70 dark:bg-card dark:text-muted-foreground'>
              当前工单：{detail ? `#${detail.id} · ${detail.subject}` : '未选择工单'}
            </div>
            <div className='flex flex-col gap-3 sm:flex-row'>
              <Button className='w-full sm:w-auto' variant='destructive' onClick={handleCloseTicket} disabled={closeTicketMutation.isPending}>
                {closeTicketMutation.isPending ? '关闭中...' : '确认关闭'}
              </Button>
              <Button variant='outline' className='w-full bg-card sm:w-auto dark:bg-transparent' onClick={() => setCloseConfirmOpen(false)}>
                取消
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
