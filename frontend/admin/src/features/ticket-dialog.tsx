import { TicketMessageImages, TicketImageUploader } from '@/components/ticket-images'
import { getTicketImageEnabled, uploadTicketImage } from '@/domain/ticket'
import { useEffect, useRef, useState } from 'react'
import { onlineManager, useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { type RecordData } from '@/api/client'
import { useSession } from '@/app/session'
import {
  ticketDetail,
  ticketActor,
  ticketSummary,
  replyTicket,
  matchingReply,
} from '@/domain/ticket'
import { date, text } from '@/domain/format'
import { useOperation } from '@/hooks/use-operation'
import { EditorDialog, OperationFeedback } from '@/components/editor-dialog'
import { Loading, ErrorBox } from '@/components/common'
import { Badge } from '@/components/ui/badge'
import { canonical } from '@/domain/records'
import { startVisiblePolling } from '@/app/visible-polling'
export function TicketDialog({
  id,
  onClose,
  onChanged,
}: {
  id: unknown
  onClose: () => void
  onChanged: (row: RecordData) => void
}) {
  const { api } = useSession(),
    [loaded, setLoaded] = useState<RecordData | null>(null),
    [error, setError] = useState<unknown>(null),
    [revision, setRevision] = useState(0)
  const actor = useQuery({
    queryKey: ['ticket-reply-actor'],
    queryFn: ({ signal }) => ticketActor(api, signal),
  })
  useEffect(() => {
    const request = new AbortController()
    setLoaded(null)
    setError(null)
    ticketDetail(api, id, request.signal)
      .then((record) => {
        if (!request.signal.aborted) setLoaded(record)
      })
      .catch((e) => {
        if (!request.signal.aborted) setError(e)
      })
    return () => request.abort()
  }, [api, id, revision])
  if (!loaded)
    return (
      <EditorDialog
        stableLayout
        size="wide"
        title={'工单 #' + id}
        description=""
        dirty={false}
        busy={false}
        onClose={onClose}
      >
        {error ? <ErrorBox error={error} retry={() => setRevision((v) => v + 1)} /> : <Loading />}
      </EditorDialog>
    )
  return (
    <Conversation
      key={revision}
      initial={loaded}
      actor={actor.isError ? null : (actor.data ?? null)}
      actorPending={actor.isPending || actor.isFetching}
      retryActor={() => void actor.refetch()}
      onClose={onClose}
      onChanged={onChanged}
    />
  )
}
function Conversation({
  initial,
  actor,
  actorPending,
  retryActor,
  onClose,
  onChanged,
}: {
  initial: RecordData
  actor: number | null
  actorPending: boolean
  retryActor: () => void
  onClose: () => void
  onChanged: (row: RecordData) => void
}) {
  const { api } = useSession(),
    operation = useOperation(),
    [record, setRecord] = useState(initial),
    [draft, setDraft] = useState(''),
    [images, setImages] = useState<string[]>([]),
    [uploading, setUploading] = useState(false),
    [loading, setLoading] = useState(false),
    [liveError, setLiveError] = useState<unknown>(null),
    [notice, setNotice] = useState(''),
    busy = loading || operation.busy || uploading,
    open = record.status === 0,
    messages = record.messages as RecordData[],
    user = record.user as RecordData | undefined,
    requesterEmail = typeof user?.email === 'string' ? user.email.trim() : ''
  const imageQuery = useQuery({queryKey: ['ticket-image-enabled'], queryFn: ({signal}) => getTicketImageEnabled(api, signal)})
  const imageEnabled = imageQuery.isSuccess && imageQuery.data
  const currentRecord = useRef(record),
    currentChanged = useRef(onChanged),
    livePaused = useRef(false)
  currentRecord.current = record
  currentChanged.current = onChanged
  livePaused.current = busy || operation.reviewRequired
  useEffect(() => {
    if (busy || operation.reviewRequired) return
    return startVisiblePolling({
      visible: () => document.visibilityState === 'visible' && onlineManager.isOnline(),
      read: async (signal) => {
        const fresh = await ticketDetail(api, initial.id, signal)
        if (signal.aborted || livePaused.current) return
        setLiveError(null)
        if (canonical(fresh) !== canonical(currentRecord.current)) {
          currentRecord.current = fresh
          setRecord(fresh)
          currentChanged.current(ticketSummary(fresh))
        }
      },
      onError: () => setLiveError(Error('对话更新失败，请重新加载核对')),
      subscribe: (wake) => {
        window.addEventListener('focus', wake)
        document.addEventListener('visibilitychange', wake)
        const unsubscribe = onlineManager.subscribe(wake)
        return () => {
          window.removeEventListener('focus', wake)
          document.removeEventListener('visibilitychange', wake)
          unsubscribe()
        }
      },
    })
  }, [api, initial.id, busy, operation.reviewRequired])
  function accept(fresh: RecordData) {
    setRecord(fresh)
    onChanged(ticketSummary(fresh))
  }
  async function reload() {
    if (operation.reviewRequired && actor == null) return
    livePaused.current = true
    setLoading(true)
    try {
      const fresh = await ticketDetail(api, record.id),
        found = actor != null && draft.trim() ? matchingReply(record, fresh, actor, draft, images) : []
      setNotice(
        found.length > 1
          ? '发现多条相同的新回复，请核对重复消息，不要重发原文。'
          : found.length === 1
            ? '刚才的回复已在会话中找到，请勿再次发送。'
            : operation.reviewRequired
              ? '已重新读取，请先核对消息内容与状态再继续。'
              : '',
      )
      accept(fresh)
      setLiveError(null)
      if (found.length > 0) { setDraft(''); setImages([]) }
      operation.reset()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : '重新读取失败')
    } finally {
      setLoading(false)
    }
  }
  async function reply() {
    if (actor == null || uploading || (images.length > 0 && !imageEnabled)) return
    if (!draft.trim()) {
      toast.error('回复不能为空')
      return
    }
    livePaused.current = true
    await operation.run(
      () => replyTicket(api, record, actor, draft, images),
      (fresh) => {
        const {mail_sent, ...saved} = fresh
        accept(saved)
        setDraft('')
        setImages([])
        setNotice(mail_sent === false ? '回复已保存，邮件通知发送失败。' : '')
        if (mail_sent === false) toast.warning('回复已保存，邮件通知发送失败')
        else toast.success('已发送回复')
      },
    )
  }
  return (
    <EditorDialog
      stableLayout
      size="wide"
      title={'工单 #' + record.id + ' · ' + record.subject}
      description=""
      dirty={!!draft || images.length > 0}
      busy={busy}
      blocked={operation.reviewRequired || actor == null || (images.length > 0 && !imageEnabled)}
      onClose={onClose}
      reloadNeeded={operation.reviewRequired || !!operation.error || !!liveError}
      reloadPreservesDraft
      onReload={operation.reviewRequired && actor == null ? undefined : reload}
      onSave={reply}
      saveLabel="发送回复"
      backLabel="关闭"
    >
      <div className="mb-5 flex flex-wrap items-center gap-3 border-b pb-4 text-sm">
        <Badge variant={open ? 'secondary' : 'outline'}>{open ? '处理中' : '已关闭'}</Badge>
        <span className="min-w-0 break-all">
          {requesterEmail || '用户 #' + text(record.user_id)}
        </span>
        <span className="text-muted-foreground">更新于 {date(record.updated_at)}</span>
      </div>
      {liveError != null && <ErrorBox error={liveError} />}
      <ol
        className="ticket-thread"
        aria-label="工单对话"
        aria-live="polite"
        aria-relevant="additions"
      >
        {messages.map((m) => {
          const fromUser = m.user_id === record.user_id
          return (
            <li
              key={String(m.id)}
              className={fromUser ? 'ticket-message' : 'ticket-message ticket-admin'}
            >
              <div className="ticket-message-meta mb-1 flex flex-wrap gap-x-2 gap-y-1 text-xs text-muted-foreground">
                <strong className="text-foreground">
                  {fromUser ? '发起人' : '客服'}
                  {m.user_id === actor ? '（当前账号）' : ''}
                </strong>
                <time>{date(m.created_at)}</time>
              </div>
              <p className="whitespace-pre-wrap text-sm leading-6">{String(m.message)}</p>
              <TicketMessageImages images={m.images} linkedImages={m.linked_images} origin={api.config.apiOrigin || window.location.origin}/>
            </li>
          )
        })}
      </ol>
      {!messages.length && <p className="mb-5 text-sm text-muted-foreground">当前没有对话消息。</p>}
      {actor == null && (
        <div className="mt-4">
          {actorPending ? (
            <p role="status" className="text-sm text-muted-foreground">
              正在确认回复账号…
            </p>
          ) : (
            <ErrorBox error={Error('未能确认当前客服身份，暂时只能查看工单')} retry={retryActor} />
          )}
        </div>
      )}
      {
        <div className="field mt-6">
          <label className="font-medium" htmlFor="ticket-reply-draft">
            回复内容
          </label>
          <textarea
            id="ticket-reply-draft"
            className="text-area"
            rows={5}
            disabled={busy || operation.reviewRequired || actor == null}
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value)
              setNotice('')
              operation.clearVerified()
            }}
          />
          <TicketImageUploader value={images} onChange={setImages} onBusy={setUploading} upload={file=>uploadTicketImage(api,file)} origin={api.config.apiOrigin || window.location.origin} enabled={imageEnabled} busy={uploading} disabled={operation.busy || operation.reviewRequired || actor == null}/>
        </div>
      }
      {notice && (
        <p role="status" className="mt-4 text-sm">
          {notice}
        </p>
      )}
      <OperationFeedback operation={{ ...operation, verified: false }} />
    </EditorDialog>
  )
}
