import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { useSession } from '@/app/session'
import { type RecordData } from '@/api/client'
import { pluginConfig, pluginValues, savePluginConfig } from '@/domain/plugin'
import { dynamicDraft, dynamicChanges, dynamicSpecs } from '@/domain/dynamic'
import { canonical } from '@/domain/records'
import { useOperation } from '@/hooks/use-operation'
import { EditorDialog, OperationFeedback } from '@/components/editor-dialog'
import { Loading, ErrorBox } from '@/components/common'
import { DynamicFields } from '@/components/dynamic-fields'
export function PluginDialog({ plugin, onClose }: { plugin: RecordData; onClose: () => void }) {
  const { api } = useSession(),
    [record, setRecord] = useState<RecordData | null>(null),
    [error, setError] = useState<unknown>(null),
    [revision, setRevision] = useState(0)
  useEffect(() => {
    let active = true
    setRecord(null)
    setError(null)
    pluginConfig(api, String(plugin.code))
      .then((r) => {
        if (active) setRecord(r)
      })
      .catch((e) => {
        if (active) setError(e)
      })
    return () => {
      active = false
    }
  }, [api, plugin.code, revision])
  if (!record)
    return (
      <EditorDialog
        stableLayout
        title={plugin.name + ' · 配置'}
        description=""
        dirty={false}
        busy={false}
        onClose={onClose}
      >
        {error ? <ErrorBox error={error} retry={() => setRevision((v) => v + 1)} /> : <Loading />}
      </EditorDialog>
    )
  return <PluginForm key={revision} plugin={plugin} record={record} onClose={onClose} />
}
function PluginForm({
  plugin,
  record,
  onClose,
}: {
  plugin: RecordData
  record: RecordData
  onClose: () => void
}) {
  const { api } = useSession(),
    operation = useOperation(),
    [source, setSource] = useState(record),
    [draft, setDraft] = useState(() => dynamicDraft(record, pluginValues(record))),
    [loading, setLoading] = useState(false),
    values = pluginValues(source),
    dirty = canonical(draft) !== canonical(dynamicDraft(source, values)),
    fields = dynamicSpecs(source)
  function accept(saved: RecordData) {
    setSource(saved)
    setDraft(dynamicDraft(saved, pluginValues(saved)))
  }
  async function reload() {
    setLoading(true)
    try {
      accept(await pluginConfig(api, String(plugin.code)))
      operation.reset()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : '读取失败')
    } finally {
      setLoading(false)
    }
  }
  return (
    <EditorDialog
      stableLayout
      title={plugin.name + ' · 配置'}
      description=""
      dirty={dirty}
      busy={loading || operation.busy}
      blocked={operation.reviewRequired}
      onClose={onClose}
      reloadNeeded={operation.reviewRequired || !!operation.error}
      onReload={reload}
      saveLabel="保存配置"
      onSave={
        fields.length
          ? () =>
              operation.run(
                () =>
                  savePluginConfig(
                    api,
                    String(plugin.code),
                    source,
                    dynamicChanges(source, values, draft),
                  ),
                (saved) => {
                  accept(saved)
                  onClose()
                  toast.success('已保存插件配置')
                },
              )
          : undefined
      }
    >
      <DynamicFields
        schema={source}
        draft={draft}
        editSecrets={true}
        plainSecrets
        onChange={(key, value) => {
          setDraft({ ...draft, [key]: value })
          operation.clearVerified()
        }}
      />
      {!fields.length && (
        <p className="text-sm text-muted-foreground">
          此插件没有全局配置项。支付插件的渠道密钥在支付渠道中配置。
        </p>
      )}
      <OperationFeedback operation={operation} />
    </EditorDialog>
  )
}
