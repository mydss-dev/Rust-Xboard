import { type RecordData } from '@/api/client'
import { dynamicSpecs, type DynamicSpec } from '@/domain/dynamic'
import { Field } from '@/components/common'
export function DynamicFields({
  schema,
  draft,
  onChange,
  editSecrets,
  plainSecrets = false,
  displaySpec,
}: {
  schema: RecordData
  draft: RecordData
  onChange: (key: string, value: unknown) => void
  editSecrets: boolean
  plainSecrets?: boolean
  displaySpec?: (spec: DynamicSpec) => DynamicSpec
}) {
  return (
    <div className="form-grid">
      {dynamicSpecs(schema)
        .map((spec) => displaySpec?.(spec) ?? spec)
        .map((spec) =>
          spec.sensitive && !editSecrets ? (
            <div className="field" key={spec.key}>
              <p className="font-medium">{spec.label}</p>
              <p>••••••••</p>
            </div>
          ) : (
            <Field
              key={spec.key}
              spec={{
                ...spec,
                ...(plainSecrets && spec.kind === 'password' ? { kind: 'text' as const } : {}),
                hint: spec.supported ? spec.hint : '暂不支持此字段类型，按原值保留。',
              }}
              value={draft[spec.key]}
              onChange={(value) => onChange(spec.key, value)}
            />
          ),
        )}
    </div>
  )
}
