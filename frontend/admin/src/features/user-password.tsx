import { useState } from 'react'
import type { RecordData } from '@/api/client'
import { useSession } from '@/app/session'
import { changeUserPassword } from '@/domain/user-operations'
import { useOperation } from '@/hooks/use-operation'
import { EditorDialog } from '@/components/editor-dialog'
import { ErrorBox } from '@/components/common'
import { Input } from '@/components/ui/input'
import { toast } from 'sonner'

export function UserPasswordDialog({
  record,
  onClose,
  pendingDraft,
}: {
  record: RecordData
  onClose: () => void
  pendingDraft: boolean
}) {
  const { api } = useSession(),
    operation = useOperation()
  const [password, setPassword] = useState(''),
    [confirm, setConfirm] = useState('')
  const [validation, setValidation] = useState<unknown>(null)
  async function submit() {
    if (Array.from(password).length < 8 || password !== confirm) {
      setValidation(Error(Array.from(password).length < 8 ? '密码至少 8 位' : '两次密码不一致'))
      return
    }
    const value = password
    setValidation(null)
    await operation.run(
      () => changeUserPassword(api, record, value),
      () => {
        setPassword('')
        setConfirm('')
        toast.success('已修改密码')
        onClose()
      },
    )
  }
  return (
    <EditorDialog
      stableLayout
      size="compact"
      title="修改用户密码"
      description={String(record.email)}
      dirty={!!password || !!confirm}
      navigationDirty={pendingDraft || !!password || !!confirm}
      busy={operation.busy}
      blocked={operation.reviewRequired}
      onClose={onClose}
      backLabel="取消"
      onSave={submit}
      saveLabel="修改密码"
      busyLabel="提交中…"
    >
      <p className="mb-5 text-sm text-muted-foreground">
        单独修改登录密码，不提交其他资料草稿。已有登录会话不会因此自动退出。
      </p>
      <div className="grid gap-5">
        <label className="field">
          新密码
          <Input
            aria-label="新密码"
            type="password"
            autoComplete="new-password"
            value={password}
            disabled={operation.busy || operation.reviewRequired}
            onChange={(e) => {
              setPassword(e.target.value)
              setValidation(null)
              operation.clearVerified()
            }}
          />
        </label>
        <label className="field">
          确认新密码
          <Input
            aria-label="确认新密码"
            type="password"
            autoComplete="new-password"
            value={confirm}
            disabled={operation.busy || operation.reviewRequired}
            onChange={(e) => {
              setConfirm(e.target.value)
              setValidation(null)
              operation.clearVerified()
            }}
          />
        </label>
      </div>
      {validation != null && <ErrorBox error={validation} />}
      {operation.error != null && <ErrorBox error={operation.error} />}
      {operation.reviewRequired && (
        <p className="mt-3 text-sm">
          本次结果尚未确认，已停止重复提交。请先让用户验证新密码；重新打开详情不能核实密码。
        </p>
      )}
      {operation.verified && (
        <p role="status" className="mt-4 rounded-md border p-3 text-sm">
          已修改密码。
        </p>
      )}
    </EditorDialog>
  )
}
