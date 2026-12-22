import { IosStatGrid } from '@/components/ios-stat-grid'
import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Activity, CircleOff, LayoutGrid, List, RefreshCw, ServerCog, HelpCircle } from 'lucide-react'
import { PageHeader } from '@/components/page-header'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { getNodeStatuses } from '@/lib/api/services/node-status'
import type { NodeStatus } from '@/lib/api/types'
import { appConfig } from '@/lib/config'
import { getFlagAsset, getRegionBadgeFromText, type FlagCode, type RegionBadge } from '@/lib/flags'
import { useIsMobile } from '@/hooks/use-mobile'
import { formatDateTime } from '@/lib/format'

type NodeFilter = 'all' | 'online' | 'offline' | 'tagged'
type NodeSort = 'status' | 'name' | 'rate' | 'checked'
type NodeViewMode = 'card' | 'list'

const filterOptions: Array<{ key: NodeFilter; label: string }> = [
  { key: 'all', label: '全部' },
  { key: 'online', label: '在线' },
  { key: 'offline', label: '离线' },
  { key: 'tagged', label: '有标签' },
]

const sortOptions: Array<{ key: NodeSort; label: string }> = [
  { key: 'status', label: '按状态排序' },
  { key: 'name', label: '按名称排序' },
  { key: 'rate', label: '按倍率排序' },
  { key: 'checked', label: '按检测时间排序' },
]

function getProtocolLabel(node: NodeStatus) {
  const protocol = (node.group ?? '').toLowerCase()

  switch (protocol) {
    case 'shadowsocks':
      return 'Shadowsocks'
    case 'vless':
      return 'VLESS'
    case 'vmess':
      return 'VMess'
    case 'trojan':
      return 'Trojan'
    case 'hysteria':
      return 'Hysteria'
    case 'hysteria2':
      return 'Hysteria 2'
    case 'tuic':
      return 'TUIC'
    case 'wireguard':
      return 'WireGuard'
    case 'ssh':
      return 'SSH'
    default:
      return node.group ?? '未标注协议'
  }
}

function getRegionBadge(node: NodeStatus): RegionBadge | null {
  return getRegionBadgeFromText(`${node.location ?? ''} ${node.name}`)
}

function RegionFlag({ code, label, className = 'h-7 w-9' }: { code: FlagCode; label: string; className?: string }) {
  return (
    <span
      className={`inline-flex shrink-0 overflow-hidden rounded-[8px] border border-black/8 bg-card shadow-[0_8px_24px_rgba(15,23,42,0.08)] ring-1 ring-black/5 dark:border-white/10 dark:bg-white/8 dark:shadow-none dark:ring-white/10 ${className}`}
      aria-label={label}
      title={label}
    >
      <img src={getFlagAsset(code)} alt='' className='block h-full w-full object-cover' loading='lazy' aria-hidden='true' />
    </span>
  )
}

function stripLeadingFlagEmoji(name: string) {
  return name.replace(/^[\u{1F1E6}-\u{1F1FF}]{2}\s*/u, '').trim()
}

function formatNodeDisplayName(name: string) {
  return stripLeadingFlagEmoji(name)
    .replace(/Ai/g, 'AI')
    .replace(/(\d+(?:\.\d+)?)倍/g, '$1 倍')
    .replace(/专线-(\d+)/g, '专线 $1')
    .replace(/专线(\d+)-(\d+)/g, '专线 $1-$2')
    .replace(/[_-]/g, ' · ')
    .replace(/\s+/g, ' ')
    .replace(/ · {2}/g, ' · ')
    .trim()
}

function getNodeLocationText(node: NodeStatus) {
  if (node.location?.trim()) return node.location.trim()
  return getRegionBadge(node)?.label ?? '地区待补充'
}

function getNodeStatusLabel(node: NodeStatus) {
  return node.online === true ? '在线' : node.online === false ? '离线' : '未知'
}

function formatRate(rate?: number | null) {
  if (rate == null) return '--'
  return `${rate.toFixed(2)} x`
}

function matchesFilter(node: NodeStatus, filter: NodeFilter) {
  switch (filter) {
    case 'online':
      return node.online===true
    case 'offline':
      return node.online === false
    case 'tagged':
      return Boolean(node.tags?.length)
    default:
      return true
  }
}

