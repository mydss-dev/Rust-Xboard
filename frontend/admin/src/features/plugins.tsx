import { confirmAction } from '@/components/confirm-action'
import { navigationLabel } from '@/app/navigation'
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { useSession } from '@/app/session'
import { type RecordData } from '@/api/client'
import { pluginSummaries, changePluginState } from '@/domain/plugin'
import { useOperation } from '@/hooks/use-operation'
import { useUnsaved } from '@/hooks/use-unsaved'
import { OperationFeedback } from '@/components/editor-dialog'
import {
  PageTitle,
  Loading,
  ErrorBox,
  Empty,
  Refresh,
  SearchBox,
  NativeSelect,
} from '@/components/common'
import { Button } from '@/components/ui/button'
import { RowActions } from '@/components/row-actions'
import { Badge } from '@/components/ui/badge'
import { PluginDialog } from '@/features/plugin-editor'
import { upgradePlugin } from '@/domain/plugin-lifecycle'
import { Link } from '@tanstack/react-router'
import { extensionCatalog } from '@/domain/plugin-extensions'
export function Plugins() {
  const { api } = useSession(),
    cache = useQueryClient(),
    operation = useOperation(),
    [search, setSearch] = useState(''),
    [type, setType] = useState('all'),
    [status, setStatus] = useState('all'),
    [editing, setEditing] = useState<RecordData | null>(null)
  const catalog = useQuery({
    queryKey: ['plugin-extension-catalog'],
    queryFn: () => extensionCatalog(api),
  })
  useUnsaved(false, operation.busy)
  const q = useQuery({
      queryKey: ['plugins'],
      queryFn: () => pluginSummaries(api),
    }),
    rows = (q.data ?? []).filter(
      (row) =>
        `${row.name} ${row.code}`.toLowerCase().includes(search.toLowerCase()) &&
        (type === 'all' || row.type === type) &&
        (status === 'all' ||
          (status === 'uninstalled'
            ? !row.is_installed
            : row.is_installed && Boolean(row.is_enabled) === (status === 'enabled'))),
    )
  async function refresh() {
    const result = await q.refetch()
    if (!result.error) operation.reset()
  }
  function accepted(rows: RecordData[]) {
    cache.setQueryData(['plugins'], rows)
    void cache.invalidateQueries({ queryKey: ['plugin-extension-catalog'] })
    void cache.invalidateQueries({ queryKey: ['plugin-extension-records'] })
  }
  async function upgrade(plugin: RecordData) {
    if (
      await confirmAction({
        title: '升级插件？',
        description: `将「${plugin.name}」升级到 ${plugin.version} 并启用。升级可能修改插件数据，无法自动撤回。`,
        confirmLabel: '升级并启用',
      })
    )
      operation.run(() => upgradePlugin(api, plugin), accepted)
  }
  async function action(plugin: RecordData, kind: 'enable' | 'disable' | 'install' | 'uninstall') {
    if (kind === 'enable' || kind === 'disable' || kind === 'install') {
      operation.run(() => changePluginState(api, plugin, kind), accepted)
      return
    }
    const label = '卸载'
    if (
      await confirmAction({
        title: label + '插件？',
        description: `卸载「${plugin.name}」？插件数据可能被移除。`,
        confirmLabel: label + '插件',
        destructive: kind === 'uninstall',
      })
    )
      operation.run(
        () => changePluginState(api, plugin, kind),
        (saved) => {
          accepted(saved)
          toast.success('已' + label + '插件')
        },
      )
  }
  const disabled = operation.busy || operation.reviewRequired
  return (
    <>
      <PageTitle
        title={navigationLabel('/plugins')}
        description=""
        actions={
          <Refresh errors={[q.error]} onClick={refresh} busy={q.isFetching || operation.busy} />
        }
      />
      <OperationFeedback operation={operation} />
      {!q.isLoadingError && catalog.error && (
        <div className="mb-4 space-y-2">
          <h2 className="text-sm font-medium">插件扩展入口加载失败</h2>
          <ErrorBox error={catalog.error} retry={() => void catalog.refetch()} />
        </div>
      )}
      <div className="toolbar mb-5 rounded-lg border">
        <NativeSelect
          label="插件类型"
          value={type}
          onChange={setType}
          options={[
            ['all', '全部类型'],
            ['payment', '支付插件'],
            ['feature', '功能插件'],
          ]}
        />
        <NativeSelect
          label="插件状态"
          value={status}
          onChange={setStatus}
          options={[
            ['all', '全部状态'],
            ['enabled', '已开启'],
            ['disabled', '已关闭'],
            ['uninstalled', '未安装'],
          ]}
        />
        <SearchBox value={search} onChange={setSearch} placeholder="搜索插件名称或标识" />
      </div>
      {q.isPending ? (
        <Loading />
      ) : q.isLoadingError ? (
        <ErrorBox error={q.error} />
      ) : !rows.length ? (
        <Empty filtered={!!search || type !== 'all' || status !== 'all'} />
      ) : (
        <div className="grid gap-4 xl:grid-cols-2">
          {rows.map((plugin) => (
            <section className="flex flex-col rounded-lg border p-6" key={String(plugin.code)}>
              <div className="mb-3 flex justify-between gap-4">
                <div>
                  <h2 className="font-semibold">{String(plugin.name)}</h2>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {String(plugin.code)} · v{String(plugin.version)}
                  </p>
                </div>
                <Badge variant="secondary">
                  {plugin.is_installed ? (plugin.is_enabled ? '已开启' : '已关闭') : '未安装'}
                </Badge>
              </div>
              {typeof plugin.description === 'string' && plugin.description.trim() && (
                <p className="text-sm leading-6 text-muted-foreground">{plugin.description}</p>
              )}
              <div className="mt-auto flex flex-wrap items-center gap-2 pt-5">
                {(catalog.data ?? [])
                  .filter(
                    (entry) =>
                      entry.code === plugin.code &&
                      entry.installed &&
                      entry.enabled &&
                      entry.kind === 'crud',
                  )
                  .map((entry) => (
                    <Button key={entry.path} variant="outline" size="sm" asChild>
                      <Link
                        to="/plugin-extensions/$pluginCode/$"
                        params={{ pluginCode: entry.code, _splat: entry.path }}
                      >
                        {entry.title}
                      </Link>
                    </Button>
                  ))}
                {Boolean(plugin.is_protected) && (
                  <span className="self-center text-xs text-muted-foreground">核心插件</span>
                )}
                <div className="ml-auto">
                  <RowActions
                    label={'插件 ' + plugin.name + ' 更多操作'}
                    disabled={disabled}
                    actions={[
                      ...(plugin.is_installed
                        ? [
                            { label: '编辑配置', run: () => setEditing(plugin) },
                            {
                              label: plugin.is_enabled ? '关闭插件' : '开启插件',
                              run: () => action(plugin, plugin.is_enabled ? 'disable' : 'enable'),
                            },
                          ]
                        : [{ label: '安装插件', run: () => action(plugin, 'install') }]),
                      ...(plugin.is_installed === true && plugin.need_upgrade === true
                        ? [{ label: '升级并启用', run: () => upgrade(plugin) }]
                        : []),
                      ...(plugin.is_installed
                        ? [
                            {
                              label: '卸载插件',
                              disabled: Boolean(plugin.is_enabled),
                              run: () => action(plugin, 'uninstall'),
                            },
                          ]
                        : []),
                    ]}
                  />
                </div>
              </div>
            </section>
          ))}
        </div>
      )}
      {editing && <PluginDialog plugin={editing} onClose={() => setEditing(null)} />}
    </>
  )
}
