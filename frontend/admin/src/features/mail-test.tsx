import { useEffect, useState } from 'react'
import { useSession } from '@/app/session'
import { mailTestEmail, sendMailTest } from '@/domain/mail-test'
import { useOperation } from '@/hooks/use-operation'
import { EditorDialog } from '@/components/editor-dialog'
import { ErrorBox } from '@/components/common'
import { Input } from '@/components/ui/input'

export function MailTestDialog({
  kind,
  name,
  variantId,
  label,
  pendingDraft = false,
  returnLabel,
  onClose,
  onBusyChange,
}: {
  kind: 'smtp' | 'template'
  name?: string
  variantId?: number | null
  label?: string
  pendingDraft?: boolean
  returnLabel?: string
  onClose: () => void
  onBusyChange?: (busy: boolean) => void
}) {
  const { api, profile } = useSession(),
    operation = useOperation()
  const [email, setEmail] = useState(kind === 'smtp' ? (profile?.email ?? '') : '')
  const [error, setError] = useState<unknown>(null)
  useEffect(() => {
    onBusyChange?.(operation.busy)
    return () => onBusyChange?.(false)
  }, [operation.busy, onBusyChange])
  const frozen = operation.busy || operation.reviewRequired || operation.verified
  async function send() {
    if (frozen) return
    let recipient: string
    try {
      recipient =
        kind === 'template' && !email.trim()
          ? ''
          : mailTestEmail(kind === 'smtp' ? (profile?.email ?? '') : email)
      setError(null)
    } catch (error) {
      setError(error)
      return
    }
    await operation.run(() =>
      kind === 'smtp'
        ? sendMailTest(api, { kind, email: recipient })
        : sendMailTest(api, { kind, name: name ?? '', variantId, email: recipient }),
    )
  }
  return (
    <EditorDialog
      size="compact"
      title={kind === 'smtp' ? '发送 SMTP 测试邮件' : '发送模板测试邮件'}
      description={kind === 'smtp' ? '' : '模板：' + (label ?? name)}
      dirty
      navigationDirty={pendingDraft || (kind === 'template' && !!email)}
      busy={operation.busy}
      blocked={frozen}
      onClose={onClose}
      backLabel={returnLabel}
      onSave={send}
      saveLabel="发送测试邮件"
      busyLabel="发送中…"
    >
      {!pendingDraft && (
        <p className="mb-4 text-sm text-muted-foreground">
          使用已保存版本发送，未保存的草稿不会生效。
        </p>
      )}
      {pendingDraft && (
        <p className="mb-4 text-sm">当前草稿尚未保存，测试使用已保存版本；返回后可继续编辑。</p>
      )}
      <label className="field mb-4">
        {kind === 'smtp' ? '收件邮箱（当前管理员）' : '收件邮箱'}
        <Input
          aria-label="测试收件邮箱"
          type="email"
          placeholder={kind === 'template' ? '留空使用当前账号邮箱' : undefined}
          value={email}
          readOnly={kind === 'smtp'}
          disabled={frozen}
          autoComplete="off"
          onChange={(e) => {
            setEmail(e.target.value)
            setError(null)
          }}
        />
      </label>
      {error != null && <ErrorBox error={error} />}
      {operation.error != null && <ErrorBox error={operation.error} />}
      {operation.reviewRequired && (
        <p className="mt-4 text-sm">
          已停止本窗口再次发送。请先核对收件箱（含垃圾邮件）和邮件服务日志；重新打开窗口并不代表此前发送失败。
        </p>
      )}
      {operation.verified && (
        <p role="status" className="mt-4 rounded-md border p-3 text-sm">
          已提交测试邮件，请检查收件箱和垃圾邮件。
        </p>
      )}
    </EditorDialog>
  )
}
