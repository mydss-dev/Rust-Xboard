import { useRef, useState } from 'react'
import { type RecordData } from '@/api/client'
import { useSession } from '@/app/session'
import { exportUserCsv, type UserExportScope } from '@/domain/user-operations'
import { EditorDialog } from '@/components/editor-dialog'
import { ErrorBox, NativeSelect } from '@/components/common'
import { toast } from 'sonner'

export function UserExportDialog({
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
    running = useRef(false)
  const [scope, setScope] = useState<UserExportScope>(
      selectedIds.length ? 'selected' : filters.length ? 'filtered' : 'all',
    ),
    [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  async function download() {
    if (running.current) return
    running.current = true
    setBusy(true)
    setError(null)
    try {
      const result = await exportUserCsv(api, scope, filters, selectedIds)
      const url = URL.createObjectURL(result.blob),
        link = document.createElement('a')
      link.href = url
      link.download = 'users_' + new Date().toISOString().replace(/[:.]/g, '-') + '.csv'
      document.body.append(link)
      try {
        link.click()
        toast.success('已发起下载，共 ' + result.count + ' 位用户')
        onClose()
      } finally {
        link.remove()
        setTimeout(() => URL.revokeObjectURL(url), 1000)
      }
    } catch (error) {
      setError(error)
    } finally {
      running.current = false
      setBusy(false)
    }
  }
  return (
    <EditorDialog
      size="compact"
      title="导出用户 CSV"
      description=""
      dirty={true}
      busy={busy}
      onClose={onClose}
      onSave={download}
      saveLabel="下载 CSV"
      busyLabel="生成文件中…"
      confirmDiscard={false}
    >
      {!selectedIds.length && filters.length > 0 && (
        <NativeSelect
          label="导出范围"
          value={scope}
          onChange={(v) => {
            if (!running.current) {
              setScope(v as UserExportScope)
              setError(null)
            }
          }}
          options={[
            ['filtered', '当前已应用筛选'],
            ['all', '全部用户'],
          ]}
        />
      )}
      <p className="my-4 text-sm">
        {scope === 'selected'
          ? '仅导出已选中的 ' + selectedIds.length + ' 位用户，忽略其他筛选。'
          : scope === 'filtered'
            ? summary
            : '全部用户，忽略列表筛选。'}
      </p>
      <p className="text-sm text-muted-foreground">文件包含用户订阅凭据，请妥善保管。</p>
      {error != null && <ErrorBox error={error} />}
    </EditorDialog>
  )
}
