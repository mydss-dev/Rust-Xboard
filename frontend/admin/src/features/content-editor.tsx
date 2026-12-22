import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { type RecordData } from '@/api/client'
import { useSession } from '@/app/session'
import { contentDetail, contentSummary, saveContent, type ContentKind } from '@/domain/content'
import { canonical } from '@/domain/records'
import { fieldsToDraft, changedFields, type FieldSpec } from '@/domain/forms'
import { useOperation } from '@/hooks/use-operation'
import { EditorDialog, OperationFeedback } from '@/components/editor-dialog'
import { ContentBody } from '@/components/content-body'
import { ErrorBox, Field } from '@/components/common'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
function basicFields(kind: ContentKind): FieldSpec[] {
  return kind === 'notice'
    ? [
        { key: 'title', label: '标题', required: true },
        { key: 'img_url', label: '封面图片地址' },
        {
          key: 'tags',
          label: '公告标签',
          kind: 'json',
          hideRaw: true,
          jsonShape: 'array',
          itemKind: 'text',
          itemLabel: '标签',
          orderedTextItems: true,
        },
      ]
    : [
        { key: 'title', label: '标题', required: true },
        { key: 'category', label: '分类', required: true },
        {
          key: 'language',
          label: '语言',
          required: true,
          options: [
            ['en-US', 'English'],
            ['ja-JP', '日本語'],
            ['ko-KR', '한국어'],
            ['vi-VN', 'Tiếng Việt'],
            ['zh-CN', '简体中文'],
            ['zh-TW', '繁體中文'],
            ['ru-RU', 'Русский'],
          ],
        },
      ]
}
export function ContentEditor({
  kind,
  record,
  onClose,
  onSaved,
  onRefresh,
}: {
  kind: ContentKind
  record: RecordData
  onClose: () => void
  onSaved: (row: RecordData) => void
  onRefresh: () => Promise<unknown>
}) {
  const { api } = useSession()
  const categories = useQuery({
    queryKey: ['knowledge-categories'],
    queryFn: async ({ signal }) => {
      const raw = await api.admin('knowledge/getCategory', undefined, { signal })
      if (!Array.isArray(raw)) throw Error('分类建议格式不匹配')
      return raw.filter((v): v is string => typeof v === 'string')
    },
    enabled: kind === 'knowledge',
  })
  const operation = useOperation(),
    [source, setSource] = useState(record),
    [loading, setLoading] = useState(false),
    [reset, setReset] = useState(0)
  const bodyKey = kind === 'notice' ? 'content' : 'body',
    fields = [
      ...basicFields(kind),
      { key: 'show', label: '发布到用户端', kind: 'boolean' as const },
      ...(kind === 'notice' && Object.hasOwn(source, 'popup')
        ? [{ key: 'popup', label: '公告弹窗', kind: 'boolean' as const }]
        : []),
      { key: bodyKey, label: '正文', kind: 'textarea' as const, required: true },
    ],
    [draft, setDraft] = useState(() => fieldsToDraft(record, fields)),
    dirty = canonical(draft) !== canonical(fieldsToDraft(source, fields)),
    busy = loading || operation.busy
  function accept(row: RecordData) {
    setSource(row)
    setDraft(fieldsToDraft(row, fields))
    setReset((v) => v + 1)
    onSaved(contentSummary(row))
  }
  async function reload() {
    setLoading(true)
    try {
      if (source.id == null) {
        await onRefresh()
        onClose()
        return
      }
      accept(await contentDetail(api, kind, source.id))
      operation.reset()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : '重新加载失败')
    } finally {
      setLoading(false)
    }
  }
  async function save() {
    operation.run(
      () => saveContent(api, kind, source, changedFields(source, draft, fields)),
      (row) => {
        accept(row)
        onClose()
        toast.success('已保存内容')
      },
    )
  }
  function change(key: string, value: unknown) {
    setDraft((d) => ({ ...d, [key]: value }))
    operation.clearVerified()
  }
  return (
    <EditorDialog
      className="editor-dialog-fit"
      size="wide"
      title={(source.id == null ? '新增' : '编辑') + (kind === 'notice' ? '公告' : '文档')}
      description=""
      dirty={dirty || source.id == null}
      busy={busy}
      blocked={operation.reviewRequired}
      onClose={onClose}
      reloadNeeded={operation.reviewRequired || !!operation.error}
      onReload={reload}
      onSave={save}
      saveLabel={source.id == null ? '创建' + (kind === 'notice' ? '公告' : '文档') : '保存更改'}
    >
      <Tabs defaultValue="basic">
        <TabsList className="editor-section-tabs">
          <TabsTrigger value="basic">基本信息</TabsTrigger>
          <TabsTrigger value="body">正文</TabsTrigger>
        </TabsList>
        <TabsContent value="basic">
          <div className="form-grid">
            {basicFields(kind).map((f) =>
              f.key === 'category' ? (
                <div key={f.key} className="field">
                  <Label htmlFor="content-category">分类 *</Label>
                  <Input
                    id="content-category"
                    list="content-categories"
                    value={String(draft.category ?? '')}
                    disabled={busy}
                    onChange={(e) => change('category', e.target.value)}
                  />
                  <datalist id="content-categories">
                    {(categories.data ?? []).map((c) => (
                      <option key={c} value={c} />
                    ))}
                  </datalist>
                  {categories.error && (
                    <ErrorBox
                      error={Error('分类建议暂不可用，仍可手动填写')}
                      retry={() => void categories.refetch()}
                    />
                  )}
                </div>
              ) : (
                <Field
                  key={f.key}
                  spec={{
                    ...f,
                    disabled: busy,
                    ...(f.key === 'language' &&
                    draft.language &&
                    !f.options?.some(([v]) => v === draft.language)
                      ? {
                          options: [
                            ...(f.options ?? []),
                            [String(draft.language), String(draft.language)] as [string, string],
                          ],
                        }
                      : {}),
                  }}
                  value={draft[f.key]}
                  onChange={(v) => change(f.key, v)}
                />
              ),
            )}
          </div>
          {kind === 'notice' && Object.hasOwn(source, 'popup') && (
            <div className="mt-5">
              <Field
                spec={{ key: 'popup', label: '公告弹窗', kind: 'boolean', disabled: busy }}
                value={draft.popup}
                onChange={(v) => change('popup', v)}
              />
            </div>
          )}
        </TabsContent>
        <TabsContent value="body">
          <ContentBody
            key={reset}
            value={String(draft[bodyKey] ?? '')}
            disabled={busy}
            onChange={(v) => change(bodyKey, v)}
          />
        </TabsContent>
      </Tabs>
      <OperationFeedback operation={operation} />
    </EditorDialog>
  )
}
