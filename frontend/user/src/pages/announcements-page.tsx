import { useAppNavigation,usePageState } from '@/features/navigation/navigation-context'
import { useEffect, useMemo, useRef } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { ChevronRight, Search, Megaphone } from 'lucide-react'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { RichText } from '@/components/rich-text'
import { getNotices } from '@/lib/api/services/knowledge'
import { formatDateTime } from '@/lib/format'

function excerpt(content: string) {
  const parsed = new DOMParser().parseFromString(content,'text/html')
  parsed.querySelectorAll('script,style').forEach(node=>node.remove())
  return (parsed.body.textContent ?? '').replace(/\s+/g,' ').trim()
}
export function AnnouncementsPage() {
  const query=useQuery({queryKey:['notices'],queryFn:getNotices})
  const [params]=useSearchParams()
  const {back}=useAppNavigation()
  const selectedId=params.get('id')
  const [search,setSearch]=usePageState('search','')
  const headingRef=useRef<HTMLHeadingElement>(null)
  const listScroll=useRef(0)
  const notices=useMemo(()=>[...(query.data??[])].sort((a,b)=>(b.created_at??0)-(a.created_at??0)).map(item=>({...item,excerpt:excerpt(item.content)})),[query.data])
  const filtered=notices.filter(item=>(item.title+' '+item.excerpt).toLowerCase().includes(search.trim().toLowerCase()))
  const selected=selectedId ? notices.find(item=>String(item.id)===selectedId) : filtered[0]
  useEffect(()=>{
    if(!window.matchMedia('(max-width:1199px)').matches)return
    if(selectedId){window.scrollTo({top:0,behavior:'instant'});headingRef.current?.focus({preventScroll:true})}
    else window.scrollTo({top:listScroll.current,behavior:'instant'})
  },[selectedId,selected?.id])
  const clearSelection=back
  return <div className={'ios-page announcements-page '+(selectedId?'has-selection':'')}>
    <PageHeader title='全部公告'/>
    <div className='px-4 lg:px-6'>
      {query.isError?<div className='ios-inline-error' role='alert'>公告加载失败<Button variant='ghost' onClick={()=>void query.refetch()}>重试</Button></div>:query.isPending?<p className='py-6 text-sm text-muted-foreground' role='status'>正在加载公告…</p>:!notices.length?<div className='notice-empty ios-group'><Megaphone className='size-6 text-muted-foreground'/><p>暂无公告</p><span>服务通知会显示在这里。</span></div>:<div className='notice-workspace'>
        <section className='notice-list-panel' aria-label='公告列表'>
          <div className='relative'><Search className='absolute left-3 top-3.5 size-4 text-muted-foreground'/><Input className='pl-9' value={search} aria-label='搜索公告' placeholder='搜索公告' onChange={event=>setSearch(event.target.value)}/></div>
          <p className='px-1 text-xs text-muted-foreground'>{filtered.length} 条公告</p>
          <div className='ios-group notice-list'>{filtered.length?filtered.map(item=><Link key={item.id} className={'notice-list-row '+(selected?.id===item.id?'is-selected':'')} aria-current={String(item.id)===selectedId?'true':undefined} to={'/announcements?id='+encodeURIComponent(item.id)} onClick={()=>{listScroll.current=window.scrollY}}>
            <div className='flex items-start justify-between gap-3'><h2>{item.title}</h2><ChevronRight className='size-4 shrink-0 text-muted-foreground'/></div>
            {item.created_at&&<time>{formatDateTime(item.created_at)}</time>}
            {item.excerpt&&<p>{item.excerpt}</p>}
          </Link>):<p className='p-5 text-sm text-muted-foreground'>未找到相关公告</p>}</div>
        </section>
        <article className='notice-reader ios-group' aria-label='公告正文'>
          {selected?<><header><h2 ref={headingRef} tabIndex={-1}>{selected.title}</h2>{selected.created_at&&<time>{formatDateTime(selected.created_at)}</time>}</header><div className='notice-reading-body'><RichText content={selected.content}/></div></>:<div className='notice-empty'><h2 ref={headingRef} tabIndex={-1}>{selectedId?'公告不存在或已移除':'选择一条公告阅读'}</h2>{selectedId&&<Button variant='outline' onClick={clearSelection}>返回公告列表</Button>}</div>}
        </article>
      </div>}
    </div>
  </div>
}
