import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useSession } from '@/app/session'
import { type RecordData } from '@/api/client'
import { previewUserBan, banUsers, banPreviewRows, type BanPreview } from '@/domain/user-ban'
import { canonical } from '@/domain/records'
import { requiresReview } from '@/domain/mutation'
import { type UserExportScope } from '@/domain/user-operations'
import { useOperation } from '@/hooks/use-operation'
import { EditorDialog } from '@/components/editor-dialog'
import { NativeSelect, ErrorBox, Loading } from '@/components/common'
import { ActionFeedback } from '@/features/admin-action-feedback'
import { toast } from 'sonner'
export function UserBanDialog({
  filters,
  ids,
  onClose,
  onBanned,
}: {
  filters: RecordData[]
  ids: number[]
  onClose: () => void
  onBanned: () => void
}) {
  const { api, profile } = useSession(),
    cache = useQueryClient(),
    operation = useOperation()
  const [scope, setScope] = useState<UserExportScope>(
    ids.length ? 'selected' : filters.length ? 'filtered' : 'all',
  )
  const [loaded, setLoaded] = useState<{ key: string; preview: BanPreview } | null>(null)
  const [loading, setLoading] = useState(true),
    [error, setError] = useState<unknown>(null)
  const version = useRef(0)
  const key = canonical({ scope, filters, ids, actor: profile?.email ?? '' })
  const preview = loaded?.key === key ? loaded.preview : null
  const frozen = operation.busy || operation.reviewRequired || operation.verified
  async function load() {
    const request = ++version.current
    setLoading(true)
    setError(null)
    setLoaded(null)
    try {
      const result = await previewUserBan(api, scope, filters, ids, profile?.email ?? '')
      if (version.current === request) setLoaded({ key, preview: result })
    } catch (e) {
      if (version.current === request) setError(e)
    } finally {
      if (version.current === request) setLoading(false)
    }
  }
  useEffect(() => {
    void load()
    return () => {
      version.current++
    }
  }, [api, key])
  return (
    <EditorDialog
      stableLayout
      size="compact"
      title="批量封禁用户"
      description=""
      dirty={!!preview && preview.eligible > 0 && !loading && !error}
      navigationDirty={false}
      busy={operation.busy}
      blocked={frozen}
      onClose={onClose}
      saveLabel="确认封禁"
      onSave={async () => {
        if (!preview || loading || error || frozen) return
        const result = await operation.run(async () => {
          try {
            return await banUsers(api, preview, profile?.email ?? '')
          } catch (e) {
            if (!requiresReview(e)) await load()
            throw e
          }
        })
        if (result != null) {
          onBanned()
          void cache.invalidateQueries({ queryKey: ['user'] })
          toast.success('已封禁所选范围用户')
          onClose()
        }
      }}
    >
      <fieldset disabled={frozen} className="min-w-0 space-y-4">
        {!ids.length && filters.length > 0 && (
          <NativeSelect
            label="封禁范围"
            value={scope}
            onChange={(v) => setScope(v as UserExportScope)}
            options={[
              ['filtered', '当前筛选用户'],
              ['all', '全部用户'],
            ]}
          />
        )}
        <div className="rounded-md border p-3 text-sm" aria-live="polite">
          <p>
            {scope === 'selected'
              ? `已选 ${ids.length} 位用户`
              : scope === 'filtered'
                ? '当前筛选用户'
                : '全部用户'}
          </p>
          {loading ? (
            <Loading />
          ) : error ? (
            <ErrorBox error={error} retry={() => void load()} />
          ) : (
            preview && (
              <>
                <p className="mt-2 text-muted-foreground">
                  共 {preview.count} 位，待封禁 {preview.eligible} 位，已封禁{' '}
                  {preview.count - preview.eligible} 位。
                </p>
                {preview.count > 0 && (
                  <details className="mt-2">
                    <summary className="cursor-pointer text-muted-foreground">
                      查看用户{preview.count > 20 ? '（前20位）' : ''}
                    </summary>
                    <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto">
                      {banPreviewRows(preview)
                        .slice(0, 20)
                        .map((row) => (
                          <li key={row.id} className="break-all">
                            {row.email}
                          </li>
                        ))}
                    </ul>
                  </details>
                )}
              </>
            )
          )}
        </div>
        <p className="text-sm">封禁后将撤销用户的登录令牌。</p>
        {preview?.rows.some((row) => row.email === profile?.email) && (
          <p className="text-sm">本批包含当前管理员，封禁后当前登录会失效。</p>
        )}
      </fieldset>
      <ActionFeedback operation={operation} success="已封禁用户。" />
    </EditorDialog>
  )
}
