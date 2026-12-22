import { Link } from '@tanstack/react-router'
import { CodeValue } from '@/components/code-value'
import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useSession } from '@/app/session'
import {
  couponOrderQuery,
  couponUsagePage,
  couponLabels,
  couponUsageUsers,
  recentCouponDays,
  resolveCouponOrderSearch,
  type CouponReportFilters,
} from '@/domain/coupon-reports'
import { orderStatuses } from '@/domain/order'
import { date } from '@/domain/format'
import {
  SearchBox,
  ErrorBox,
  Loading,
  Empty,
  NativeSelect,
  Pager,
  Refresh,
} from '@/components/common'
import { StatisticsRangeToolbar } from '@/components/statistics-parts'
import { ContextHelp } from '@/components/common'
import { Button } from '@/components/ui/button'
import {
  Table,
  TableHeader,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
} from '@/components/ui/table'

export function CouponUsage({
  couponId,
  initial,
  onApplied,
}: {
  couponId: string
  initial?: CouponReportFilters
  onApplied: (filters: CouponReportFilters) => void
}) {
  const { api } = useSession()
  const [applied, setApplied] = useState<CouponReportFilters>(() => ({
    ...recentCouponDays(30),
    userId: '',
    status: 'all',
    ...initial,
    couponId,
  }))
  const [draft, setDraft] = useState(applied),
    [error, setError] = useState<unknown>(null),
    [keyword, setKeyword] = useState(''),
    [searching, setSearching] = useState(false),
    [lookupFailed, setLookupFailed] = useState(false)
  const [page, setPage] = useState(1),
    [size, setSize] = useState(20)
  const defaultDates = recentCouponDays(30)
  const datePreset =
    ([7, 15, 30] as const).find((days) => {
      const range = recentCouponDays(days)
      return range.start === applied.start && range.end === applied.end
    }) ?? 'custom'
  const query = useQuery({
    queryKey: ['coupon-reports', 'usages', applied, page, size],
    queryFn: ({ signal }) => couponUsagePage(api, applied, page, size, signal),
    retry: false,
    refetchOnWindowFocus: false,
  })
  const rows = query.data?.rows ?? []
  const total = query.data?.total ?? 0
  const ids = [...new Set(rows.map((row) => row.couponId))].sort((a, b) => a - b)
  const userIds = [...new Set(rows.map((row) => row.userId))].sort((a, b) => a - b)
  const labels = useQuery({
    queryKey: ['coupon-labels', ids],
    queryFn: ({ signal }) => couponLabels(api, ids, signal),
    enabled: ids.length > 0,
    retry: false,
  })
  const users = useQuery({
    queryKey: ['coupon-usage-users', userIds],
    queryFn: ({ signal }) => couponUsageUsers(api, userIds, signal),
    enabled: userIds.length > 0,
    retry: false,
  })
  useEffect(() => {
    if (query.data && page > Math.max(1, Math.ceil(total / size)))
      setPage(Math.max(1, Math.ceil(total / size)))
  }, [query.data, page, size, total])
  function apply(next: CouponReportFilters) {
    try {
      const clean = { ...next, couponId: next.couponId.trim(), userId: next.userId.trim() }
      couponOrderQuery(clean, 1, size)
      setError(null)
      setLookupFailed(false)
      setDraft(clean)
      setApplied(clean)
      onApplied(clean)
      setPage(1)
    } catch (e) {
      setError(e)
    }
  }
  async function submit() {
    if (searching) return
    if (!keyword.trim()) {
      apply(draft)
      return
    }
    setSearching(true)
    setError(null)
    setLookupFailed(false)
    try {
      couponOrderQuery(draft, 1, size)
      const filter = await resolveCouponOrderSearch(api, keyword)
      apply({ ...draft, ...filter })
      setKeyword('')
    } catch (e) {
      setError(e)
      setLookupFailed(true)
    } finally {
      setSearching(false)
    }
  }
  return (
    <>
      <StatisticsRangeToolbar
        key={applied.start + ':' + applied.end}
        label="用券日期"
        inputType="date"
        defaultPreset={datePreset}
        range={applied}
        recent={recentCouponDays}
        apply={(range) => {
          if (!searching) apply({ ...draft, ...range })
        }}
      >
        <Refresh
          errors={[query.error]}
          busy={query.isFetching}
          onClick={() => void query.refetch()}
        />
      </StatisticsRangeToolbar>
      <form
        className="toolbar rounded-lg border"
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <NativeSelect
          label="用券订单状态"
          disabled={searching}
          value={draft.status}
          onChange={(status) => apply({ ...applied, status })}
          options={[
            ['all', '全部状态'],
            ...orderStatuses.map((name, i): [string, string] => [String(i), name]),
          ]}
        />
        <div className="toolbar-query-pair">
          <SearchBox
            wrapperClassName="min-w-0 flex-1"
            aria-label="按优惠码、用户邮箱或 ID 查询"
            placeholder="优惠码、用户邮箱或 ID"
            title="纯数字优惠码用「码:」开头；优惠券 ID 用「券#」开头"
            value={keyword}
            onChange={setKeyword}
            onClear={
              keyword
                ? () => {
                    setKeyword('')
                    setError(null)
                    setLookupFailed(false)
                  }
                : undefined
            }
            maxLength={257}
            disabled={searching}
          />
          <Button variant="outline" type="submit" className="shrink-0" disabled={searching}>
            {searching ? '查询中…' : '查询'}
          </Button>
        </div>
        {(applied.couponId ||
          applied.userId ||
          applied.status !== 'all' ||
          applied.start !== defaultDates.start ||
          applied.end !== defaultDates.end) && (
          <Button
            type="button"
            variant="ghost"
            disabled={searching}
            onClick={() => {
              setKeyword('')
              apply({ ...recentCouponDays(30), couponId: '', userId: '', status: 'all' })
            }}
          >
            清除筛选
          </Button>
        )}
      </form>
      {(applied.couponId || applied.userId) && (
        <div className="my-3 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          {applied.couponId && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={searching}
              aria-label="取消优惠券筛选"
              onClick={() => apply({ ...draft, couponId: '' })}
            >
              优惠券 #{applied.couponId} ×
            </Button>
          )}
          {applied.userId && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={searching}
              aria-label="取消用户筛选"
              onClick={() => apply({ ...draft, userId: '' })}
            >
              用户 #{applied.userId} ×
            </Button>
          )}
        </div>
      )}

      {error !== null && <ErrorBox error={error} />}
      {lookupFailed ? null : searching || query.isPending || query.isFetching ? (
        <Loading />
      ) : query.isError ? (
        <ErrorBox error={query.error} retry={() => void query.refetch()} />
      ) : (
        <section className="data-panel">
          {labels.error && <ErrorBox error={labels.error} retry={() => void labels.refetch()} />}
          {users.error && <ErrorBox error={users.error} retry={() => void users.refetch()} />}
          {!rows.length ? (
            <Empty filtered />
          ) : (
            <Table columns={['text', 'text', 'text', 'text']}>
              <TableHeader>
                <TableRow>
                  <TableHead>用户</TableHead>
                  <TableHead>优惠券</TableHead>
                  <TableHead>
                    <span className="inline-flex items-center gap-1">
                      用券时间
                      <ContextHelp label="用券时间说明">
                        用券时间以应用优惠券的订单创建时间为准。待支付和已取消记录不代表成交；点订单号可看详情。
                      </ContextHelp>
                    </span>
                  </TableHead>
                  <TableHead>订单号</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => {
                  const coupon = labels.data?.[row.couponId]
                  return (
                    <TableRow key={row.id}>
                      <TableCell className="max-w-64 whitespace-normal break-all">
                        {users.data?.[row.userId] || '用户 #' + row.userId}
                      </TableCell>
                      <TableCell>
                        <div className="font-medium">
                          {coupon?.name || '优惠券 #' + row.couponId}
                        </div>
                        {coupon?.code && (
                          <CodeValue value={coupon.code} label={'优惠码 #' + row.couponId} />
                        )}
                      </TableCell>
                      <TableCell>{date(row.createdAt)}</TableCell>
                      <TableCell className="max-w-64 whitespace-normal break-all font-mono text-xs">
                        <Link
                          to="/orders"
                          search={{ order_id: row.id }}
                          className="font-medium text-primary underline-offset-4 hover:underline"
                        >
                          {row.tradeNo}
                        </Link>
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          )}
          <Pager
            page={page}
            size={size}
            total={total}
            onPage={setPage}
            onSize={(n) => {
              setSize(n)
              setPage(1)
            }}
          />
        </section>
      )}
    </>
  )
}
