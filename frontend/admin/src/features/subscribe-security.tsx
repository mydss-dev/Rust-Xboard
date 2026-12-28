import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { useSession } from '@/app/session'
import type { RecordData } from '@/api/client'
import { PageLayout } from '@/components/page-layout'
import { Empty, ErrorBox, Loading, NativeSelect, Pager, SearchBox } from '@/components/common'
import { DateTimeField } from '@/components/date-time-field'
import { StatCard } from '@/components/statistics-parts'
import { ToolbarFilters } from '@/components/toolbar-filters'
import { confirmAction } from '@/components/confirm-action'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { date, text } from '@/domain/format'
import { settingsPairedSwitches } from '@/domain/settings-layout'
import {
  dashboardLabels,
  securityDashboard,
  securityList,
  securityIpDetail,
  securityConfig,
  saveSecurityConfig,
  validateSecurityConfig,
  setGuardBan,
  cancelRiskBurn,
  cleanSecurityLogs,
  configGroups,
  type SecurityArea,
  type SecurityTab,
} from '@/domain/subscribe-security'

const titles: Record<SecurityTab, string> = {
  logs: '拉取日志',
  'user-stats': '可疑用户',
  abuse: '违规记录',
  events: '风控事件',
  burns: '阅后即焚',
}
const decisionLabels: Record<string, string> = { allow: '放行', deny: '拦截', failed: '失败' }
const reasonLabels: Record<string, string> = {
  ua_blacklist: 'UA 黑名单',
  ip_limit: 'IP 超限',
  rate_limit: '频率超限',
  unknown_ip: '未知 IP',
  evaluation_error: '评估失败',
  subscription_failed: '订阅失败',
}
const statusLabels: Record<string, string> = {
  pending: '待轮换',
  rotated: '已轮换',
  cancelled: '已取消',
}
const actionLabels: Record<string, string> = {
  auto_ban: '自动封禁',
  reset_only: '重置凭据',
  alert_only: '仅告警',
}
const fields: Record<SecurityTab, [string, string][]> = {
  logs: [
    ['created_at', '时间'],
    ['email', '用户'],
    ['ip', 'IP'],
    ['ip_region', '地区'],
    ['client', '客户端'],
    ['success', '结果'],
    ['failure_reason', '失败原因'],
  ],
  'user-stats': [
    ['email', '用户'],
    ['unique_ips', '独立 IP'],
    ['total_pulls', '拉取次数'],
    ['last_pull', '最近拉取'],
    ['user_banned', '账号状态'],
  ],
  abuse: [
    ['created_at', '时间'],
    ['email', '用户'],
    ['unique_ip_count', '独立 IP'],
    ['action_taken', '处理方式'],
    ['user_banned', '账号状态'],
  ],
  events: [
    ['created_at', '时间'],
    ['email', '用户'],
    ['ip', 'IP'],
    ['ip_region', '地区'],
    ['decision', '判定'],
    ['reason', '原因'],
    ['response_status', 'HTTP 状态'],
    ['blocked_until', '拦截截止'],
  ],
  burns: [
    ['email', '用户'],
    ['status', '状态'],
    ['first_success_at', '首次拉取'],
    ['expires_at', '计划轮换'],
    ['rotated_at', '完成时间'],
    ['cancelled_at', '取消时间'],
  ],
}
function display(row: RecordData, key: string): ReactNode {
  const v = row[key]
  if (key === 'email')
    return (
      <>
        {text(v)}
        {row.user_id != null && (
          <div className="text-xs text-muted-foreground">#{text(row.user_id)}</div>
        )}
      </>
    )
  if (key.endsWith('_at') || key === 'last_pull' || key === 'blocked_until') return date(v)
  if (key === 'success')
    return <Badge variant={v ? 'secondary' : 'destructive'}>{v ? '成功' : '失败'}</Badge>
  if (key === 'user_banned')
    return <Badge variant={v ? 'destructive' : 'secondary'}>{v ? '已封禁' : '未封禁'}</Badge>
  if (key === 'decision')
    return (
      <Badge variant={v === 'allow' ? 'secondary' : 'destructive'}>
        {decisionLabels[text(v)] ?? text(v)}
      </Badge>
    )
  if (key === 'status') return <Badge variant="outline">{statusLabels[text(v)] ?? text(v)}</Badge>
  if (key === 'reason') return reasonLabels[text(v)] ?? text(v)
  if (key === 'action_taken') return actionLabels[text(v)] ?? text(v)
  return text(v)
}
function useSecurityAction(area: SecurityArea) {
  const cache = useQueryClient()
  const locked = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  async function run(
    title: string,
    description: string,
    mutate: () => Promise<string>,
    destructive = false,
  ) {
    if (locked.current) return false
    locked.current = true
    setBusy(true)
    let attempted = false
    try {
      if (!(await confirmAction({ title, description, confirmLabel: title, destructive })))
        return false
      setError(null)
      attempted = true
      const message = await mutate()
      toast.success(message)
      return true
    } catch (e) {
      setError(e)
      return false
    } finally {
      if (attempted) await cache.invalidateQueries({ queryKey: ['subscription-security', area] })
      locked.current = false
      setBusy(false)
    }
  }
  return { busy, error, run }
}
export function SubscribeGuard() {
  return <SecurityPage area="guard" />
}
export function SubscribeRisk() {
  return <SecurityPage area="risk" />
}
function SecurityPage({ area }: { area: SecurityArea }) {
  const { api } = useSession()
  const tabs: SecurityTab[] =
    area === 'guard' ? ['logs', 'user-stats', 'abuse'] : ['events', 'burns']
  const [tab, setTab] = useState<string>(tabs[0])
  const q = useQuery({
    queryKey: ['subscription-security', area, 'dashboard'],
    queryFn: ({ signal }) => securityDashboard(api, area, signal),
  })
  return (
    <PageLayout title={area === 'guard' ? '订阅防共享' : '订阅风控'} description="">
      <div className="mb-4">
        {q.isError ? (
          <ErrorBox error={q.error} retry={() => void q.refetch()} />
        ) : (
          <div
            aria-busy={q.isPending}
            aria-label="订阅统计"
            className={
              'parity-metric-grid grid grid-cols-2 gap-3 lg:gap-4 ' +
              (area === 'guard' ? 'lg:grid-cols-3 xl:grid-cols-5' : 'lg:grid-cols-4')
            }
          >
            {Object.entries(dashboardLabels[area]).map(([key, label]) => (
              <StatCard key={key} label={label} value={q.isPending ? '—' : text(q.data[key])} />
            ))}
          </div>
        )}
      </div>
      <Tabs value={tab} onValueChange={setTab} className="gap-4">
        <TabsList
          className="settings-tabs"
          aria-label={area === 'guard' ? '防共享分类' : '风控分类'}
        >
          {tabs.map((t) => (
            <TabsTrigger key={t} value={t}>
              {titles[t]}
            </TabsTrigger>
          ))}
          <TabsTrigger value="config">配置</TabsTrigger>
        </TabsList>
        {tabs.map((t) => (
          <TabsContent key={t} value={t}>
            {tab === t && <SecurityList area={area} tab={t} />}
          </TabsContent>
        ))}
        <TabsContent value="config">
          {tab === 'config' && <SecurityConfig area={area} />}
        </TabsContent>
      </Tabs>
    </PageLayout>
  )
}
function SecurityList({ area, tab }: { area: SecurityArea; tab: SecurityTab }) {
  const { api } = useSession()
  const [page, setPage] = useState(1)
  const [size, setSize] = useState(20)
  const [keyword, setKeyword] = useState('')
  const [outcome, setOutcome] = useState('')
  const [reason, setReason] = useState('')
  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')
  const [hours, setHours] = useState('24')
  const [minIps, setMinIps] = useState('2')
  const [days, setDays] = useState('30')
  const [detail, setDetail] = useState<RecordData | null>(null)
  const action = useSecurityAction(area)
  const query: RecordData = { current: page, page_size: size }
  if (tab !== 'user-stats' && keyword.trim()) query.keyword = keyword.trim()
  if (tab === 'logs' && outcome) query.success = outcome === 'success'
  if (tab === 'events') {
    if (outcome) query.decision = outcome
    if (reason) query.reason = reason
  }
  if (tab === 'burns' && outcome) query.status = outcome
  if (tab === 'logs' || tab === 'events') {
    if (start) query.start_ts = Math.floor(new Date(start + 'T00:00:00').getTime() / 1000)
    if (end) query.end_ts = Math.floor(new Date(end + 'T23:59:59').getTime() / 1000)
  }
  if (tab === 'user-stats') {
    query.hours = Number(hours)
    query.min_ips = Number(minIps)
  }
  const valid =
    (!start || !end || start <= end) &&
    (tab !== 'user-stats' ||
      [Number(hours), Number(minIps)].every((n) => Number.isSafeInteger(n) && n >= 1))
  const q = useQuery({
    queryKey: ['subscription-security', area, tab, query],
    queryFn: ({ signal }) => securityList(api, area, tab, query, signal),
    enabled: valid,
  })
  useEffect(() => {
    if (q.data && page > Math.max(1, Math.ceil(q.data.total / size)))
      setPage(Math.max(1, Math.ceil(q.data.total / size)))
  }, [q.data, page, size])
  function change(setter: (v: string) => void, v: string) {
    setter(v)
    setPage(1)
  }
  const options: [string, string][] =
    tab === 'logs'
      ? [
          ['success', '成功'],
          ['failure', '失败'],
        ]
      : tab === 'events'
        ? Object.entries(decisionLabels)
        : Object.entries(statusLabels)
  async function clean() {
    const daysNumber = Number(days)
    await action.run(
      '清理记录',
      '永久删除 ' + daysNumber + ' 天前的' + titles[tab] + '，无法恢复。',
      async () => '已删除 ' + (await cleanSecurityLogs(api, area, daysNumber)) + ' 条记录',
      true,
    )
  }
  async function ban(row: RecordData) {
    const banning = !row.user_banned
    await action.run(
      banning ? '封禁用户' : '解除封禁',
      '用户 ' +
        text(row.email) +
        (banning
          ? '：将封禁整个账号并重置订阅凭据。'
          : '：解除账号封禁，并清除该用户防共享违规记录。旧凭据不会恢复。'),
      async () => {
        await setGuardBan(api, Number(row.user_id), banning)
        return banning ? '用户已封禁并重置凭据' : '用户已解除封禁'
      },
      banning,
    )
  }
  async function cancel(row: RecordData) {
    await action.run(
      '取消轮换',
      '用户 ' + text(row.email) + '：取消当前待执行的凭据轮换，不会更改现有凭据。',
      async () => {
        await cancelRiskBurn(api, row)
        return '已取消轮换'
      },
    )
  }
  return (
    <section className="data-panel">
      <div className="toolbar">
        {tab !== 'user-stats' && (
          <SearchBox
            aria-label="关键词"
            placeholder={tab === 'logs' || tab === 'events' ? '搜索邮箱或 IP' : '搜索邮箱'}
            value={keyword}
            onChange={(v) => change(setKeyword, v)}
          />
        )}
        {['logs', 'events', 'burns'].includes(tab) && (
          <ToolbarFilters active={[outcome, reason, start, end].filter(Boolean).length}>
            <NativeSelect
              label="状态"
              options={([['', '全部状态']] as [string, string][]).concat(options)}
              value={outcome}
              onChange={(v) => change(setOutcome, v)}
            />
            {tab === 'events' && (
              <NativeSelect
                label="风控原因"
                options={([['', '全部原因']] as [string, string][]).concat(
                  Object.entries(reasonLabels),
                )}
                value={reason}
                onChange={(v) => change(setReason, v)}
              />
            )}
            {(tab === 'logs' || tab === 'events') && (
              <>
                <div className="w-36 min-w-0 max-sm:w-full">
                  <DateTimeField
                    dateOnly
                    label="开始日期"
                    emptyLabel="开始日期"
                    value={start}
                    onChange={(v) => change(setStart, v)}
                  />
                </div>
                <div className="w-36 min-w-0 max-sm:w-full">
                  <DateTimeField
                    dateOnly
                    label="结束日期"
                    emptyLabel="结束日期"
                    value={end}
                    onChange={(v) => change(setEnd, v)}
                  />
                </div>
              </>
            )}
          </ToolbarFilters>
        )}
        {(tab === 'logs' || tab === 'events') && (
          <div className="flex min-w-0 items-center gap-2 sm:ml-auto max-sm:col-span-full max-sm:justify-end">
            <Label
              className="shrink-0 whitespace-nowrap text-muted-foreground"
              htmlFor={tab + '-days'}
            >
              保留天数
            </Label>
            <div className="w-20 shrink-0">
              <Input
                id={tab + '-days'}
                type="number"
                min={1}
                value={days}
                onChange={(e) => setDays(e.target.value)}
              />
            </div>
            <Button
              variant="outline"
              className="shrink-0"
              disabled={
                action.busy ||
                !Number.isSafeInteger(Number(days)) ||
                Number(days) < 1 ||
                Number(days) > Math.floor(Date.now() / 86400000)
              }
              onClick={() => void clean()}
            >
              清理记录
            </Button>
          </div>
        )}
        {tab === 'user-stats' && (
          <>
            <div className="field w-40 max-sm:w-full">
              <Label htmlFor="stats-hours">统计窗口（小时）</Label>
              <Input
                id="stats-hours"
                type="number"
                min={1}
                value={hours}
                onChange={(e) => change(setHours, e.target.value)}
              />
            </div>
            <div className="field w-40 max-sm:w-full">
              <Label htmlFor="stats-ip">最少独立 IP</Label>
              <Input
                id="stats-ip"
                type="number"
                min={1}
                value={minIps}
                onChange={(e) => change(setMinIps, e.target.value)}
              />
            </div>
          </>
        )}
      </div>
      {action.error != null && <ErrorBox error={action.error} />}
      {!valid ? (
        <ErrorBox error={new Error('请核对日期范围或统计参数')} />
      ) : q.isPending ? (
        <Loading />
      ) : q.isError ? (
        <ErrorBox error={q.error} retry={() => void q.refetch()} />
      ) : !q.data.data.length ? (
        <Empty filtered={Boolean(keyword || outcome || reason || start || end)} />
      ) : (
        <Table columns={[...fields[tab].map(() => 'text' as const), 'actions']}>
          <TableHeader>
            <TableRow>
              {fields[tab].map(([key, label]) => (
                <TableHead key={key}>{label}</TableHead>
              ))}
              <TableHead>操作</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {q.data.data.map((row) => (
              <TableRow key={String(row.id ?? row.user_id)}>
                {fields[tab].map(([key]) => (
                  <TableCell key={key} className="max-w-xs whitespace-normal break-words">
                    {display(row, key)}
                  </TableCell>
                ))}
                <TableCell>
                  <div className="flex gap-2">
                    <Button size="sm" variant="outline" onClick={() => setDetail(row)}>
                      详情
                    </Button>
                    {area === 'guard' && row.user_id != null && row.email != null && (
                      <Button
                        size="sm"
                        variant="outline"
                        className={row.user_banned ? '' : 'text-destructive'}
                        disabled={action.busy || q.isFetching}
                        onClick={() => void ban(row)}
                      >
                        {row.user_banned ? '解除封禁' : '封禁'}
                      </Button>
                    )}
                    {tab === 'burns' && row.status === 'pending' && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={action.busy || q.isFetching}
                        onClick={() => void cancel(row)}
                      >
                        取消轮换
                      </Button>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {q.data && valid && !q.isError && (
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
      )}
      {detail && (
        <SecurityDetail
          area={area}
          tab={tab}
          row={detail}
          hours={Number(hours)}
          close={() => setDetail(null)}
        />
      )}
    </section>
  )
}
function SecurityDetail({
  area,
  tab,
  row,
  hours,
  close,
}: {
  area: SecurityArea
  tab: SecurityTab
  row: RecordData
  hours: number
  close: () => void
}) {
  const { api } = useSession()
  const q = useQuery({
    queryKey: ['subscription-security', area, 'user-ip-detail', row.user_id, hours],
    queryFn: ({ signal }) => securityIpDetail(api, Number(row.user_id), hours, signal),
    enabled: area === 'guard' && row.user_id != null,
  })
  const extra: [string, string][] =
    tab === 'logs'
      ? [
          ['user_agent', 'User-Agent'],
          ['token_prefix', '订阅凭据前缀'],
        ]
      : tab === 'events'
        ? [['user_agent', 'User-Agent']]
        : []
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close()
      }}
    >
      <DialogContent className="max-w-2xl" animate={false}>
        <DialogHeader>
          <DialogTitle>{titles[tab]}详情</DialogTitle>
          <DialogDescription>{text(row.email)}</DialogDescription>
        </DialogHeader>
        <dl className="grid grid-cols-[minmax(6rem,auto)_1fr] gap-2 text-sm">
          {[...fields[tab], ...extra].map(([key, label]) => (
            <div key={key} className="contents">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="min-w-0 break-all">{display(row, key)}</dd>
            </div>
          ))}
        </dl>
        {tab === 'abuse' && (
          <div className="space-y-2">
            <h3 className="font-medium">触发记录 IP</h3>
            <pre className="whitespace-pre-wrap break-all text-xs">
              {JSON.stringify(row.ip_list, null, 2)}
            </pre>
            {row.details != null && (
              <pre className="whitespace-pre-wrap break-all text-xs">
                {JSON.stringify(row.details, null, 2)}
              </pre>
            )}
          </div>
        )}
        {area === 'guard' && row.user_id != null && (
          <>
            <h3 className="font-medium">最近 {hours} 小时 IP 明细</h3>
            {q.isPending ? (
              <Loading />
            ) : q.isError ? (
              <ErrorBox error={q.error} retry={() => void q.refetch()} />
            ) : (
              <>
                <p className="text-sm">
                  独立 IP：{text(q.data.unique_ips)} · 拉取次数：{text(q.data.total_pulls)}
                </p>
                <Table columns={['text', 'text', 'metric', 'text']}>
                  <TableHeader>
                    <TableRow>
                      {['IP', '地区', '次数', '最近拉取'].map((v) => (
                        <TableHead key={v}>{v}</TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {q.data.ips.map((ip) => (
                      <TableRow key={String(ip.ip)}>
                        <TableCell>{text(ip.ip)}</TableCell>
                        <TableCell>{text(ip.region)}</TableCell>
                        <TableCell>{text(ip.pull_count)}</TableCell>
                        <TableCell>{date(ip.last_pull)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
function SecurityConfig({ area }: { area: SecurityArea }) {
  const { api } = useSession()
  const q = useQuery({
    queryKey: ['subscription-security', area, 'config'],
    queryFn: ({ signal }) => securityConfig(api, area, signal),
  })
  const [draft, setDraft] = useState<RecordData | null>(null)
  const [validation, setValidation] = useState<unknown>(null)
  const action = useSecurityAction(area)
  if (q.isPending) return <Loading />
  if (q.isError) return <ErrorBox error={q.error} retry={() => void q.refetch()} />
  const values = draft ?? q.data
  function change(key: string, value: unknown) {
    setDraft({ ...values, [key]: value })
    setValidation(null)
  }
  async function save() {
    let payload: RecordData
    try {
      payload = validateSecurityConfig(
        area,
        Object.fromEntries(
          Object.entries(values).map(([k, v]) => [
            k,
            configGroups[area].some((g) => g.fields.some((f) => f.key === k && f.type === 'number'))
              ? String(v).trim() === ''
                ? NaN
                : Number(v)
              : v,
          ]),
        ),
      )
    } catch (e) {
      setValidation(e)
      return
    }
    const ok = await action.run(
      '保存配置',
      '配置将在后续订阅拉取时生效。请核对阈值、适用范围及是否会拦截、封禁或轮换凭据。',
      async () => {
        await saveSecurityConfig(api, area, payload)
        return '配置已保存'
      },
    )
    if (ok) setDraft(null)
  }
  return (
    <section className="settings-panel">
      {configGroups[area].map((group) => {
        const paired = settingsPairedSwitches(
          group.fields.map((f) => ({
            key: f.key,
            fullWidth: f.type === 'textarea',
            toggle: f.type === 'boolean',
          })),
        )
        return (
          <section key={group.title} className="settings-section">
            <div className="settings-section-heading">
              <h2 className="text-sm font-semibold">{group.title}</h2>
            </div>
            <div className="settings-fields">
              {group.fields.map((f) => (
                <div
                  key={f.key}
                  className={
                    f.type === 'textarea'
                      ? 'field col-span-full'
                      : paired.has(f.key)
                        ? 'field settings-paired-switch'
                        : 'field'
                  }
                >
                  {f.type === 'boolean' ? (
                    <div className="field-switch w-full">
                      <Label htmlFor={f.key}>{f.label}</Label>
                      <Switch
                        id={f.key}
                        checked={values[f.key] === true}
                        disabled={action.busy}
                        onCheckedChange={(v) => change(f.key, v)}
                      />
                    </div>
                  ) : (
                    <>
                      <Label htmlFor={f.key}>{f.label}</Label>
                      {f.type === 'select' ? (
                        <select
                          id={f.key}
                          className="native-select w-full"
                          value={String(values[f.key])}
                          disabled={action.busy}
                          onChange={(e) => change(f.key, e.target.value)}
                        >
                          {f.options?.map(([k, v]) => (
                            <option key={k} value={k}>
                              {v}
                            </option>
                          ))}
                        </select>
                      ) : f.type === 'textarea' ? (
                        <Textarea
                          id={f.key}
                          rows={4}
                          value={String(values[f.key])}
                          placeholder={f.placeholder}
                          disabled={action.busy}
                          onChange={(e) => change(f.key, e.target.value)}
                        />
                      ) : (
                        <Input
                          id={f.key}
                          type={f.type}
                          min={f.min}
                          max={f.max}
                          value={String(values[f.key])}
                          disabled={action.busy}
                          onChange={(e) => change(f.key, e.target.value)}
                        />
                      )}
                    </>
                  )}
                </div>
              ))}
            </div>
          </section>
        )
      })}
      {validation != null && <ErrorBox error={validation} />}
      {action.error != null && <ErrorBox error={action.error} />}
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <Button
          variant="outline"
          disabled={!draft || action.busy}
          onClick={() => {
            setDraft(null)
            setValidation(null)
          }}
        >
          取消修改
        </Button>
        <Button disabled={!draft || action.busy || q.isFetching} onClick={() => void save()}>
          保存配置
        </Button>
      </div>
    </section>
  )
}
