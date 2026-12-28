import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { useSession } from '@/app/session'
import type { RecordData } from '@/api/client'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { DateTimeField } from '@/components/date-time-field'
import { StatCard } from '@/components/statistics-parts'
import { PageActions, PageLayout } from '@/components/page-layout'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import {
  Table,
  TableHeader,
  TableBody,
  TableCell,
  TableRow,
  TableHead,
} from '@/components/ui/table'
import { Refresh, Loading, ErrorBox, Empty, Field, NativeSelect, Pager } from '@/components/common'
import { EditorDialog, OperationFeedback } from '@/components/editor-dialog'
import { confirmAction } from '@/components/confirm-action'
import { useOperation } from '@/hooks/use-operation'
import { useUnsaved } from '@/hooks/use-unsaved'
import { date, text, money, traffic } from '@/domain/format'
import { canonical } from '@/domain/records'
import {
  type SuiteConfig,
  type SuiteLogTab,
  type SuiteLogFilter,
  type RestorePreview,
  type CleanupRange,
  type CleanupPreview,
  suiteGroups,
  suiteField,
  suiteConfig,
  suiteDashboard,
  suiteLogs,
  suiteLogTabs,
  suiteBackup,
  saveSuiteConfig,
  previewSuiteRestore,
  restoreSuiteConfig,
  syncSuiteCommands,
  previewSuiteCleanup,
  applySuiteCleanup,
} from '@/domain/telegram-suite'

