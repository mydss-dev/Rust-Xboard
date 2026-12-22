import { useEffect, useState } from 'react'
import { ApiError, type RecordData } from '@/api/client'
import { useSession } from '@/app/session'
import { telegramSettings, registerTelegramWebhook } from '@/domain/admin-actions'
import { useOperation } from '@/hooks/use-operation'
import { EditorDialog } from '@/components/editor-dialog'
import { ErrorBox } from '@/components/common'
import { ActionFeedback } from '@/features/admin-action-feedback'
export function TelegramWebhookDialog({
  pendingDraft,
  onClose,
  onBusyChange,
}: {
  pendingDraft: boolean
  onClose: () => void
  onBusyChange: (busy: boolean) => void
}) {
  const { api } = useSession(),
    operation = useOperation(),
    [settings, setSettings] = useState<RecordData | null>(null),
    [loading, setLoading] = useState(true),
    [error, setError] = useState<unknown>(null)
  useEffect(() => {
    let active = true
    api
      .admin('config/fetch')
      .then((d) => {
        if (active) setSettings(telegramSettings(d))
      })
      .catch((e) => {
        if (active)
          setError(e instanceof ApiError ? Error('无法读取Telegram设置，请检查连接与权限') : e)
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [api])
  useEffect(() => {
    onBusyChange(operation.busy)
    return () => onBusyChange(false)
  }, [operation.busy, onBusyChange])
  const frozen = loading || operation.busy || operation.reviewRequired || operation.verified
  return (
    <EditorDialog
      size="compact"
      title="注册 Telegram Webhook"
      description=""
      dirty
      navigationDirty={pendingDraft}
      busy={operation.busy}
      blocked={frozen || !settings}
      onClose={onClose}
      backLabel="返回系统设置"
      onSave={async () => {
        if (!settings || frozen) return
        await operation.run(() => registerTelegramWebhook(api, settings))
      }}
      saveLabel="注册 Webhook"
      busyLabel="注册中…"
    >
      <div aria-busy={loading}>
        <p className="mb-4 text-sm">使用已保存的机器人配置注册回调，将替换原有的回调地址。</p>
        {pendingDraft && (
          <p className="mb-4 text-sm">
            当前设置有未保存修改，返回后继续保留；需要使用新配置时，请先返回保存。
          </p>
        )}
      </div>
      {error != null && <ErrorBox error={error} />}
      <ActionFeedback operation={operation} success="已提交回调注册，请到 Telegram 核对连接。" />
    </EditorDialog>
  )
}
