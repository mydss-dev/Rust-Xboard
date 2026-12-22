import { useQuery } from '@tanstack/react-query'
import { Megaphone, ChevronRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import { getNotices } from '@/lib/api/services/knowledge'

export function Announcements() {
  const query = useQuery({ queryKey: ['notices'], queryFn: getNotices, staleTime: 60_000 })
  const latest = [...(query.data ?? [])].sort((a,b)=>(b.created_at??0)-(a.created_at??0))[0]
  if (query.isPending) return <section className='px-4 lg:px-6' aria-label='服务公告'><div className='announcement-banner announcement-loading' role='status' aria-label='正在加载公告'/></section>
  if (query.isError || !latest) return null
  return <section className='px-4 lg:px-6' aria-label='服务公告'>
    <div className='announcement-banner'>
      <Megaphone className='size-[18px] shrink-0 text-primary' aria-hidden='true'/>
      <Link className='announcement-latest' to={'/announcements?id='+encodeURIComponent(latest.id)} title={latest.title}><span>{latest.title}</span></Link>
      <Link className='announcement-all' to='/announcements' aria-label='全部公告'>全部<ChevronRight className='size-3.5'/></Link>
    </div>
  </section>
}
