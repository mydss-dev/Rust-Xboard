import { DateTimeField } from '@/components/date-time-field'
import { useId, useRef, useState } from 'react'
import { ChevronDown, ChevronUp, X } from 'lucide-react'
import { PlanScopeChoices } from '@/components/plan-scope-choices'
import { ContextHelp } from '@/components/common'
import { isRecord } from '@/api/client'
import { localDateTime, type FieldSpec } from '@/domain/forms'
import {
  changeStructuredKey,
  moveStructuredItem,
  readStructured,
  storedStructuredNumber,
  displayedStructuredNumber,
  structuredDefault,
} from '@/domain/structured-fields'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'

export function StructuredField({
  id,
  spec,
  value,
  onChange,
}: {
  id: string
  spec: FieldSpec
  value: unknown
  onChange: (value: string) => void
}) {
  let parsed: unknown,
    invalid = false
  try {
    parsed = readStructured(value)
  } catch {
    invalid = true
  }
  return (
    <fieldset
      id={id}
      aria-label={spec.label}
      disabled={spec.disabled}
      className="min-w-0 space-y-3"
    >
      {invalid ? (
        <p role="alert" className="text-sm text-destructive">
          当前配置无法以表单展示，原值已保留。
        </p>
      ) : (
        <ValueEditor
          value={parsed}
          spec={spec}
          label={spec.label}
          onChange={(v) => onChange(JSON.stringify(v, null, 2))}
        />
      )}
      {invalid && !spec.hideRaw && (
        <details className="border-t pt-3 text-xs text-muted-foreground">
          <summary className="cursor-pointer">修复配置格式</summary>
          <textarea
            className="text-area mt-3 min-h-24 font-mono"
            aria-label={spec.label + '原始配置'}
            value={typeof value === 'string' ? value : JSON.stringify(value ?? null, null, 2)}
            onChange={(e) => onChange(e.target.value)}
            disabled={spec.disabled}
          />
        </details>
      )}
    </fieldset>
  )
}
function TextItems({
  rows,
  itemLabel,
  ordered,
  onChange,
}: {
  rows: string[]
  itemLabel: string
  ordered?: boolean
  onChange: (values: string[]) => void
}) {
  const [draft, setDraft] = useState('')
  const [error, setError] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const addButton = useRef<HTMLButtonElement>(null)
  const composing = useRef(false)
  const hint = useId()
  const drop = (index: number) => onChange(rows.filter((_, i) => i !== index))

  if (ordered) {
    return (
      <div className="min-w-0 space-y-2">
        {rows.map((value, i) => (
          <div key={i} className="flex min-w-0 items-center gap-1">
            <Input
              className="min-w-0 flex-1"
              aria-label={itemLabel + ' ' + (i + 1)}
              value={value}
              onChange={(e) => onChange(rows.map((row, j) => (i === j ? e.target.value : row)))}
            />
            {rows.length > 1 && (
              <>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  aria-label={`上移${itemLabel} ${i + 1}`}
                  title="上移"
                  disabled={i === 0}
                  onClick={() => onChange(moveStructuredItem(rows, i, -1))}
                >
                  <ChevronUp aria-hidden="true" />
                </Button>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  aria-label={`下移${itemLabel} ${i + 1}`}
                  title="下移"
                  disabled={i === rows.length - 1}
                  onClick={() => onChange(moveStructuredItem(rows, i, 1))}
                >
                  <ChevronDown aria-hidden="true" />
                </Button>
              </>
            )}
            <Button
              type="button"
              size="icon"
              variant="ghost"
              aria-label={`删除${itemLabel} ${i + 1}`}
              title="删除"
              onClick={() => drop(i)}
            >
              <X aria-hidden="true" />
            </Button>
          </div>
        ))}
        <Button type="button" size="sm" variant="outline" onClick={() => onChange([...rows, ''])}>
          添加{itemLabel}
        </Button>
      </div>
    )
  }

  function add(value: string) {
    const next = value.trim()
    if (!next) return
    if (rows.includes(next)) {
      setError('已添加这个' + itemLabel)
      return
    }
    onChange([...rows, next])
    setDraft('')
    setError('')
  }

  return (
    <div className="min-w-0 space-y-2">
      {!!rows.length && (
        <ul className="flex flex-wrap gap-2" aria-label={`已添加${itemLabel}`}>
          {rows.map((value, i) => (
            <li
              key={i}
              className="inline-flex min-w-0 max-w-full items-center gap-1 rounded-md bg-muted ps-2.5 text-sm"
            >
              <span className="min-w-0 [overflow-wrap:anywhere]">{value || '空白项'}</span>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="shrink-0"
                title="删除"
                aria-label={`删除${itemLabel} ${value || i + 1}`}
                onClick={() => {
                  drop(i)
                  input.current?.focus()
                }}
              >
                <X aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex min-w-0 items-center gap-2">
        <Input
          ref={input}
          className="min-w-0 max-w-80 flex-1"
          type="text"
          aria-label={`输入${itemLabel}`}
          placeholder={`输入${itemLabel}后按回车`}
          value={draft}
          aria-invalid={!!error}
          aria-describedby={error ? hint : undefined}
          onChange={(e) => {
            setDraft(e.target.value)
            setError('')
          }}
          onCompositionStart={() => {
            composing.current = true
          }}
          onCompositionEnd={() => {
            composing.current = false
          }}
          onBlur={(e) => {
            if (!composing.current && e.relatedTarget !== addButton.current)
              add(e.currentTarget.value)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !composing.current && !e.nativeEvent.isComposing) {
              e.preventDefault()
              add(e.currentTarget.value)
            }
          }}
        />
        <Button
          ref={addButton}
          type="button"
          variant="outline"
          aria-label={`添加${itemLabel}`}
          disabled={!draft.trim()}
          onClick={() => {
            add(draft)
            input.current?.focus()
          }}
        >
          添加
        </Button>
      </div>
      {error && (
        <p id={hint} role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}

function ValueEditor({
  value,
  spec,
  label,
  onChange,
  depth = 0,
}: {
  value: unknown
  spec?: FieldSpec
  label: string
  onChange: (value: unknown) => void
  depth?: number
}) {
  const id = useId(),
    [key, setKey] = useState(''),
    [error, setError] = useState('')
  const object =
    isRecord(value) ||
    (spec?.jsonShape === 'object' && (value == null || (Array.isArray(value) && !value.length)))
  const array = (Array.isArray(value) && !object) || (value == null && spec?.jsonShape === 'array')
  if (depth > 8) return <p className="text-xs text-muted-foreground">配置层级较深，原值已保留。</p>
  if (array) {
    const rows = Array.isArray(value) ? value : []
    if (spec?.jsonOptions) {
      return (
        <PlanScopeChoices
          label={label}
          plans={spec.jsonOptions.map(([key, name]) => ({
            id: spec.jsonNumberValues ? Number(key) : key,
            name,
          }))}
          selectedPlans={rows}
          explicitEmpty={spec.emptyAsNull && Array.isArray(value) && !rows.length}
          onPlans={(next) => onChange(spec.emptyAsNull && !next?.length ? null : next ?? [])}
        />
      )
    }
    if (
      spec?.itemKind === 'text' &&
      rows.every((item): item is string => typeof item === 'string')
    ) {
      return (
        <TextItems
          rows={rows}
          itemLabel={spec.itemLabel ?? '项目'}
          ordered={spec.orderedTextItems}
          onChange={onChange}
        />
      )
    }
    const itemSpec: FieldSpec = {
      key: 'item',
      label: spec?.itemLabel ?? '项目',
      kind:
        spec?.itemKind === 'text'
          ? 'text'
          : spec?.itemKind === 'number'
            ? 'number'
            : spec?.itemKind === 'object' || spec?.itemFields
              ? 'json'
              : undefined,
      jsonShape: spec?.itemKind === 'object' || spec?.itemFields ? 'object' : undefined,
      jsonFields: spec?.itemFields,
    }
    return (
      <div className="space-y-3">
        {!rows.length && (
          <p className="text-sm text-muted-foreground">尚未添加{spec?.itemLabel ?? '项目'}。</p>
        )}
        {rows.map((item, i) => (
          <div key={i} className="min-w-0 border-b pb-3 last:border-b-0">
            <ValueEditor
              value={item}
              spec={itemSpec}
              label={`${label} ${i + 1}`}
              depth={depth + 1}
              onChange={(v) => onChange(rows.map((old, j) => (j === i ? v : old)))}
            />
            <div className="mt-2 flex gap-2">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                aria-label={`删除${label} ${i + 1}`}
                onClick={() => onChange(rows.filter((_, j) => j !== i))}
              >
                删除
              </Button>
              {rows.length > 1 && (
                <>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    aria-label={`上移${label} ${i + 1}`}
                    disabled={i === 0}
                    onClick={() => onChange(moveStructuredItem(rows, i, -1))}
                  >
                    上移
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    aria-label={`下移${label} ${i + 1}`}
                    disabled={i === rows.length - 1}
                    onClick={() => onChange(moveStructuredItem(rows, i, 1))}
                  >
                    下移
                  </Button>
                </>
              )}
            </div>
          </div>
        ))}
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => onChange([...rows, structuredDefault(itemSpec)])}
        >
          添加{spec?.itemLabel ?? '项目'}
        </Button>
      </div>
    )
  }
  if (object) {
    const data = isRecord(value) ? value : {},
      known = spec?.jsonFields ?? []
    const extras = Object.keys(data).filter((k) => !known.some((f) => f.key === k))
    const renderKey = (name: string, field?: FieldSpec) => (
      <fieldset
        key={name}
        disabled={field?.disabled}
        className={
          field?.jsonOptions || field?.jsonFullWidth
            ? 'col-span-full min-w-0'
            : 'min-w-0 space-y-2'
        }
      >
        {!field?.jsonOptions && (field?.kind === 'json' || (data[name] !== null && typeof data[name] === 'object')) && (
          <p className="text-sm font-medium">{field?.label ?? name}</p>
        )}
        <ValueEditor
          label={field?.label ?? name}
          value={data[name]}
          spec={field}
          depth={depth + 1}
          onChange={(v) => onChange(changeStructuredKey(data, name, v))}
        />
        {Object.hasOwn(data, name) && !field && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label={'取消设置' + name}
            onClick={() => onChange(changeStructuredKey(data, name, undefined))}
          >
            取消设置
          </Button>
        )}
        {field?.hint && <p className="text-xs text-muted-foreground">{field.hint}</p>}
      </fieldset>
    )
    const extraFields = (
      <div className="space-y-3">
        {extras.map((name) => renderKey(name))}
        {!known.length && (
          <div className="flex flex-wrap gap-2">
            <Input
              aria-label={label + '新增字段名称'}
              value={key}
              onChange={(e) => setKey(e.target.value)}
              placeholder="新增扩展字段名称"
              className="min-w-0 flex-1"
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!key.trim()}
              onClick={() => {
                if (Object.hasOwn(data, key.trim()) || known.some((f) => f.key === key.trim())) {
                  setError('该配置项已存在')
                  return
                }
                onChange(changeStructuredKey(data, key.trim(), ''))
                setKey('')
                setError('')
              }}
            >
              添加字段
            </Button>
          </div>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
      </div>
    )
    return (
      <div className="min-w-0 space-y-3">
        {known.length > 0 ? (
          <div className="grid gap-3 sm:grid-cols-2">{known.map((f) => renderKey(f.key, f))}</div>
        ) : (
          extraFields
        )}
      </div>
    )
  }
  const kind = spec?.options
    ? 'select'
    : spec?.kind === 'datetime'
      ? 'datetime'
      : spec?.kind === 'number' || typeof value === 'number'
        ? 'number'
        : spec?.kind === 'boolean' || typeof value === 'boolean'
          ? 'boolean'
          : value == null && (!spec?.kind || spec.kind === 'json')
            ? 'unset'
            : 'text'
  function numeric(input: HTMLInputElement) {
    try {
      onChange(storedStructuredNumber(input.value, spec))
      setError('')
      input.setCustomValidity('')
    } catch (e) {
      const message = e instanceof Error ? e.message : '数值无效'
      setError(message)
      input.setCustomValidity(message)
    }
  }
  return (
    <div className={kind === 'boolean' ? 'field field-switch' : 'field'}>
      {spec?.help ? (
        <div className="flex min-w-0 items-center gap-1.5">
          <label htmlFor={id} className="text-sm font-medium">{label}{spec?.required && <span aria-hidden="true"> *</span>}</label>
          <ContextHelp label={label + '说明'}>{spec.help}</ContextHelp>
        </div>
      ) : (
        <label htmlFor={id}>{label}{spec?.required && <span aria-hidden="true"> *</span>}</label>
      )}
      {kind === 'select' ? (
        <select
          id={id}
          aria-label={label}
          className="native-select w-full"
          aria-required={spec?.required}
          value={value == null ? '' : String(value)}
          onChange={(e) =>
            onChange(
              e.target.value === ''
                ? null
                : spec?.kind === 'number'
                  ? Number(e.target.value)
                  : e.target.value,
            )
          }
        >
          {!spec!.options!.some(([key]) => key === '') && <option value="">请选择</option>}
          {value != null && !spec!.options!.some(([v]) => v === String(value)) && (
            <option value={String(value)}>已保存选项 {String(value)}</option>
          )}
          {spec!.options!.map(([v, name]) => (
            <option key={v} value={v}>
              {name}
            </option>
          ))}
        </select>
      ) : kind === 'boolean' ? (
        <Switch
          id={id}
          aria-label={label}
          checked={value === true || value === 1 || value === '1'}
          onCheckedChange={onChange}
        />
      ) : kind === 'unset' ? (
        <details className="text-sm text-muted-foreground">
          <summary className="cursor-pointer">设置值</summary>
          <div className="mt-3 flex flex-wrap gap-2">
            {[
              ['文本', ''],
              ['数字', 0],
              ['开关', false],
              ['一组设置', {}],
              ['多个项目', []],
            ].map(([name, v]) => (
              <Button
                key={String(name)}
                type="button"
                size="sm"
                variant="outline"
                onClick={() => onChange(v)}
              >
                添加{name as string}
              </Button>
            ))}
          </div>
        </details>
      ) : kind === 'datetime' ? (
        <DateTimeField
          id={id}
          label={label}
          disabled={spec?.disabled}
          required={spec?.required}
          value={localDateTime(value)}
          onChange={(next) => onChange(next ? Math.floor(new Date(next).getTime() / 1000) : null)}
        />
      ) : (
        <Input
          id={id}
          aria-label={label}
          type={
            kind === 'number'
              ? 'number'
              : spec?.kind === 'password'
                ? 'password'
                : 'text'
          }
          value={
            value == null
              ? ''
              : kind === 'number' && spec?.storageScale
                ? displayedStructuredNumber(value, spec)
                : String(value)
          }
          min={spec?.min}
          max={spec?.max}
          step={spec?.step ?? (spec?.integer ? '1' : 'any')}
          placeholder={spec?.placeholder}
          {...(spec?.kind === 'time'
            ? {
                placeholder: 'HH:mm',
                pattern: '(?:[01][0-9]|2[0-3]):[0-5][0-9]',
                title: '请输入 24 小时制时间，例如 09:30',
                required: spec.required,
                spellCheck: false,
              }
            : {})}
          onChange={(e) => (kind === 'number' ? numeric(e.target) : onChange(e.target.value))}
        />
      )}
      {!spec?.kind && !spec?.jsonShape && value != null && (
        <select
          aria-label={label + '值类型'}
          className="native-select max-w-36"
          value={typeof value}
          onChange={(e) =>
            onChange(
              e.target.value === 'number'
                ? 0
                : e.target.value === 'boolean'
                  ? false
                  : e.target.value === 'object'
                    ? {}
                    : e.target.value === 'array'
                      ? []
                      : '',
            )
          }
        >
          <option value="string">文本</option>
          <option value="number">数字</option>
          <option value="boolean">开关</option>
          <option value="object">一组设置</option>
          <option value="array">多个项目</option>
        </select>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}
