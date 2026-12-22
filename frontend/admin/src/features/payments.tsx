import { useEditorRead, EditorReadFeedback } from '@/hooks/use-editor-read'
import { paymentCopy } from '@/domain/business-copy'
import { RowActions } from '@/components/row-actions'
import { ToolbarFilters } from '@/components/toolbar-filters'
import { confirmAction } from '@/components/confirm-action'
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { toast } from 'sonner'
import { useSession } from '@/app/session'
import { type RecordData } from '@/api/client'
import {
  paymentList,
  togglePayment,
  sortPayments,
  removePayment,
  flag,
  paymentFeeLabel,
} from '@/domain/payment'
import { upsertRecord } from '@/domain/records'
import { PaymentEditor, readPaymentEditor } from '@/features/payment-editor'
import { useOperation } from '@/hooks/use-operation'
import { useUnsaved } from '@/hooks/use-unsaved'
import { OperationFeedback } from '@/components/editor-dialog'

import {
  PageTitle,
  Refresh,
  SearchBox,
  NativeSelect,
  Pager,
  ErrorBox,
  Loading,
  Empty,
} from '@/components/common'
import { Button } from '@/components/ui/button'
import { ListOrderDialog } from '@/components/list-order-dialog'
import { Badge } from '@/components/ui/badge'
import { Switch } from '@/components/ui/switch'
import {
  Table,
  TableHeader,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
} from '@/components/ui/table'
import { text } from '@/domain/format'
import { useRecordSelection } from '@/hooks/use-record-selection'
import { ListSelectionActions } from '@/components/list-selection-actions'
export function Payments() {
  const { api } = useSession(),
    cache = useQueryClient(),
    operation = useOperation(() => cache.cancelQueries({ queryKey: ['payment-summaries'], exact: true })),
    [search, setSearch] = useState(''),
    [state, setState] = useState('all'),
    [page, setPage] = useState(1),
    [size, setSize] = useState(20),
    [sorting, setSorting] = useState(false)
  const editor = useEditorRead((id, signal) => readPaymentEditor(api, id, signal))
  useUnsaved(false, operation.busy)
  const q = useQuery({ queryKey: ['payment-summaries'], queryFn: () => paymentList(api) }),
    all = q.data ?? [],
    rows = all.filter(
      (r) =>
        (!search ||
          `${r.name} ${r.payment} ${r.id}`.toLowerCase().includes(search.toLowerCase())) &&
        (state === 'all' || flag(r.enable) === (state === 'on')),
    ),
    current = Math.min(page, Math.max(1, Math.ceil(rows.length / size))),
    blocked = operation.busy || operation.reviewRequired
  const [selectionAnchor, setSelectionAnchor] = useState<HTMLDivElement | null>(null)
  const selection = useRecordSelection(
    JSON.stringify([search, state]),
    rows.slice((current - 1) * size, current * size),
    '支付渠道',
    blocked,
  )
  const accept = (r: RecordData) => {
    cache.setQueryData<RecordData[]>(['payment-summaries'], (old) => upsertRecord(old, r))
  }
  async function refresh() {
    const result = await q.refetch()
    if (result.error) throw result.error
    operation.reset()
    selection.clear()
  }
  async function toggle(row: RecordData) {
    if (
      flag(row.enable) &&
      !(await confirmAction({
        title: paymentCopy.pause + '？',
        description:
          '停用「' +
          row.name +
          '」后不能发起新付款，已发起但未确认的付款也可能无法确认。请先处理在途付款。',
        confirmLabel: paymentCopy.pause,
      }))
    )
      return
    await operation.run(() => togglePayment(api, row), accept)
  }
  async function drop(row: RecordData) {
    if (
      await confirmAction({
        title: '删除支付渠道？',
        description: '删除「' + row.name + '」会移除付款确认配置，无法恢复。请先处理在途付款。',
        confirmLabel: '删除支付渠道',
        destructive: true,
      })
    )
      operation.run(
        () => removePayment(api, row),
        (rows) => {
          cache.setQueryData(['payment-summaries'], rows)
          toast.success('已删除渠道')
        },
      )
  }
  return (
    <>
      <PageTitle
        title="支付渠道"
        description=""
        actions={
          <>
            <Refresh
              errors={[q.error]}
              busy={q.isFetching || operation.busy}
              onClick={() => {
                refresh().catch((e) => toast.error(e.message))
              }}
            />
            <Button
              type="button"
              variant="outline"
              disabled={blocked || q.isFetching || !!search || state !== 'all' || all.length < 2}
              onClick={() => setSorting(true)}
            >
              调整顺序
            </Button>
            <Button disabled={blocked || editor.pending} onClick={() => void editor.open(null)}>
              <Plus size={16} />
              新增渠道
            </Button>
          </>
        }
      />
      <OperationFeedback operation={operation} />
      <EditorReadFeedback {...editor} />
      <section className="data-panel">
        <div className="toolbar toolbar-filters-first">
          <ToolbarFilters active={Number(state !== 'all')}>
            <NativeSelect
              label="收款状态"
              value={state}
              onChange={(v) => {
                setState(v)
                setPage(1)
              }}
              options={[
                ['all', '全部状态'],
                ['on', paymentCopy.active],
                ['off', paymentCopy.inactive],
              ]}
            />
          </ToolbarFilters>
          <SearchBox
            value={search}
            onChange={(v) => {
              setSearch(v)
              setPage(1)
            }}
            placeholder="搜索名称、网关或 ID"
          />
          <div
            ref={setSelectionAnchor}
            className="selection-anchor ml-auto flex w-72 max-w-full shrink-0 items-center justify-end"
          />
        </div>
        <ListSelectionActions
          anchor={selectionAnchor}
          selection={selection}
          noun="支付渠道"
          disabled={blocked}
          columns={[
            ['id', 'ID'],
            ['name', '名称'],
            ['payment', '网关'],
            ['enable', '收款状态'],
          ]}
          load={() => paymentList(api)}
          onChanged={() => q.refetch()}
          actions={[
            {
              label: paymentCopy.allow,
              eligible: (r) => !flag(r.enable),
              run: (r) => togglePayment(api, r),
              warning: '开放后用户结算时可以选择这些支付方式。',
            },
            {
              label: paymentCopy.pause,
              eligible: (r) => flag(r.enable),
              run: (r) => togglePayment(api, r),
            },
            {
              label: '删除渠道',
              run: (r) => removePayment(api, r),
              warning: '删除所选支付渠道，此操作无法恢复。',
            },
          ]}
        />
        {q.isPending ? (
          <Loading />
        ) : q.isLoadingError ? (
          <ErrorBox error={q.error} />
        ) : !rows.length ? (
          <Empty filtered={!!search || state !== 'all'} />
        ) : (
          <Table
            columns={['text', 'status', 'text', 'text', 'number', 'text', 'actions']}
            selection={selection.table}
          >
            <TableHeader>
              <TableRow>
                {['ID', '收款状态', '名称', '支付网关', '手续费', '通知地址', '操作'].map((t) => (
                  <TableHead key={t}>{t}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.slice((current - 1) * size, current * size).map((r) => (
                <TableRow key={String(r.id)} selectionKey={String(r.id)}>
                  <TableCell className="w-20 text-muted-foreground">{text(r.id)}</TableCell>
                  <TableCell>
                    <Switch
                      aria-label={r.name + ' 收款状态'}
                      checked={flag(r.enable)}
                      disabled={blocked || q.isRefetchError}
                      onCheckedChange={() => void toggle(r)}
                    />
                  </TableCell>
                  <TableCell>
                    <strong className="font-medium">{text(r.name)}</strong>
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline">{text(r.payment)}</Badge>
                  </TableCell>
                  <TableCell>
                    {paymentFeeLabel(r.handling_fee_fixed, r.handling_fee_percent)}
                  </TableCell>
                  <TableCell className="min-w-64 max-w-80 whitespace-normal">
                    <span className="block font-mono text-xs break-all text-muted-foreground">
                      {text(r.notify_url)}
                    </span>
                  </TableCell>
                  <TableCell className="row-actions-cell">
                    <RowActions
                      label={'渠道 ' + r.name + ' 更多操作'}
                      disabled={blocked}
                      actions={[
                        {
                          label: '编辑信息',
                          run: () => void editor.open(r.id),
                          disabled: blocked || editor.pending,
                        },
                        { label: '删除渠道', run: () => drop(r) },
                      ]}
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {!q.isLoadingError && (
          <Pager
            page={current}
            size={size}
            total={rows.length}
            onPage={setPage}
            onSize={(v) => {
              setSize(v)
              setPage(1)
            }}
          />
        )}
      </section>
      {sorting && (
        <ListOrderDialog
          title="调整支付渠道顺序"
          items={all}
          load={() => paymentList(api)}
          save={(original, ids) => sortPayments(api, original, ids)}
          onSaved={(rows) => {
            cache.setQueryData(['payment-summaries'], rows)
            selection.clear()
          }}
          onClose={() => setSorting(false)}
        />
      )}
      {editor.record && (
        <PaymentEditor
          loaded={editor.record}
          onClose={editor.close}
          onSaved={accept}
          onRefresh={refresh}
        />
      )}
    </>
  )
}
