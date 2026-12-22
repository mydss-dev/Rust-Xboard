import { RowActions } from '@/components/row-actions'
import { confirmAction } from '@/components/confirm-action'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Plus } from 'lucide-react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useSession } from '@/app/session'
import {
  mailList,
  mailDetail,
  saveMail,
  activateMail,
  dropMail,
  mailPurposes,
  type MailRow,
  type MailPurpose,
  type MailDraft,
  renderMailSample,
  type MailDetail,
} from '@/domain/mail'
import { mailPreviewDocument } from '@/domain/mail-preview'
import { useOperation } from '@/hooks/use-operation'
import { PageTitle, Refresh, ErrorBox, Loading, Empty, NativeSelect } from '@/components/common'
import { EditorDialog, OperationFeedback } from '@/components/editor-dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { MailTestDialog } from '@/features/mail-test'
import {
  Table,
  TableHeader,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
} from '@/components/ui/table'
function MailEditor({
  target,
  onClose,
  onSaved,
}: {
  target: EditorTarget
  onClose: () => void
  onSaved: () => void
}) {
  const { api } = useSession(),
    operation = useOperation(),
    [purpose, setPurpose] = useState(target.name),
    [source, setSource] = useState<MailDetail | null>(null),
    [draft, setDraft] = useState<MailDraft>({ label: '', subject: '', content: '' }),
    [loading, setLoading] = useState(true),
    [error, setError] = useState<unknown>(null),
    [tab, setTab] = useState('source'),
    bodyRef = useRef<HTMLTextAreaElement>(null)
  const readonly = target.mode === 'existing' && target.id === null
  const create = target.mode !== 'existing'
  const accept = (d: MailDetail) => {
    setSource(d)
    setDraft({ label: create ? '' : d.label, subject: d.subject, content: d.content })
    setError(null)
  }
  const load = async (signal?: AbortSignal) => {
    setLoading(true)
    try {
      const d = await mailDetail(api, purpose, target.id, signal)
      if (!signal?.aborted) {
        accept(d)
        operation.reset()
      }
    } catch (e) {
      if (!signal?.aborted) setError(e)
    } finally {
      if (!signal?.aborted) setLoading(false)
    }
  }
  useEffect(() => {
    const c = new AbortController()
    void load(c.signal)
    return () => c.abort()
  }, [api, purpose, target.id])
  const dirty =
      !readonly &&
      source !== null &&
      (draft.label !== (create ? '' : source.label) ||
        source.subject !== draft.subject ||
        source.content !== draft.content),
    busy = loading || operation.busy
  async function save() {
    if (!source) return
    if (
      !create &&
      source.active &&
      !(await confirmAction({
        title: '保存正在使用的模板？',
        description: '保存后，后续「' + mailPurposes[source.name] + '」邮件会使用最新内容。',
        confirmLabel: '保存模板',
      }))
    )
      return
    await operation.run(
      () => saveMail(api, source, draft, create),
      () => {
        onSaved()
        onClose()
        toast.success('已保存邮件模板')
      },
    )
  }
  return (
    <EditorDialog
      stableLayout
      size="wide"
      title={readonly ? '查看内置模板' : create ? '新增模板' : '编辑模板'}
      description=""
      dirty={dirty}
      confirmDiscard
      busy={busy}
      blocked={!source || error !== null || operation.reviewRequired || !draft.label.trim()}
      onClose={onClose}
      reloadNeeded={operation.reviewRequired || !!operation.error || error !== null}
      onReload={() => void load()}
      onSave={readonly ? undefined : () => void save()}
      saveLabel="保存模板"
    >
      {loading ? (
        <Loading />
      ) : error ? (
        <ErrorBox error={error} />
      ) : (
        source && (
          <>
            <div className="mb-4 grid gap-3 sm:grid-cols-2">
              <div className="field">
                <span>邮件用途</span>
                {target.mode === 'new' ? (
                  <NativeSelect
                    label="邮件用途"
                    options={purposes}
                    value={purpose}
                    disabled={busy}
                    onChange={async (value) => {
                      if (
                        dirty &&
                        !(await confirmAction({
                          title: '切换邮件用途？',
                          description: '切换后会载入所选用途的内置模板，当前草稿不会保留。',
                          confirmLabel: '切换用途',
                        }))
                      )
                        return
                      setPurpose(value as MailPurpose)
                    }}
                  />
                ) : (
                  <Input aria-label="邮件用途" value={mailPurposes[purpose]} readOnly />
                )}
              </div>
              <label className="field">
                模板名称
                <Input
                  aria-label="模板名称"
                  value={draft.label}
                  readOnly={readonly}
                  maxLength={80}
                  onChange={(event) => setDraft({ ...draft, label: event.target.value })}
                />
              </label>
            </div>
            <div className="field mb-5">
              <label htmlFor="mail-subject">邮件主题</label>
              <Input
                id="mail-subject"
                maxLength={255}
                value={draft.subject}
                readOnly={readonly}
                disabled={operation.busy}
                onChange={(e) => setDraft({ ...draft, subject: e.target.value })}
              />
            </div>
            <Tabs value={tab} onValueChange={setTab}>
              <TabsList>
                <TabsTrigger value="source">HTML 源码</TabsTrigger>
                <TabsTrigger value="preview">预览</TabsTrigger>
              </TabsList>
              <TabsContent value="source">
                {!readonly && (
                  <div className="mail-variable-toolbar">
                    <span className="text-sm text-muted-foreground">插入变量</span>
                    <div className="flex flex-wrap gap-2">
                      {[...source.required, ...source.optional].map((v) => (
                        <Button
                          key={v}
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={operation.busy}
                          onClick={() => {
                            const el = bodyRef.current,
                              start = el?.selectionStart ?? draft.content.length,
                              end = el?.selectionEnd ?? start,
                              token = '{{' + v + '}}'
                            setDraft({
                              ...draft,
                              content:
                                draft.content.slice(0, start) + token + draft.content.slice(end),
                            })
                            requestAnimationFrame(() => {
                              el?.focus()
                              el?.setSelectionRange(start + token.length, start + token.length)
                            })
                          }}
                        >
                          {'{{' + v + '}}'}
                          {source.required.includes(v) ? ' · 必需' : ''}
                        </Button>
                      ))}
                    </div>
                  </div>
                )}
                <label htmlFor="mail-content" className="sr-only">
                  邮件 HTML 源码
                </label>
                <textarea
                  ref={bodyRef}
                  id="mail-content"
                  className="text-area mail-source w-full font-mono text-xs"
                  style={{ minHeight: 'clamp(16rem, 38dvh, 24rem)' }}
                  spellCheck={false}
                  value={draft.content}
                  readOnly={readonly}
                  maxLength={500000}
                  disabled={operation.busy}
                  onChange={(e) => setDraft({ ...draft, content: e.target.value })}
                />
              </TabsContent>
              <TabsContent value="preview">
                <p className="my-3 text-sm text-muted-foreground">
                  主题示例：{renderMailSample(draft.subject)}
                </p>
                <p className="mb-3 text-sm text-muted-foreground">
                  脚本、表单、外链跳转及远程资源均禁用；邮件客户端的最终排版可能不同。
                </p>
                <iframe
                  title="邮件模板隔离预览"
                  sandbox=""
                  referrerPolicy="no-referrer"
                  srcDoc={mailPreviewDocument(draft.content)}
                  className="h-[420px] w-full rounded-md border bg-white"
                />
              </TabsContent>
            </Tabs>
            <OperationFeedback operation={operation} />
          </>
        )
      )}
    </EditorDialog>
  )
}
type EditorTarget =
  | { mode: 'new'; name: MailPurpose; id: null }
  | { mode: 'copy' | 'existing'; name: MailPurpose; id: number | null }