const labels: Record<string, string> = {
  id: 'ID',
  dedupe_key: '投递标识',
  channel: '渠道',
  recipient: '收件人',
  kind: '类型',
  status: '状态',
  attempts: '尝试次数',
  reason: '原因',
  action: '操作',
  actor_telegram_id: '操作人 Telegram ID',
  target_user_id: '目标用户',
  meta: '详情',
  created_at: '创建时间',
  updated_at: '更新时间',
  user_id: '用户 ID',
  checkin_date: '签到日期',
  reward_type: '奖励类型',
  reward_amount: '奖励',
  period_type: '周期',
  period_key: '周期标识',
  content: '内容',
  total: '总计',
  queued: '已排队',
  skipped: '已跳过',
  cursor_user_id: '处理游标',
}
const columns: Record<SuiteLogTab, string[]> = {
  delivery: ['dedupe_key', 'channel', 'kind', 'status', 'attempts', 'created_at'],
  audit: ['action', 'actor_telegram_id', 'target_user_id', 'created_at'],
  checkins: ['user_id', 'checkin_date', 'reward_type', 'reward_amount', 'created_at'],
  jackpots: ['period_type', 'period_key', 'user_id', 'reward_type', 'reward_amount', 'created_at'],
  broadcasts: ['id', 'status', 'total', 'queued', 'skipped', 'cursor_user_id', 'created_at'],
  reports: ['period_type', 'period_key', 'created_at'],
}
const statusLabels: Record<string, string> = {
  queued: '待投递',
  sending: '投递中',
  sent: '已发送',
  failed: '失败',
  skipped: '已跳过',
  done: '已完成',
  running: '处理中',
  pending: '待处理',
}
function cell(row: RecordData, key: string) {
  const value = row[key]
  if (key.endsWith('_at')) return date(value)
  if (key === 'status') return statusLabels[String(value)] ?? text(value)
  if (key === 'reward_type')
    return value === 'traffic' ? '流量' : value === 'balance' ? '余额' : text(value)
  if (key === 'reward_amount')
    return row.reward_type === 'traffic'
      ? traffic(value)
      : row.reward_type === 'balance'
        ? money(value, 'cent') + ' 元'
        : text(value)
  return text(value)
}
function Overview() {
  const { api } = useSession()
  const q = useQuery({
    queryKey: ['telegram-suite', 'dashboard'],
    queryFn: ({ signal }) => suiteDashboard(api, signal),
    retry: false,
  })
  return (
    <>
      <PageActions>
        <Refresh busy={q.isFetching} manual onClick={() => void q.refetch()} />
      </PageActions>
      {q.isError ? (
        <ErrorBox error={q.error} retry={() => void q.refetch()} />
      ) : q.isPending ? (
        <Loading />
      ) : (
        q.data && (
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 [&_.metric]:min-w-0 [&_.metric]:p-3 [&_.metric_strong]:mt-2 [&_.metric_strong]:text-xl sm:[&_.metric]:p-4 sm:[&_.metric_strong]:text-2xl">
            {[
              ['绑定用户', q.data.bound_users],
              ['今日签到', q.data.checkins_today],
              [
                '最新报表',
                q.data.latest_report
                  ? `${text(q.data.latest_report.period_type)} ${text(q.data.latest_report.period_key)}`
                  : '—',
              ],
              ['最新广播', q.data.latest_broadcast ? cell(q.data.latest_broadcast, 'status') : '—'],
            ].map(([label, value]) => (
              <StatCard key={String(label)} label={String(label)} value={text(value)} />
            ))}
            <section className="data-panel p-4 sm:col-span-2">
              <h2 className="font-medium">投递状态</h2>
              {q.data.delivery_by_status.length ? (
                <dl className="mt-3 grid grid-cols-2 gap-3">
                  {q.data.delivery_by_status.map((row) => (
                    <div key={row.status} className="flex justify-between gap-2">
                      <dt>{statusLabels[row.status] ?? row.status}</dt>
                      <dd>{row.count}</dd>
                    </div>
                  ))}
                </dl>
              ) : (
                <p className="mt-2 text-muted-foreground text-sm">暂无投递记录</p>
              )}
            </section>
            <section className="data-panel p-4 sm:col-span-2">
              <h2 className="font-medium">最新奖池</h2>
              <p className="mt-2 text-sm">
                {q.data.latest_jackpot
                  ? `${text(q.data.latest_jackpot.period_key)} · ${cell(q.data.latest_jackpot, 'reward_amount')}`
                  : '—'}
              </p>
            </section>
          </div>
        )
      )}
    </>
  )
}
function SuiteConfiguration({
  onDirty,
  onBusy,
}: {
  onDirty: (v: boolean) => void
  onBusy: (v: boolean) => void
}) {
  const { api } = useSession()
  const cache = useQueryClient()
  const q = useQuery({
    queryKey: ['telegram-suite', 'config'],
    queryFn: ({ signal }) => suiteConfig(api, signal),
    retry: false,
    refetchOnWindowFocus: false,
  })
  const [source, setSource] = useState<SuiteConfig | null>(null),
    [draft, setDraft] = useState<RecordData>({}),
    [restoring, setRestoring] = useState(false)
  const operation = useOperation()
  const dirty = Object.keys(draft).length > 0
  useUnsaved(dirty && !restoring, operation.busy)
  useEffect(() => {
    onDirty(dirty)
    return () => onDirty(false)
  }, [dirty, onDirty])
  useEffect(() => {
    onBusy(operation.busy)
    return () => onBusy(false)
  }, [operation.busy, onBusy])
  useEffect(() => {
    if (q.data && !dirty && !operation.busy && !restoring) setSource(q.data)
  }, [q.data, dirty, operation.busy, restoring])
  async function reload() {
    if (
      dirty &&
      !(await confirmAction({
        title: '重新加载？',
        description: '未保存的更改将丢失。',
        confirmLabel: '重新加载',
      }))
    )
      return
    const fresh = await q.refetch()
    if (fresh.data && !fresh.isError) {
      setSource(fresh.data)
      setDraft({})
      operation.reset()
    }
  }
  if (q.isError && !source) return <ErrorBox error={q.error} retry={() => void reload()} />
  if (!source) return <Loading />
  const current = (key: string) => (Object.hasOwn(draft, key) ? draft[key] : source.values[key])
  async function save() {
    if (!source || !dirty) return
    await operation.run(
      async () => {
        await cache.cancelQueries({ queryKey: ['telegram-suite', 'config'] })
        return saveSuiteConfig(api, source, draft)
      },
      (saved) => {
        cache.setQueryData(['telegram-suite', 'config'], saved)
        setSource(saved)
        setDraft({})
        toast.success('配置已保存')
      },
    )
  }
  async function backup() {
    if (!source) return
    await operation.run(
      () => suiteBackup(api, source),
      (data) => {
        const url = URL.createObjectURL(
          new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }),
        )
        const link = document.createElement('a')
        link.href = url
        link.download = 'telegram_suite_config.json'
        link.click()
        setTimeout(() => URL.revokeObjectURL(url), 1000)
      },
    )
  }
  return (
    <>
      <PageActions>
        <Button
          type="button"
          variant="outline"
          onClick={() => void backup()}
          disabled={operation.busy || operation.reviewRequired}
        >
          备份配置
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={async () => {
            await cache.cancelQueries({ queryKey: ['telegram-suite', 'config'] })
            setRestoring(true)
          }}
          disabled={dirty || operation.busy || operation.reviewRequired}
        >
          恢复配置
        </Button>
        <Refresh busy={q.isFetching || operation.busy} manual onClick={() => void reload()} />
      </PageActions>
      {q.isError && <ErrorBox error={q.error} retry={() => void reload()} />}
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
        className="settings-panel"
      >
        {suiteGroups.map(([title, keys]) => (
          <section key={title} className="settings-section">
            <div className="settings-section-heading">
              <h2 className="text-sm font-semibold">{title}</h2>
            </div>
            <div className="settings-fields">
              {keys.map((key) => {
                const item = source.items.find((item) => item.key === key)!
                const spec = suiteField(item)
                return (
                  <div key={key} className={spec.kind === 'textarea' ? 'col-span-full' : undefined}>
                    <Field
                      spec={{
                        ...spec,
                        disabled:
                          operation.busy ||
                          operation.reviewRequired ||
                          (key === 'ticket_image_hosts' &&
                            current('ticket_image_hosts_enabled') !== true),
                      }}
                      value={current(key)}
                      onChange={(value) =>
                        setDraft((prev) => {
                          const next = { ...prev }
                          if (canonical(value) === canonical(source.values[key])) delete next[key]
                          else next[key] = value
                          return next
                        })
                      }
                    />
                  </div>
                )
              })}
            </div>
          </section>
        ))}
        <OperationFeedback operation={operation} />
        <div className="sticky-save flex justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={!dirty || operation.busy || operation.reviewRequired}
            onClick={() => setDraft({})}
          >
            取消更改
          </Button>
          <Button
            type="submit"
            disabled={!dirty || operation.busy || operation.reviewRequired || q.isError}
          >
            保存配置
          </Button>
        </div>
      </form>
      {restoring && (
        <RestoreDialog
          source={source}
          onClose={() => setRestoring(false)}
          onSaved={(saved) => {
            cache.setQueryData(['telegram-suite', 'config'], saved)
            setSource(saved)
            setRestoring(false)
          }}
        />
      )}
    </>
  )
}
function RestoreDialog({
  source,
  onClose,
  onSaved,
}: {
  source: SuiteConfig
  onClose: () => void
  onSaved: (saved: SuiteConfig) => void
}) {
  const { api } = useSession(),
    operation = useOperation()
  const [raw, setRaw] = useState(''),
    [preview, setPreview] = useState<RestorePreview | null>(null)
  async function submit() {
    if (!preview) {
      await operation.run(() => previewSuiteRestore(api, source, raw), setPreview)
      return
    }
    if (!preview.changes.length) return
    if (
      !(await confirmAction({
        title: '恢复套件配置？',
        description: '将按预览更新现有配置，可能改变通知、签到奖励和广播行为。',
        confirmLabel: '确认恢复',
        destructive: true,
      }))
    )
      return
    await operation.run(
      () => restoreSuiteConfig(api, preview),
      (saved) => {
        toast.success('配置已恢复')
        onSaved(saved)
      },
    )
  }
  return (
    <EditorDialog
      title="恢复 Telegram 套件配置"
      description="先预览变更，再确认恢复。"
      dirty={!!raw.trim()}
      busy={operation.busy}
      blocked={operation.reviewRequired || preview?.changes.length === 0}
      onClose={onClose}
      onSave={() => void submit()}
      saveLabel={preview ? '确认恢复' : '预览变更'}
      size="wide"
      stableLayout
    >
      <label className="field">
        备份 JSON
        <Textarea
          rows={8}
          value={raw}
          disabled={operation.reviewRequired}
          onChange={(e) => {
            setRaw(e.target.value)
            setPreview(null)
            operation.reset()
          }}
        />
      </label>
      {preview && (
        <div className="mt-3 rounded border p-3 text-sm">
          {preview.changes.length ? (
            <ul className="space-y-1 break-all">
              {preview.changes.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          ) : (
            '配置无变化'
          )}
        </div>
      )}
      <OperationFeedback operation={operation} />
    </EditorDialog>
  )
}
function LogPanel({ tab }: { tab: SuiteLogTab }) {
  const { api } = useSession(),
    [page, setPage] = useState(1),
    [size, setSize] = useState(20),
    [draft, setDraft] = useState<SuiteLogFilter>({}),
    [filter, setFilter] = useState<SuiteLogFilter>({}),
    [detail, setDetail] = useState<RecordData | null>(null),
    [cleanup, setCleanup] = useState(false)
  const q = useQuery({
    queryKey: ['telegram-suite', tab, page, size, filter],
    queryFn: ({ signal }) => suiteLogs(api, tab, page, size, filter, signal),
    retry: false,
  })
  useEffect(() => {
    if (q.data && page > Math.max(1, Math.ceil(q.data.total / size)))
      setPage(Math.max(1, Math.ceil(q.data.total / size)))
  }, [q.data, page, size])
  const filters =
    tab === 'delivery'
      ? (['status', 'kind'] as const)
      : tab === 'audit'
        ? (['action', 'user_id'] as const)
        : tab === 'checkins'
          ? (['user_id'] as const)
          : []
  const filterLabels = { status: '状态', kind: '类型', action: '操作类型', user_id: '用户 ID' }
  return (
    <section className="data-panel">
      <PageActions>
        <Button
          type="button"
          variant="outline"
          onClick={() => setCleanup(true)}
          disabled={q.isPending || q.isError}
        >
          清理记录
        </Button>
        <Refresh
          busy={q.isFetching}
          manual
          onClick={() => {
            setDetail(null)
            void q.refetch()
          }}
        />
      </PageActions>
      {filters.length > 0 && (
        <form
          className="toolbar"
          onSubmit={(e) => {
            e.preventDefault()
            setPage(1)
            setFilter({ ...draft })
            setDetail(null)
          }}
        >
          {filters.map((key) => (
            <Input
              key={key}
              className="max-w-48 max-sm:max-w-full"
              aria-label={filterLabels[key]}
              placeholder={filterLabels[key]}
              value={draft[key] ?? ''}
              onChange={(e) => setDraft((prev) => ({ ...prev, [key]: e.target.value }))}
            />
          ))}
          <Button type="submit" variant="outline">
            查询
          </Button>
        </form>
      )}
      {q.isError ? (
        <ErrorBox error={q.error} retry={() => void q.refetch()} />
      ) : q.isPending ? (
        <Loading />
      ) : (
        q.data && (
          <>
            {q.data.list.length ? (
              <Table
                columns={[
                  ...columns[tab].map((key) =>
                    key === 'status'
                      ? ('status' as const)
                      : [
                            'id',
                            'attempts',
                            'total',
                            'queued',
                            'skipped',
                            'reward_amount',
                            'user_id',
                            'cursor_user_id',
                          ].includes(key)
                        ? ('number' as const)
                        : ('text' as const),
                  ),
                  'actions',
                ]}
              >
                <TableHeader>
                  <TableRow>
                    {columns[tab].map((key) => (
                      <TableHead key={key}>{labels[key]}</TableHead>
                    ))}
                    <TableHead>操作</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {q.data.list.map((row) => (
                    <TableRow key={String(row.id)}>
                      {columns[tab].map((key) => (
                        <TableCell key={key} className="max-w-72 truncate">
                          {cell(row, key)}
                        </TableCell>
                      ))}
                      <TableCell>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => setDetail(row)}
                        >
                          详情
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : (
              <Empty filtered={Object.values(filter).some(Boolean)} />
            )}
            <Pager
              page={page}
              size={size}
              total={q.data.total}
              onPage={setPage}
              onSize={(n) => {
                setSize(n)
                setPage(1)
              }}
            />
          </>
        )
      )}
      {detail && (
        <EditorDialog
          title={suiteLogTabs[tab] + '详情'}
          description={'ID ' + text(detail.id)}
          dirty={false}
          busy={false}
          onClose={() => setDetail(null)}
          size="wide"
          stableLayout
        >
          <dl className="grid gap-3 sm:grid-cols-2">
            {Object.entries(detail).map(([key, value]) => (
              <div
                key={key}
                className={
                  key === 'content' || key === 'meta' || key === 'reason'
                    ? 'col-span-full'
                    : undefined
                }
              >
                <dt className="text-muted-foreground text-sm">{labels[key] ?? key}</dt>
                <dd className="break-all whitespace-pre-wrap text-sm">
                  {typeof value === 'object' && value !== null
                    ? JSON.stringify(value, null, 2)
                    : cell(detail, key)}
                </dd>
              </div>
            ))}
          </dl>
        </EditorDialog>
      )}
      {cleanup && (
        <CleanupDialog
          tab={tab}
          onClose={() => setCleanup(false)}
          onDeleted={() => {
            setCleanup(false)
            setPage(1)
            void q.refetch()
          }}
        />
      )}
    </section>
  )
}
function CleanupDialog({
  tab,
  onClose,
  onDeleted,
}: {
  tab: SuiteLogTab
  onClose: () => void
  onDeleted: () => void
}) {
  const { api } = useSession(),
    operation = useOperation()
  const [range, setRange] = useState<CleanupRange | 'custom'>('30d'),
    [before, setBefore] = useState(''),
    [preview, setPreview] = useState<CleanupPreview | null>(null)
  async function submit() {
    if (preview) {
      if (
        !(await confirmAction({
          title: '确认清理' + suiteLogTabs[tab] + '记录？',
          description: `将永久删除预览中的 ${preview.matched} 条记录，无法撤销。${tab === 'checkins' || tab === 'jackpots' ? ' 删除近期发奖记录还可能影响重复领奖校验。' : ''}`,
          confirmLabel: '确认删除',
          destructive: true,
        }))
      )
        return
      await operation.run(
        () => applySuiteCleanup(api, preview),
        (deleted) => {
          toast.success(`已删除 ${deleted} 条记录`)
          onDeleted()
        },
      )
      return
    }
    await operation.run(
      () =>
        previewSuiteCleanup(
          api,
          tab,
          range === 'custom' ? 'all' : range,
          range === 'custom' ? new Date(before).toISOString() : null,
        ),
      setPreview,
    )
  }
  return (
    <EditorDialog
      title={'清理' + suiteLogTabs[tab] + '记录'}
      description="先预览匹配数量，再确认永久删除。"
      dirty
      busy={operation.busy}
      blocked={
        operation.reviewRequired || (range === 'custom' && !before) || preview?.matched === 0
      }
      onClose={onClose}
      onSave={() => void submit()}
      saveLabel={preview ? '确认清理' : '预览'}
      size="compact"
      stableLayout
    >
      <div className="field">
        <span>保留范围</span>
        <NativeSelect
          label="保留范围"
          disabled={operation.reviewRequired}
          value={range}
          options={[
            ['7d', '保留最近 7 天'],
            ['30d', '保留最近 30 天'],
            ['90d', '保留最近 90 天'],
            ['all', '全部删除'],
            ['custom', '指定时间之前'],
          ]}
          onChange={(v) => {
            setRange(v as CleanupRange | 'custom')
            setPreview(null)
            operation.reset()
          }}
        />
      </div>
      {range === 'custom' && (
        <div className="field mt-3">
          <label htmlFor="suite-cleanup-before">清理时间</label>
          <DateTimeField
            id="suite-cleanup-before"
            label="清理时间"
            disabled={operation.busy || operation.reviewRequired}
            value={before}
            onChange={(value) => {
              setBefore(value)
              setPreview(null)
              operation.reset()
            }}
          />
        </div>
      )}
      {preview && <p className="mt-3">匹配 {preview.matched} 条记录</p>}
      <OperationFeedback operation={operation} />
    </EditorDialog>
  )
}
export function TelegramSuite() {
  const { api } = useSession(),
    operation = useOperation()
  const [tab, setTab] = useState('overview'),
    [dirty, setDirty] = useState(false),
    [configBusy, setConfigBusy] = useState(false)
  async function switchTab(next: string) {
    if (configBusy || operation.busy) return
    if (
      dirty &&
      !(await confirmAction({
        title: '切换页面？',
        description: '当前配置草稿尚未保存。',
        confirmLabel: '放弃更改',
        destructive: true,
      }))
    )
      return
    setTab(next)
  }
  async function sync() {
    if (
      !(await confirmAction({
        title: '同步 Bot 命令？',
        description: '将更新已配置机器人公开命令列表，不会群发通知。',
        confirmLabel: '同步命令',
      }))
    )
      return
    await operation.run(
      () => syncSuiteCommands(api),
      () => {
        toast.success('命令已同步')
      },
    )
  }
  return (
    <PageLayout title="Telegram 套件" description="">
      <PageActions>
        <Button
          type="button"
          variant="outline"
          disabled={operation.busy || operation.reviewRequired || dirty || configBusy}
          onClick={() => void sync()}
        >
          同步命令
        </Button>
      </PageActions>
      <OperationFeedback operation={operation} />
      <Tabs value={tab} onValueChange={(next) => void switchTab(next)} className="gap-4">
        <TabsList className="settings-tabs" aria-label="Telegram 套件分类">
          <TabsTrigger value="overview">概览</TabsTrigger>
          <TabsTrigger value="config">配置</TabsTrigger>
          {Object.entries(suiteLogTabs).map(([key, label]) => (
            <TabsTrigger key={key} value={key}>
              {label}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="overview" className="space-y-3">
          <Overview />
        </TabsContent>
        <TabsContent value="config" className="space-y-3">
          <SuiteConfiguration onDirty={setDirty} onBusy={setConfigBusy} />
        </TabsContent>
        {Object.keys(suiteLogTabs).map((key) => (
          <TabsContent key={key} value={key}>
            <LogPanel tab={key as SuiteLogTab} />
          </TabsContent>
        ))}
      </Tabs>
    </PageLayout>
  )
}
