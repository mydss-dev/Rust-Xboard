import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { useSession } from '@/app/session'
import {
  bans,
  banIp,
  unbanIp,
  ipPolicy,
  saveIpPolicy,
  policyNumbers,
  type BanEntry,
  type Policy,
} from '@/domain/ip-ban'
import { type RecordData } from '@/api/client'
import { canonical } from '@/domain/records'
import { date } from '@/domain/format'
import { useOperation } from '@/hooks/use-operation'
import { OperationFeedback } from '@/components/editor-dialog'
import { confirmAction } from '@/components/confirm-action'
import { PageTitle, Refresh, Loading, ErrorBox, Empty } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import {
  Table,
  TableHeader,
  TableRow,
  TableHead,
  TableBody,
  TableCell,
} from '@/components/ui/table'
function PolicyEditor({ source, onSaved }: { source?: Policy; onSaved: (value: Policy) => void }) {
  const { api } = useSession(),
    operation = useOperation()
  const [draft, setDraft] = useState<RecordData>(source ?? {})
  const loading = source === undefined
  const reload = async () => {
    try {
      const fresh = await ipPolicy(api)
      setDraft(fresh)
      onSaved(fresh)
      operation.reset()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '重新加载失败')
    }
  }
  const change = (key: string, value: unknown) => setDraft((d) => ({ ...d, [key]: value }))
  return (
    <section className="settings-panel" aria-busy={loading} aria-label="IP 防爆破策略">
      {loading && (
        <span role="status" className="sr-only">
          正在加载 IP 防爆破策略
        </span>
      )}
      <div className="settings-section-heading">
        <h2 className="text-sm font-semibold">IP 防爆破策略</h2>
      </div>
      <div className="settings-fields">
        <div className="settings-paired-switch">
          <label className="field-switch w-full">
            启用 IP 防爆破
            {loading ? (
              <span
                aria-hidden="true"
                className="h-[1.15rem] w-8 rounded-full bg-muted animate-pulse"
              />
            ) : (
              <Switch
                aria-label="启用 IP 防爆破"
                checked={draft.ip_ban_enable === true}
                disabled={operation.busy}
                onCheckedChange={(v) => change('ip_ban_enable', v)}
              />
            )}
          </label>
        </div>
        {policyNumbers.map(([key, label, max]) => (
          <div className="field" key={key}>
            <label htmlFor={loading ? undefined : key}>{label} *</label>
            <Input
              id={loading ? undefined : key}
              type="number"
              min={1}
              max={max}
              value={String(draft[key] ?? '')}
              disabled={loading || operation.busy}
              aria-hidden={loading}
              className={loading ? 'animate-pulse bg-muted' : undefined}
              onChange={(e) => change(key, e.target.value)}
            />
          </div>
        ))}
        <div className="field col-span-full">
          <label htmlFor={loading ? undefined : 'ip-ban-whitelist'}>白名单</label>
          <Textarea
            rows={3}
            id={loading ? undefined : 'ip-ban-whitelist'}
            placeholder={loading ? '' : '203.0.113.7\n198.51.100.0/24'}
            value={String(draft.ip_ban_whitelist ?? '')}
            disabled={loading || operation.busy}
            aria-hidden={loading}
            className={'h-20 field-sizing-fixed' + (loading ? ' animate-pulse bg-muted' : '')}
            onChange={(e) => change('ip_ban_whitelist', e.target.value)}
          />
        </div>
      </div>
      <OperationFeedback operation={operation} />
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        {(operation.reviewRequired || operation.error != null) && (
          <Button variant="outline" disabled={operation.busy} onClick={() => void reload()}>
            重新加载
          </Button>
        )}
        <Button
          disabled={
            loading ||
            operation.busy ||
            operation.reviewRequired ||
            canonical(draft) === canonical(source)
          }
          onClick={() => {
            if (!source) return
            void operation.run(
              () => saveIpPolicy(api, source, draft),
              (saved) => {
                setDraft(saved)
                onSaved(saved)
                toast.success('IP 防爆破策略已保存')
              },
            )
          }}
        >
          保存策略
        </Button>
      </div>
    </section>
  )
}
export function IpBan() {
  const { api } = useSession(),
    cache = useQueryClient(),
    operation = useOperation()
  const policy = useQuery({
    queryKey: ['ip-ban-policy'],
    queryFn: ({ signal }) => ipPolicy(api, signal),
  })
  const q = useQuery({ queryKey: ['ip-bans'], queryFn: ({ signal }) => bans(api, signal) })
  const [ip, setIp] = useState(''),
    [note, setNote] = useState(''),
    [minutes, setMinutes] = useState('')
  const blocked = operation.busy || operation.reviewRequired
  async function refresh() {
    const result = await Promise.all([q.refetch(), policy.refetch()])
    if (result.every((r) => !r.error)) operation.reset()
  }
  async function add() {
    if (
      !(await confirmAction({
        title: '封禁 IP？',
        description: '将封禁 ' + ip.trim() + '。IPv6 地址按 /64 网段封禁。',
        confirmLabel: '确认封禁',
        destructive: true,
      }))
    )
      return
    await operation.run(
      () => banIp(api, ip, note, minutes),
      (rows) => {
        cache.setQueryData(['ip-bans'], rows)
        setIp('')
        setNote('')
        setMinutes('')
        toast.success('已封禁 IP')
      },
    )
  }
  async function lift(row: BanEntry) {
    if (
      !(await confirmAction({
        title: '解除封禁？',
        description: '将解除 ' + row.ip + ' 的封禁并清除对应计数。',
        confirmLabel: '确认解除',
      }))
    )
      return
    await operation.run(
      () => unbanIp(api, row),
      (rows) => {
        cache.setQueryData(['ip-bans'], rows)
        toast.success('已解除封禁')
      },
    )
  }
  return (
    <>
      <PageTitle
        title="IP 封禁"
        description=""
        actions={
          <Refresh
            manual
            busy={q.isFetching || policy.isFetching || operation.busy}
            onClick={() => void refresh()}
          />
        }
      />
      {policy.isError ? (
        <ErrorBox error={policy.error} retry={() => void policy.refetch()} />
      ) : (
        <PolicyEditor
          key={policy.isPending ? 'pending' : canonical(policy.data)}
          source={policy.data}
          onSaved={(value) => cache.setQueryData(['ip-ban-policy'], value)}
        />
      )}
      <section className="data-panel mt-4">
        <div className="border-b p-4">
          <h2 className="mb-4 text-sm font-semibold">封禁列表</h2>
          <form
            className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:items-end xl:grid-cols-[2fr_2fr_1fr_auto]"
            onSubmit={(e) => {
              e.preventDefault()
              void add()
            }}
          >
            <div className="field">
              <label htmlFor="ban-ip">IP 地址 *</label>
              <Input
                id="ban-ip"
                value={ip}
                disabled={blocked}
                onChange={(e) => setIp(e.target.value)}
                required
                placeholder="IPv4 / IPv6"
              />
            </div>
            <div className="field">
              <label htmlFor="ban-note">备注</label>
              <Input
                id="ban-note"
                value={note}
                disabled={blocked}
                onChange={(e) => setNote(e.target.value)}
                maxLength={200}
              />
            </div>
            <div className="field">
              <label htmlFor="ban-minutes">时长（分钟）</label>
              <Input
                id="ban-minutes"
                type="number"
                min={1}
                max={43200}
                value={minutes}
                disabled={blocked}
                placeholder={policy.data ? String(policy.data.ip_ban_minutes) : '默认配置'}
                onChange={(e) => setMinutes(e.target.value)}
              />
            </div>
            <Button type="submit" disabled={blocked || !ip.trim() || q.isError || q.isPending}>
              手动封禁
            </Button>
          </form>
          <OperationFeedback operation={operation} />
        </div>
        {q.isPending ? (
          <Loading />
        ) : q.isError ? (
          <ErrorBox error={q.error} retry={() => void refresh()} />
        ) : !q.data.length ? (
          <Empty />
        ) : (
          <Table columns={['text', 'text', 'text', 'text', 'actions']}>
            <TableHeader>
              <TableRow>
                {['IP 地址', '原因', '封禁时间', '解封时间', '操作'].map((label) => (
                  <TableHead key={label}>{label}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {q.data.map((row) => (
                <TableRow key={row.ip + row.reason}>
                  <TableCell>{row.ip}</TableCell>
                  <TableCell className="whitespace-normal">
                    {row.reason === 'manual'
                      ? row.note || '手动封禁'
                      : (row.reason === 'login'
                          ? '登录失败'
                          : row.reason === 'node_key'
                            ? '节点密钥错误'
                            : '异常探测') +
                        ' · ' +
                        row.window_minutes +
                        ' 分钟 ' +
                        row.count +
                        ' 次'}
                  </TableCell>
                  <TableCell>{date(row.banned_at)}</TableCell>
                  <TableCell>{date(row.expires_at)}</TableCell>
                  <TableCell>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={blocked}
                      onClick={() => void lift(row)}
                    >
                      解除封禁
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </section>
    </>
  )
}
