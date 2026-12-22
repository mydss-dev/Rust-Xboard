import { useRef, useState } from 'react'
import { useSession } from '@/app/session'
import { generateEch } from '@/domain/ech'
import { EditorDialog } from '@/components/editor-dialog'
import { ErrorBox } from '@/components/common'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
export function EchGenerator({
  pendingDraft,
  onClose,
}: {
  pendingDraft: boolean
  onClose: () => void
}) {
  const { api } = useSession(),
    running = useRef(false),
    [name, setName] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<unknown>(null),
    [result, setResult] = useState<{ key: string; config: string } | null>(null),
    [revealed, setRevealed] = useState(false)
  function download() {
    if (!result) return
    const url = URL.createObjectURL(
        new Blob([result.key + '\n' + result.config + '\n'], { type: 'application/x-pem-file' }),
      ),
      link = document.createElement('a')
    link.href = url
    link.download = 'ech-keys-and-config.pem'
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  return (
    <EditorDialog
      size="compact"
      title="生成 ECH 密钥与配置"
      description=""
      dirty={!!name && !result}
      navigationDirty={pendingDraft || !!name || !!result}
      busy={busy}
      blocked={!!result}
      onClose={onClose}
      onSave={async () => {
        if (running.current || result) return
        running.current = true
        setBusy(true)
        setError(null)
        try {
          setResult(await generateEch(api, name))
        } catch (e) {
          setError(e)
        } finally {
          running.current = false
          setBusy(false)
        }
      }}
      saveLabel="生成一组 ECH 材料"
      busyLabel="生成中…"
    >
      <p className="mb-4 text-sm">
        生成结果含服务端私钥，关闭后不保留，请先下载保存。当前节点草稿保留。
      </p>
      <label className="field">
        ECH 公用域名
        <Input
          aria-label="ECH公用域名"
          value={name}
          disabled={busy || !!result}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <p className="my-4 text-sm text-muted-foreground">
        后端 ECH 保存仍有限制，生成材料不会自动写入或启用节点，也未验证实际连接。
      </p>
      {error != null && <ErrorBox error={error} />}
      {result && (
        <>
          <p role="status" className="my-4 rounded-md border p-3 text-sm">
            已校验生成材料的域名、结构及配置一致性，节点未修改。
          </p>
          <div className="flex flex-wrap gap-3">
            <Button type="button" variant="outline" onClick={() => setRevealed((v) => !v)}>
              {revealed ? '隐藏生成材料' : '显示生成材料（含私钥）'}
            </Button>
            <Button type="button" variant="outline" onClick={download}>
              下载私钥与配置
            </Button>
          </div>
          {revealed && (
            <textarea
              aria-label="ECH生成材料"
              readOnly
              className="text-area mt-4 min-h-60 w-full font-mono text-xs"
              value={result.key + '\n' + result.config}
            />
          )}
        </>
      )}
    </EditorDialog>
  )
}