const purposes = Object.entries(mailPurposes) as [MailPurpose, string][]
const mailQueryKey = ['mail-templates'] as const

export function MailTemplates() {
  const { api } = useSession()
  const cache = useQueryClient()
  const operation = useOperation()
  const [editing, setEditing] = useState<EditorTarget | null>(null)
  const [testing, setTesting] = useState<MailRow | null>(null)
  const q = useQuery({ queryKey: mailQueryKey, queryFn: ({ signal }) => mailList(api, signal) })
  const accept = (rows: MailRow[]) => cache.setQueryData(mailQueryKey, rows)
  async function activate(row: MailRow) {
    const current = q.data?.find((candidate) => candidate.name === row.name && candidate.active)
    if (!current || row.active) return
    if (
      !(await confirmAction({
        title: '设为当前使用？',
        description:
          '设置后，后续「' + mailPurposes[row.name] + '」邮件将使用「' + row.label + '」。',
        confirmLabel: '设为当前使用',
      }))
    )
      return
    await operation.run(
      () => activateMail(api, row, current),
      (rows) => {
        accept(rows)
        toast.success('已切换邮件模板')
      },
    )
  }
  async function remove(row: MailRow) {
    if (
      !(await confirmAction({
        title: '删除模板？',
        description: '「' + row.label + '」将被删除，当前使用的模板不受影响。',
        confirmLabel: '删除模板',
        destructive: true,
      }))
    )
      return
    await operation.run(
      () => dropMail(api, row),
      (rows) => {
        accept(rows)
        toast.success('已删除邮件模板')
      },
    )
  }
  const frozen = operation.busy || operation.reviewRequired
  return (
    <>
      <PageTitle
        title="邮件模板"
        description=""
        actions={
          <>
            <Refresh
              errors={[q.error, operation.error]}
              busy={q.isFetching}
              onClick={() =>
                void q.refetch().then((result) => {
                  if (result.isSuccess) operation.reset()
                })
              }
            />
            <Button
              disabled={frozen || !q.data}
              onClick={() => setEditing({ mode: 'new', name: 'verify', id: null })}
            >
              <Plus size={16} aria-hidden="true" />
              新增模板
            </Button>
          </>
        }
      />
      <OperationFeedback operation={operation} />
      {q.isPending ? (
        <Loading />
      ) : q.isLoadingError ? (
        <ErrorBox error={q.error} retry={() => q.refetch()} />
      ) : !q.data.length ? (
        <Empty />
      ) : (
        <div className="grid gap-4">
          {purposes.map(([name, label]) => (
            <section className="data-panel" key={name} aria-labelledby={`mail-template-${name}`}>
              <div className="toolbar">
                <h2 id={`mail-template-${name}`} className="font-semibold">
                  {label}
                </h2>
              </div>
              <Table columns={['text', 'status', 'actions']} className="min-w-0 table-fixed">
                <TableHeader>
                  <TableRow>
                    <TableHead scope="col">模板名称</TableHead>
                    <TableHead scope="col" className="w-[26%]">
                      状态
                    </TableHead>
                    <TableHead scope="col">操作</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {q.data
                    .filter((row) => row.name === name)
                    .map((row) => (
                      <TableRow key={row.id ?? 'builtin'}>
                        <TableCell className="font-medium">
                          <span className="whitespace-normal [overflow-wrap:anywhere]">
                            {row.active && row.id === null ? '默认模板' : row.label}
                          </span>
                        </TableCell>
                        <TableCell>
                          {row.active && <Badge variant="secondary">当前使用</Badge>}
                        </TableCell>
                        <TableCell className="row-actions-cell">
                          <RowActions
                            label={
                              label +
                              ' ' +
                              (row.active && row.id === null ? '默认模板' : row.label) +
                              '操作'
                            }
                            disabled={frozen}
                            actions={[
                              {
                                label: row.id === null ? '查看模板' : '编辑模板',
                                run: () => setEditing({ mode: 'existing', name, id: row.id }),
                              },
                              ...(row.id === null
                                ? [
                                    {
                                      label: '复制为自定义',
                                      run: () => setEditing({ mode: 'copy', name, id: row.id }),
                                    },
                                  ]
                                : []),
                              { label: '测试发送', run: () => setTesting(row) },
                              ...(!row.active
                                ? [{ label: '设为当前使用', run: () => void activate(row) }]
                                : []),
                              ...(row.id !== null && !row.active
                                ? [
                                    {
                                      label: '删除模板',
                                      destructive: true,
                                      run: () => void remove(row),
                                    },
                                  ]
                                : []),
                            ]}
                          />
                        </TableCell>
                      </TableRow>
                    ))}
                </TableBody>
              </Table>
            </section>
          ))}
        </div>
      )}
      {editing && (
        <MailEditor
          key={editing.mode + ':' + editing.name + ':' + editing.id}
          target={editing}
          onClose={() => setEditing(null)}
          onSaved={() => void cache.invalidateQueries({ queryKey: mailQueryKey })}
        />
      )}
      {testing && (
        <MailTestDialog
          kind="template"
          name={testing.name}
          variantId={testing.id}
          label={mailPurposes[testing.name] + ' · ' + testing.label}
          onClose={() => setTesting(null)}
        />
      )}
    </>
  )
}
