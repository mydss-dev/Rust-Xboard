import { isRecord, type RecordData } from '@/api/client'
import { Field } from '@/components/common'
import { certificateFields, certificateDraft } from '@/domain/node-advanced-fields'
import { useId, useState } from 'react'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'

function DnsEnvironmentFields({
  config,
  onChange,
}: {
  config: RecordData
  onChange: (value: string) => void
}) {
  const [name, setName] = useState(''),
    [error, setError] = useState(''),
    id = useId()
  const values = isRecord(config.dns_env) ? config.dns_env : {}
  const update = (values: RecordData) =>
    onChange(JSON.stringify({ ...config, dns_env: values }, null, 2))
  return (
    <fieldset aria-label="DNS 环境变量" className="col-span-full space-y-3">
      <legend className="mb-2 text-sm font-medium">DNS 环境变量</legend>
      {Object.entries(values).map(([key, value], index) => (
        <div key={key} className="flex flex-wrap items-center gap-2 rounded-md border p-3">
          <label
            htmlFor={id + '-' + index}
            className="min-w-0 basis-full break-all text-sm sm:basis-48"
          >
            {key}
          </label>
          <Input
            id={id + '-' + index}
            aria-label={'DNS 变量 ' + key}
            className="min-w-0 flex-1"
            value={String(value ?? '')}
            onChange={(e) => update({ ...values, [key]: e.target.value })}
          />
          <Button
            type="button"
            variant="ghost"
            aria-label={'删除 DNS 变量 ' + key}
            onClick={() =>
              update(Object.fromEntries(Object.entries(values).filter(([k]) => k !== key)))
            }
          >
            删除
          </Button>
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-2">
        <Input
          aria-label="新增 DNS 变量名"
          placeholder="变量名"
          className="min-w-0 flex-1"
          value={name}
          onChange={(e) => {
            setName(e.target.value)
            setError('')
          }}
        />
        <Button
          type="button"
          variant="outline"
          disabled={!name.trim()}
          onClick={() => {
            const key = name.trim()
            if (Object.hasOwn(values, key)) {
              setError('该变量已存在')
              return
            }
            update({ ...values, [key]: '' })
            setName('')
            setError('')
          }}
        >
          添加变量
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </fieldset>
  )
}

export function NodeCertificateFields({
  value,
  onChange,
}: {
  value: unknown
  onChange: (value: string) => void
}) {
  let config: RecordData | null = null
  try {
    const data = typeof value === 'string' ? JSON.parse(value) : value
    if (data == null || (Array.isArray(data) && !data.length)) config = {}
    else if (isRecord(data)) config = data
  } catch {}
  return (
    <section className="col-span-full space-y-4">
      <h3 className="text-sm font-medium">证书配置</h3>
      {config ? (
        <div className="form-grid">
          {certificateFields(config).map((spec) =>
            spec.key === 'dns_env' &&
            (config!.dns_env == null ||
              (isRecord(config!.dns_env) &&
                Object.values(config!.dns_env).every(
                  (v) => v === null || typeof v === 'string',
                ))) ? (
              <DnsEnvironmentFields key={spec.key} config={config!} onChange={onChange} />
            ) : (
              <Field
                key={spec.key}
                spec={{ ...spec, hideRaw: true }}
                value={
                  config![spec.key] ??
                  (spec.key === 'mode' || spec.key === 'cert_mode' ? 'none' : null)
                }
                onChange={(value) => {
                  onChange(certificateDraft(config!, spec, value))
                }}
              />
            ),
          )}
        </div>
      ) : (
        <p className="text-sm text-destructive">证书配置格式无法编辑，原值已保留。</p>
      )}
    </section>
  )
}
