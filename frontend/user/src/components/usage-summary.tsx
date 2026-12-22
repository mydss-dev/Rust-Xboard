import { Link } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import { trafficWindow } from '@/lib/traffic'
import { formatBytes } from '@/lib/format'
import type { TrafficLog } from '@/lib/api/types'
export function UsageSummary({logs,pending,error}:{logs:TrafficLog[];pending:boolean;error:boolean}){
 const days=trafficWindow(logs,7),reported=days.filter(day=>day.total!=null),sum=reported.reduce((n,day)=>n+(day.total??0),0)
 return <Link to='/usage' className='ios-group usage-summary'><div><span className='text-sm font-medium'>最近一周用量</span><p className='mt-1 text-xs text-muted-foreground'>{pending?'正在加载…':error?'记录暂不可用':reported.length?formatBytes(sum)+' · '+reported.length+' 天有记录':'暂无上报记录'}</p></div><span className='inline-flex items-center gap-1 text-sm text-primary'>用量明细<ChevronRight className='size-4'/></span></Link>
}
