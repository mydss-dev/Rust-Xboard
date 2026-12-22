import { useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ApiError, type RecordData } from '@/api/client'
import { useSession } from '@/app/session'
import {
  bulkMailScope,
  bulkMailPreview,
  queueBulkMail,
  type MailScope,
} from '@/domain/admin-actions'
import { canonical } from '@/domain/records'
import { requiresReview } from '@/domain/mutation'
import { useOperation } from '@/hooks/use-operation'
import { EditorDialog } from '@/components/editor-dialog'
import { ErrorBox, NativeSelect } from '@/components/common'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { ActionFeedback } from '@/features/admin-action-feedback'
import { toast } from 'sonner'

const mailVariables = [
  ['站点名称', 'app.name'],
  ['站点地址', 'app.url'],
  ['当前时间', 'now'],
  ['用户 ID', 'user.id'],
  ['用户邮箱', 'user.email'],
  ['用户 UUID', 'user.uuid'],
  ['套餐名称', 'user.plan_name'],
  ['到期时间', 'user.expired_at'],
  ['总流量', 'user.transfer_enable'],
  ['已用流量', 'user.transfer_used'],
  ['剩余流量', 'user.transfer_left'],
]
export function BulkMailDialog({
  filters,
  summary,
  selectedIds = [],
  onClose,
}: {
  filters: RecordData[]
  summary: string
  selectedIds?: number[]
  onClose: () => void
}) {
  const { api } = useSession(),
    operation = useOperation()
  const [scope, setScope] = useState<MailScope>(
    selectedIds.length ? 'selected' : filters.length ? 'filtered' : 'all',
  )
  const [subject, setSubject] = useState(''),
    [content, setContent] = useState('')
  const subjectInput = useRef<HTMLInputElement>(null),
    contentInput = useRef<HTMLTextAreaElement>(null)
  const activeField = useRef<'subject' | 'content'>('content')
  const payload = bulkMailScope(scope, filters, selectedIds.join(','))
  const recipients = useQuery({
    queryKey: ['bulk-mail-recipients', canonical(payload)],
    queryFn: () => bulkMailPreview(api, payload),
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })
  const preview = recipients.data
  const frozen = operation.busy || operation.reviewRequired || operation.verified
  function insertVariable(key: string) {
    const field = activeField.current,
      node = field === 'subject' ? subjectInput.current : contentInput.current
    const value = field === 'subject' ? subject : content,
      token = '{{' + key + '}}'
    const start = node?.selectionStart ?? value.length,
      end = node?.selectionEnd ?? start
    const next = value.slice(0, start) + token + value.slice(end)
    if (field === 'subject') setSubject(next)
    else setContent(next)
    requestAnimationFrame(() => {
      node?.focus()
      node?.setSelectionRange(start + token.length, start + token.length)
    })
  }
  return (
    <EditorDialog
      stableLayout
      title="批量邮件"
      description=""
      dirty={
        !!preview &&
        !recipients.isFetching &&
        !recipients.isError &&
        preview.count > 0 &&
        !!subject.trim() &&
        !!content.trim()
      }
      navigationDirty={!!subject || !!content}
      busy={operation.busy}
      blocked={operation.reviewRequired || operation.verified}
      onClose={onClose}
      onSave={async () => {
        if (frozen || !preview || recipients.isFetching || recipients.isError) return
        await operation.run(
          async () => {
            try {
              await queueBulkMail(api, payload, preview, subject, content)
            } catch (error) {
              // Refresh only reads after a known failure. Never retry an uncertain send.
              if (!requiresReview(error)) await recipients.refetch()
              throw error
            }
          },
          () => {
            toast.success('邮件任务已提交')
            onClose()
          },
        )
      }}
      saveLabel="发送邮件"
      busyLabel="提交中…"
    >
      <fieldset disabled={frozen} className="space-y-4">
        {!selectedIds.length && filters.length > 0 && (
          <NativeSelect
            label="收件范围"
            value={scope}
            onChange={(v) => setScope(v as MailScope)}
            options={[
              ['filtered', '当前筛选用户'],
              ['all', '全部用户'],
            ]}
          />
        )}
        <div className="rounded-md border p-3 text-sm" aria-live="polite">
          <p>
            {scope === 'selected'
              ? `已选 ${selectedIds.length} 位用户`
              : scope === 'filtered'
                ? '当前筛选用户'
                : '全部用户'}
            {recipients.isFetching
              ? ' · 正在读取…'
              : recipients.isError
                ? ' · 读取失败'
                : preview
                  ? scope === 'selected'
                    ? ''
                    : ` · 共 ${preview.count} 位`
                  : ''}
          </p>
          {scope === 'filtered' && (
            <p className="mt-1 break-words text-muted-foreground">{summary}</p>
          )}
          {preview && !recipients.isFetching && !recipients.isError && preview.rows.length > 0 && (
            <details className="mt-2">
              <summary className="cursor-pointer text-muted-foreground">
                查看收件人{preview.count > preview.rows.length ? '（前20位）' : ''}
              </summary>
              <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto">
                {preview.rows.map((r) => (
                  <li key={r.id} className="break-all">
                    {r.email}
                  </li>
                ))}
              </ul>
            </details>
          )}
          {recipients.isError && (
            <>
              <ErrorBox
                error={
                  recipients.error instanceof ApiError
                    ? Error('无法读取收件范围，请检查连接与权限')
                    : recipients.error
                }
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="mt-2"
                onClick={() => void recipients.refetch()}
              >
                重新读取
              </Button>
            </>
          )}
        </div>
        <label className="field">
          邮件主题
          <Input
            ref={subjectInput}
            aria-label="批量邮件主题"
            value={subject}
            onFocus={() => {
              activeField.current = 'subject'
            }}
            onChange={(e) => setSubject(e.target.value)}
          />
        </label>
        <div className="field">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label htmlFor="bulk-mail-content">邮件正文</label>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setSubject('【{{app.name}}】系统通知（{{now}}）')
                setContent(
                  '尊敬的用户 {{user.email}} 您好：\n\n这里是来自 {{app.name}} 的系统通知。\n\n如有问题请访问：{{app.url}}\n',
                )
              }}
            >
              填入通知模板
            </Button>
          </div>
          <textarea
            ref={contentInput}
            id="bulk-mail-content"
            aria-label="批量邮件正文"
            className="text-area"
            rows={8}
            placeholder="按纯文本发送"
            value={content}
            onFocus={() => {
              activeField.current = 'content'
            }}
            onChange={(e) => setContent(e.target.value)}
          />
        </div>
        <details className="text-sm">
          <summary className="cursor-pointer text-muted-foreground">插入邮件变量</summary>
          <div className="mt-2 flex flex-wrap gap-2">
            {mailVariables.map(([label, key]) => (
              <Button
                key={key}
                type="button"
                variant="outline"
                size="sm"
                title={'{{' + key + '}}'}
                onClick={() => insertVariable(key)}
              >
                {label}
              </Button>
            ))}
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            变量可用于主题或正文，也支持 {'{{变量|默认值}}'}。
          </p>
        </details>
      </fieldset>
      <ActionFeedback operation={operation} success="邮件任务已提交。" />
    </EditorDialog>
  )
}
