import { DateTimeField } from '@/components/date-time-field'
import {
  type ReactNode,
  type ComponentProps,
  type Ref,
  useId,
  useState,
  useSyncExternalStore,
  useCallback,
  lazy,
  Suspense,
} from 'react'
import * as Popover from '@radix-ui/react-popover'
import { useQueryClient } from '@tanstack/react-query'
import { queryNeedsReload, recoveryNeeded, subscribeRefresh } from '@/app/auto-refresh'
import {
  AlertCircle,
  Info,
  RefreshCw,
  Search,
  Eye,
  EyeOff,
  ChevronLeft,
  ChevronRight,
  X,
} from 'lucide-react'
import { ApiError } from '@/api/client'
import { type FieldSpec } from '@/domain/forms'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'
const StructuredField = lazy(() =>
  import('@/components/structured-field').then((m) => ({ default: m.StructuredField })),
)
export function PageTitle({
  title,
  actions,
  actionsRef,
}: {
  title: string
  description: string
  actions?: ReactNode
  actionsRef?: Ref<HTMLDivElement>
}) {
  return (
    <div className="page-title">
      <div>
        <h1>{title}</h1>
      </div>
      <div ref={actionsRef} className="page-actions">
        {actions}
      </div>
    </div>
  )
}
export function ErrorBox({ error, retry }: { error: unknown; retry?: () => void }) {
  return (
    <div role="alert" className="error-box">
      <AlertCircle size={18} />
      <div>
        <strong>{error instanceof Error ? error.message : '请求失败'}</strong>
        {error instanceof ApiError &&
          Object.entries(error.fields).map(([k, v]) => (
            <p key={k}>
              {k}：{v.join('；')}
            </p>
          ))}
        {retry && (
          <Button type="button" variant="outline" size="sm" onClick={retry}>
            重新查询
          </Button>
        )}
      </div>
    </div>
  )
}
export { Loading } from '@/components/loading'
export function Empty({ filtered = false }: { filtered?: boolean }) {
  return (
    <div className="p-12 text-center">
      <p className="font-medium">{filtered ? '没有符合条件的记录' : '暂无记录'}</p>
      {filtered && (
        <p className="mt-1 text-sm text-muted-foreground">调整搜索关键词或筛选条件后重试。</p>
      )}
    </div>
  )
}
// Normal updates are automatic; retain explicit reloading for failed reads and
// uncertain writes, whose recovery callbacks must only run after user review.
export function Refresh({
  onClick,
  busy,
  manual = false,
  errors = [],
}: {
  onClick: () => void
  busy: boolean
} & ({ manual: true; errors?: never } | { manual?: false; errors: unknown[] })) {
  const cache = useQueryClient().getQueryCache()
  const subscribe = useCallback(
    (notify: () => void) => {
      const unsubscribeCache = cache.subscribe(notify)
      const unsubscribeRefresh = subscribeRefresh(notify)
      return () => {
        unsubscribeCache()
        unsubscribeRefresh()
      }
    },
    [cache],
  )
  const readError = useSyncExternalStore(subscribe, () =>
    cache
      .getAll()
      .some(
        (query) =>
          query.isActive() && errors.includes(query.state.error) && queryNeedsReload(query),
      ),
  )
  const review = useSyncExternalStore(subscribeRefresh, recoveryNeeded)
  if (!manual && !readError && !review) return null
  return (
    <Button
      type="button"
      variant="outline"
      onClick={onClick}
      disabled={busy}
      title={
        readError &&
        cache
          .getAll()
          .some(
            (query) =>
              query.isActive() &&
              errors.includes(query.state.error) &&
              query.state.status === 'error' &&
              query.state.data !== undefined,
          )
          ? '更新失败，请重新加载核对'
          : undefined
      }
    >
      <RefreshCw size={16} className={busy ? 'animate-spin' : ''} />
      重新加载
    </Button>
  )
}
export function ContextHelp({
  label,
  children,
  icon: Icon = Info,
}: {
  label: string
  children: ReactNode
  icon?: typeof Info
}) {
  const help = useId()
  return (
    <Popover.Root>
      <Popover.Trigger
        type="button"
        aria-label={label}
        className="inline-flex size-5 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
      >
        <Icon size={15} aria-hidden="true" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          aria-label={label}
          aria-describedby={help}
          align="start"
          sideOffset={6}
          collisionPadding={12}
          className="z-[80] w-max max-w-[min(20rem,calc(100vw-24px))] rounded-md border bg-popover px-3 py-2 text-sm leading-relaxed text-popover-foreground shadow-md"
        >
          <p id={help}>{children}</p>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
export function ClearableInput({
  onClear,
  wrapperClassName = '',
  className = '',
  ...props
}: ComponentProps<typeof Input> & { onClear?: () => void; wrapperClassName?: string }) {
  return (
    <div className={`relative min-w-0 ${wrapperClassName}`}>
      <Input {...props} className={`${className}${onClear ? ' pr-9' : ''}`} />
      {onClear && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="清除搜索"
          className="absolute right-0.5 top-1/2 size-8 -translate-y-1/2 text-muted-foreground"
          onClick={onClear}
        >
          <X size={15} aria-hidden="true" />
        </Button>
      )}
    </div>
  )
}
export function SearchBox({
  value,
  onChange,
  onClear,
  placeholder = '搜索名称或 ID',
  wrapperClassName,
  'aria-label': ariaLabel,
  ...input
}: Omit<ComponentProps<typeof Input>, 'value' | 'onChange'> & {
  value: string
  onChange: (v: string) => void
  onClear?: () => void
  wrapperClassName?: string
}) {
  return (
    <div data-toolbar-search className={cn('relative min-w-0 max-w-64 flex-1', wrapperClassName)}>
      <Search
        size={16}
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-3 z-10 -translate-y-1/2 text-muted-foreground"
      />
      <ClearableInput
        aria-label={ariaLabel ?? placeholder}
        autoComplete="off"
        spellCheck={false}
        {...input}
        onClear={input.disabled ? undefined : onClear}
        className={cn('pl-9', input.className)}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
      />
    </div>
  )
}
export function NativeSelect({
  label,
  value,
  onChange,
  options,
  disabled,
  required,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  options: [string, string, boolean?][]
  disabled?: boolean
  required?: boolean
}) {
  const id = useId()
  return (
    <label className="flex items-center gap-2 text-sm" htmlFor={id}>
      <span className="sr-only">{label}</span>
      <select
        id={id}
        aria-label={label}
        className="native-select"
        aria-required={required}
        disabled={disabled}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {options.map(([v, l, unavailable]) => (
          <option value={v} key={v} disabled={unavailable}>
            {l}
          </option>
        ))}
      </select>
    </label>
  )
}
export function Pager({
  page,
  size,
  total,
  onPage,
  onSize,
}: {
  page: number
  size: number
  total: number
  onPage: (n: number) => void
  onSize?: (n: number) => void
}) {
  const pages = Math.max(1, Math.ceil(total / size))
  return (
    <div className="pager">
      <span className="pager-total">共 {total} 条</span>
      <div className="pager-controls flex items-center gap-2">
        {onSize && (
          <NativeSelect
            label="每页条数"
            value={String(size)}
            onChange={(v) => onSize(Number(v))}
            options={[10, 20, 50, 100].map((n) => [String(n), `${n} 条 / 页`])}
          />
        )}
        <span
          className="pager-position px-2 tabular-nums"
          aria-label={`第 ${page} 页，共 ${pages} 页`}
        >
          {page} / {pages}
        </span>
        <Button
          type="button"
          aria-label="上一页"
          variant="outline"
          size="sm"
          disabled={page <= 1}
          onClick={() => onPage(page - 1)}
        >
          <ChevronLeft className="pager-arrow" aria-hidden="true" size={16} />
          <span className="pager-button-text">上一页</span>
        </Button>
        <Button
          variant="outline"
          type="button"
          aria-label="下一页"
          size="sm"
          disabled={page >= pages}
          onClick={() => onPage(page + 1)}
        >
          <span className="pager-button-text">下一页</span>
          <ChevronRight className="pager-arrow" aria-hidden="true" size={16} />
        </Button>
      </div>
    </div>
  )
}
export function Field({
  spec,
  value,
  onChange,
  keepRequiredMark = false,
  switchHeading,
}: {
  spec: FieldSpec
  value: unknown
  onChange: (v: unknown) => void
  keepRequiredMark?: boolean
  switchHeading?: string
}) {
  const id = useId()
  const hint = id + '-hint'
  const errorId = id + '-error'
  const requiredNumber = spec.kind === 'number' && spec.required && !spec.options
  const empty = value == null || value === ''
  const showRequiredMark = spec.required && (keepRequiredMark || !requiredNumber || empty)
  const [numberEdited, setNumberEdited] = useState(false)
  const missingNumber = requiredNumber && empty && numberEdited && !spec.disabled
  const [showPassword, setShowPassword] = useState(false)
  const control = (
    <div
      className={
        spec.kind === 'boolean'
          ? 'field field-switch'
          : spec.kind === 'json' || spec.kind === 'textarea'
            ? 'field col-span-full'
            : 'field'
      }
    >
      {spec.help ? (
        <div className="flex min-w-0 items-center gap-1.5">
          <Label htmlFor={id}>
            {spec.label}
            {showRequiredMark && <span aria-hidden="true"> *</span>}
          </Label>
          <ContextHelp label={spec.label + '说明'}>{spec.help}</ContextHelp>
        </div>
      ) : (
        <Label htmlFor={id}>
          {spec.label}
          {showRequiredMark && <span aria-hidden="true"> *</span>}
        </Label>
      )}
      {spec.kind === 'boolean' ? (
        <Switch
          id={id}
          aria-label={spec.label}
          aria-describedby={spec.hint ? hint : undefined}
          checked={value === true || value === 1 || value === '1'}
          onCheckedChange={onChange}
          disabled={spec.disabled}
        />
      ) : spec.kind === 'color' ? (
        <div className="flex min-w-0 items-center gap-2">
          <input
            type="color"
            aria-label={spec.label + '取色'}
            className="color-picker"
            disabled={spec.disabled}
            value={/^#[0-9a-f]{6}$/i.test(String(value)) ? String(value) : '#000000'}
            onChange={(e) => onChange(e.target.value)}
          />
          <Input
            id={id}
            aria-label={spec.label}
            value={value == null ? '' : String(value)}
            disabled={spec.disabled}
            required={spec.required}
            className="min-w-0 font-mono"
            aria-describedby={spec.hint ? hint : undefined}
            onChange={(e) => onChange(e.target.value)}
          />
        </div>
      ) : spec.options ? (
        <select
          id={id}
          aria-label={spec.label}
          className="native-select"
          required={spec.required}
          aria-describedby={spec.hint ? hint : undefined}
          value={value == null ? '' : String(value)}
          onChange={(e) => onChange(e.target.value)}
          disabled={spec.disabled}
        >
          {!spec.options.some(([option]) => option === (value == null ? '' : String(value))) && (
            <option value={value == null ? '' : String(value)}>
              {value == null || value === '' ? '未设置' : `当前值：${String(value)}`}
            </option>
          )}
          {spec.options.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      ) : spec.kind === 'json' && spec.jsonEditor !== 'raw' ? (
        <Suspense
          fallback={
            <p role="status" className="text-sm text-muted-foreground">
              正在加载配置表单…
            </p>
          }
        >
          <StructuredField id={id} spec={spec} value={value} onChange={onChange} />
        </Suspense>
      ) : spec.kind === 'json' || spec.kind === 'textarea' ? (
        <textarea
          id={id}
          aria-label={spec.label}
          className={`text-area ${spec.kind === 'json' ? 'font-mono' : ''}`}
          spellCheck={false}
          required={spec.required}
          rows={spec.kind === 'json' ? 8 : 3}
          placeholder={spec.placeholder}
          value={typeof value === 'string' ? value : ''}
          onChange={(e) => onChange(e.target.value)}
          aria-describedby={spec.hint ? hint : undefined}
          disabled={spec.disabled}
        />
      ) : spec.kind === 'datetime' ? (
        <DateTimeField
          id={id}
          label={spec.label}
          value={typeof value === 'string' ? value : ''}
          onChange={onChange}
          required={spec.required}
          disabled={spec.disabled}
          describedBy={spec.hint ? hint : undefined}
          clearLabel={spec.dateClearLabel}
          emptyLabel={spec.dateClearLabel}
        />
      ) : (
        <div className="relative">
          <Input
            id={id}
            aria-label={spec.label}
            type={
              spec.kind === 'time'
                ? 'time'
                : spec.kind === 'email'
                  ? 'email'
                  : spec.kind === 'number'
                    ? 'number'
                    : spec.kind === 'password'
                      ? showPassword
                        ? 'text'
                        : 'password'
                      : 'text'
            }
            required={spec.required}
            autoComplete={spec.autoComplete}
            placeholder={spec.placeholder ?? (requiredNumber ? '请输入数值' : undefined)}
            min={spec.min}
            max={spec.max}
            step={spec.step ?? (spec.integer ? '1' : 'any')}
            disabled={spec.disabled}
            value={value == null ? '' : String(value)}
            onChange={(e) => {
              if (requiredNumber) setNumberEdited(true)
              onChange(
                spec.kind === 'number'
                  ? e.target.value === ''
                    ? null
                    : Number(e.target.value)
                  : e.target.value,
              )
            }}
            onInvalid={(event) => {
              if (!keepRequiredMark || !requiredNumber || !event.currentTarget.validity.valueMissing) return
              event.preventDefault()
              setNumberEdited(true)
              event.currentTarget.focus()
            }}
            aria-invalid={missingNumber || undefined}
            aria-describedby={
              [spec.hint ? hint : '', missingNumber ? errorId : ''].filter(Boolean).join(' ') ||
              undefined
            }
            className={spec.kind === 'password' ? 'pr-11' : undefined}
          />
          {spec.kind === 'password' && (
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="absolute right-0 top-0 h-full w-10"
              disabled={spec.disabled}
              aria-label={(showPassword ? '隐藏' : '显示') + spec.label}
              onClick={() => setShowPassword((value) => !value)}
            >
              {showPassword ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
            </Button>
          )}
        </div>
      )}
      {missingNumber && (
        <span id={errorId} className="text-xs text-destructive" role="alert">
          请输入数值
        </span>
      )}
      {spec.hint && <p id={hint}>{spec.hint}</p>}
    </div>
  )
  return spec.kind === 'boolean' && switchHeading ? (
    <div className="field field-switch-group">
      <span className="font-medium">{switchHeading}</span>
      {control}
    </div>
  ) : control
}