function sortNodes(nodes: NodeStatus[], sortBy: NodeSort) {
  return [...nodes].sort((a, b) => {
    switch (sortBy) {
      case 'name':
        return a.name.localeCompare(b.name, 'zh-CN')
      case 'rate':
        return (a.rate ?? Number.POSITIVE_INFINITY) - (b.rate ?? Number.POSITIVE_INFINITY)
      case 'checked':
        return (b.last_checked ?? 0) - (a.last_checked ?? 0)
      case 'status':
      default:
        if(a.online!==b.online) return (a.online===true?0:a.online===false?1:2)-(b.online===true?0:b.online===false?1:2)
        return a.name.localeCompare(b.name, 'zh-CN')
    }
  })
}

export function NodeStatusPage() {
  const isMobile=useIsMobile()
  const [keyword, setKeyword] = useState('')
  const [filter, setFilter] = useState<NodeFilter>('all')
  const [sortBy, setSortBy] = useState<NodeSort>('status')
  const [viewMode, setViewMode] = useState<NodeViewMode>('card')

  const nodeStatusQuery = useQuery({
    queryKey: ['node-status'],
    queryFn: getNodeStatuses,
    refetchInterval: appConfig.nodeStatus.refreshIntervalMs,
    refetchIntervalInBackground: true,
  })

  const nodes = useMemo(() => sortNodes(nodeStatusQuery.data ?? [], sortBy), [nodeStatusQuery.data, sortBy])
  const search = keyword.trim().toLowerCase()
  const filteredNodes = useMemo(
    () =>
      nodes.filter((node) => {
        const text = [formatNodeDisplayName(node.name), getNodeLocationText(node), getProtocolLabel(node), node.network ?? '', ...(node.tags ?? [])]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
        return matchesFilter(node, filter) && (!search || text.includes(search))
      }),
    [filter, nodes, search],
  )

  const onlineCount = nodes.filter((node) => node.online===true).length
  const offlineCount = nodes.filter((node) => node.online===false).length
  const unknownCount = nodes.filter((node) => node.online==null).length

  const effectiveView=isMobile?'list':viewMode
  return <div className='ios-page node-page'>
    <PageHeader title='节点状态' meta={Math.round(appConfig.nodeStatus.refreshIntervalMs/1000)+'s 自动刷新'}/>
    <div className='space-y-5 px-4 lg:px-6'>
      {isMobile?<dl className='node-status-summary ios-group' aria-label='节点概况'>{[{label:'总数',value:nodes.length,tone:'total'},{label:'在线',value:onlineCount,tone:'online'},{label:'离线',value:offlineCount,tone:'offline'},{label:'未知',value:unknownCount,tone:'unknown'}].map(item=><div key={item.tone} className={'node-overview-'+item.tone+(item.tone==='offline'&&item.value>0?' has-alert':'')}><dt>{item.label}</dt><dd>{nodeStatusQuery.isSuccess?item.value:'—'}</dd></div>)}</dl>:<IosStatGrid items={[{label:'节点总数',icon:<ServerCog/>,value:nodeStatusQuery.isSuccess?nodes.length:'—'},{label:'在线',icon:<Activity/>,value:nodeStatusQuery.isSuccess?onlineCount:'—'},{label:'离线',icon:<CircleOff/>,value:nodeStatusQuery.isSuccess?offlineCount:'—'},{label:'状态未知',icon:<HelpCircle/>,value:nodeStatusQuery.isSuccess?unknownCount:'—'}]}/>}
      <div className='node-tools'><Input aria-label='搜索节点' value={keyword} onChange={e=>setKeyword(e.target.value)} placeholder='搜索节点、协议或标签'/>{!isMobile&&<Select value={sortBy} onValueChange={value=>setSortBy(value as NodeSort)}><SelectTrigger aria-label='节点排序'><SelectValue/></SelectTrigger><SelectContent>{sortOptions.map(item=><SelectItem key={item.key} value={item.key}>{item.label}</SelectItem>)}</SelectContent></Select>}<Button variant='outline' size='icon' aria-label='立即刷新' disabled={nodeStatusQuery.isFetching} onClick={()=>void nodeStatusQuery.refetch()}><RefreshCw className='size-4'/></Button></div>
      {isMobile?<div className='node-mobile-filters'><Select value={filter} onValueChange={value=>setFilter(value as NodeFilter)}><SelectTrigger aria-label='节点筛选'><SelectValue/></SelectTrigger><SelectContent>{filterOptions.map(item=><SelectItem key={item.key} value={item.key}>{item.label==='全部'?'全部节点':item.label}</SelectItem>)}</SelectContent></Select><Select value={sortBy} onValueChange={value=>setSortBy(value as NodeSort)}><SelectTrigger aria-label='节点排序'><SelectValue/></SelectTrigger><SelectContent>{sortOptions.map(item=><SelectItem key={item.key} value={item.key}>{item.label}</SelectItem>)}</SelectContent></Select></div>:<div className='flex min-w-0 items-center justify-between gap-3'><div className='ios-filter flex gap-1'>{filterOptions.map(item=><Button key={item.key} variant={filter===item.key?'secondary':'ghost'} onClick={()=>setFilter(item.key)}>{item.label}</Button>)}</div><div className='node-view-switch'><Button size='icon' variant={viewMode==='card'?'secondary':'ghost'} aria-label='卡片视图' aria-pressed={viewMode==='card'} onClick={()=>setViewMode('card')}><LayoutGrid className='size-4'/></Button><Button size='icon' variant={viewMode==='list'?'secondary':'ghost'} aria-label='列表视图' aria-pressed={viewMode==='list'} onClick={()=>setViewMode('list')}><List className='size-4'/></Button></div></div>}
      {nodeStatusQuery.isError?<div className='ios-inline-error' role='alert'>节点信息加载失败<Button variant='ghost' onClick={()=>void nodeStatusQuery.refetch()}>重试</Button></div>:nodeStatusQuery.isPending?<p role='status' className='text-sm text-muted-foreground'>正在获取节点…</p>:!filteredNodes.length?<p className='py-8 text-center text-sm text-muted-foreground'>暂无符合条件的节点</p>:<div className={effectiveView==='card'?'node-card-grid':'ios-group node-compact-list'}>{filteredNodes.map(node=>{
        const region=getRegionBadge(node)
        const heading=<div className='flex min-w-0 items-center gap-3'>{region&&<RegionFlag code={region.code} label={region.label} className='h-6 w-8'/>}<h2 className='min-w-0 flex-1 break-words text-[15px] font-medium'>{formatNodeDisplayName(node.name)}</h2><Badge variant={node.online===true?'success':node.online===false?'warning':'secondary'}>{getNodeStatusLabel(node)}</Badge></div>
        const extra=<><p>{getNodeLocationText(node)} · {getProtocolLabel(node)}{node.network?' · '+node.network:''}</p>{node.last_checked&&<p className='mt-1'>检测时间 {formatDateTime(node.last_checked)}</p>}{!!node.tags?.length&&<p className='mt-1 break-words'>{node.tags.join(' · ')}</p>}{node.remarks&&<p className='mt-1 whitespace-pre-wrap break-words'>{node.remarks}</p>}</>
        return effectiveView==='card'?<Card key={node.id} className='node-card'><CardContent>{heading}<p className='my-4 text-lg font-semibold tabular-nums'>{formatRate(node.rate)} <span className='text-xs font-normal text-muted-foreground'>流量倍率</span></p><div className='text-xs leading-6 text-muted-foreground'>{extra}</div></CardContent></Card>:<article key={node.id} className='node-compact-row'>{heading}<div className='mt-1.5 flex flex-wrap items-center justify-between gap-x-3 text-xs text-muted-foreground'><span>{getNodeLocationText(node)} · {getProtocolLabel(node)}</span><span className='tabular-nums'>倍率 {formatRate(node.rate)}</span></div>{(!!node.tags?.length||node.last_checked||node.remarks||node.network)&&<details className='node-more'><summary>更多信息</summary><div className='pb-1 text-xs leading-6 text-muted-foreground'>{extra}</div></details>}</article>
      })}</div>}
      {unknownCount>0&&<p className='text-xs leading-5 text-muted-foreground'>“未知”表示暂未获取到在线检测结果。</p>}
    </div>
  </div>
}
