import { useIsMobile } from '@/hooks/use-mobile'
import { clientGuides as tutorials } from '@/lib/client-guides'
import { usePageState } from '@/features/navigation/navigation-context'
import { RichText } from '@/components/rich-text'
import { useEffect, useMemo, useRef, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Search, ChevronRight } from 'lucide-react'
import { Link,useLocation,useNavigate,useSearchParams } from 'react-router-dom'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  getKnowledgeArticleDetail,
  getKnowledgeArticles,
} from '@/lib/api/services/knowledge'
import { formatDateTime } from '@/lib/format'
import type { KnowledgeArticle } from '@/lib/api/types'


function getErrorMessage(error: unknown, fallback: string) {
  if (typeof error === 'object' && error !== null) {
    const maybeResponse = 'response' in error ? (error as { response?: { data?: { message?: unknown } } }).response : undefined
    const message = maybeResponse?.data?.message
    if (typeof message === 'string' && message.trim()) return message

    const directMessage = 'message' in error ? (error as { message?: unknown }).message : undefined
    if (typeof directMessage === 'string' && directMessage.trim()) return directMessage
  }

  return fallback
}

function renderInlineKnowledgeText(text: string) {
  const pattern = /\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g
  const nodes: Array<string | ReactNode> = []
  let lastIndex = 0
  let match: RegExpExecArray | null

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index))
    }

    nodes.push(
      <a
        key={`${match[2]}-${match.index}`}
        href={match[2]}
        target='_blank'
        rel='noreferrer'
        className='font-medium text-primary underline underline-offset-4 hover:opacity-80'
      >
        {match[1]}
      </a>,
    )

    lastIndex = pattern.lastIndex
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex))
  }

  return nodes.length > 0 ? nodes : text
}

function renderKnowledgeBody(body?: string) {
  if (!body?.trim()) return '该文档暂无正文内容。'

  if(/<[a-z][\s\S]*>/i.test(body))return <RichText content={body}/>
  const lines = body.split(/\r?\n/)

  return (
    <div className='knowledge-body space-y-3'>
      {lines.map((rawLine, index) => {
        const line = rawLine.trim()

        if (!line) {
          return <div key={`space-${index}`} className='h-2' />
        }

        if (line === '---') {
          return <div key={`divider-${index}`} className='my-1 border-t border-border dark:border-border/70' />
        }

        if (/^[^[]+[：:]$/.test(line)) {
          return (
            <div key={`heading-${index}`} className='pt-1 text-sm font-semibold text-foreground dark:text-foreground'>
              {line}
            </div>
          )
        }

        return (
          <p key={`line-${index}`} className='text-sm leading-7 text-foreground dark:text-muted-foreground'>
            {renderInlineKnowledgeText(line)}
          </p>
        )
      })}
    </div>
  )
}

export function KnowledgePage() {
  const mobile = useIsMobile()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const { hash } = useLocation()
  const listScroll = useRef(0)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const guide = tutorials.find(item => '#' + item.id === hash)
  const [search, setSearch] = usePageState('search', '')
  const [category, setCategory] = usePageState('category', 'all')
  const knowledge = useQuery({ queryKey: ['knowledge-articles'], queryFn: getKnowledgeArticles })
  const articles = useMemo(() => knowledge.data ?? [], [knowledge.data])
  const matchingArticles = articles.filter(article => article.title.toLowerCase().includes(search.trim().toLowerCase()))
  const articleGroups = useMemo(() => {
    const groups = new Map<string, KnowledgeArticle[]>()
    for (const article of matchingArticles) {
      const label = article.category?.trim() || '其他'
      groups.set(label, [...(groups.get(label) ?? []), article])
    }
    return [...groups.entries()]
  }, [matchingArticles])
  const matchingTutorials = tutorials.filter(doc => (category === 'all' || doc.tag === category) && (doc.title + ' ' + doc.platform).toLowerCase().includes(search.trim().toLowerCase()))
  const value = params.get('article')
  const explicitId = value && /^\d+$/.test(value) ? Number(value) : null
  const selectedId = explicitId ?? (!mobile && !guide ? matchingArticles[0]?.id ?? null : null)
  const detail = useQuery({ queryKey: ['knowledge-article-detail', selectedId], queryFn: () => getKnowledgeArticleDetail(selectedId!), enabled: selectedId != null })
  useEffect(() => {
    if (!guide) return
    setSearch(''); setCategory('all')
    if (!mobile) return
    let second = 0
    const frame = requestAnimationFrame(() => { second = requestAnimationFrame(() => {
      const element = document.getElementById(guide.id) as HTMLDetailsElement | null
      if (element) { element.open = true; element.scrollIntoView({ block: 'start', behavior: 'instant' }) }
    }) })
    return () => { cancelAnimationFrame(frame); cancelAnimationFrame(second) }
  }, [guide, mobile, setSearch, setCategory])
  useEffect(()=>{
    if(!mobile)return
    if(explicitId!=null){window.scrollTo({top:0,behavior:'instant'});headingRef.current?.focus({preventScroll:true})}
    else window.scrollTo({top:listScroll.current,behavior:'instant'})
  },[explicitId,mobile])
  function openArticle(article: KnowledgeArticle) { listScroll.current=window.scrollY; navigate('/knowledge?article=' + article.id, { replace: !mobile }) }
  const articleBody = detail.isPending ? <p role='status' className='text-sm text-muted-foreground'>正在加载文档…</p>
    : detail.isError ? <div className='ios-inline-error' role='alert'>{getErrorMessage(detail.error, '文档加载失败')}<Button variant='ghost' onClick={() => void detail.refetch()}>重试</Button></div>
    : renderKnowledgeBody(detail.data?.body)
  const guideBody = guide && <><p className='mb-4 text-muted-foreground'>{guide.summary}</p><ol className='list-decimal space-y-3 pl-5'>{guide.steps.map(step => <li key={step}>{step}</li>)}</ol><Link className='mt-5 inline-flex min-h-11 items-center text-primary' to='/clients'>前往订阅中心 ›</Link></>
  if(mobile&&explicitId!=null)return <div className='ios-page knowledge-page knowledge-detail-page'><PageHeader title='帮助文档'/><div className='px-4'><article className='knowledge-reader ios-group' aria-label='文档正文'><header><h2 ref={headingRef} tabIndex={-1}>{detail.data?.title??'文档详情'}</h2></header><div className='knowledge-reading-body'>{articleBody}</div></article></div></div>
  return <div className='ios-page knowledge-page'>
    <PageHeader title='帮助文档'/>

    <div className='knowledge-workspace px-4 lg:px-6'>
      <section className='knowledge-list-panel space-y-5'>
        <div className='relative'><Search className='absolute left-3 top-3.5 size-4 text-muted-foreground'/><Input className='pl-9' aria-label='搜索文档' value={search} onChange={event => setSearch(event.target.value)} placeholder='搜索文档或客户端'/></div>
        <section className='knowledge-service-documents space-y-4'>
          <h2 className='ios-section-label'>服务文档</h2>
          {knowledge.isPending ? <div className='ios-group'><p className='p-5 text-sm' role='status'>正在加载文档…</p></div> : knowledge.isError ? <div className='ios-group p-5 text-sm' role='alert'>文档加载失败<Button variant='ghost' onClick={() => void knowledge.refetch()}>重试</Button></div> : articleGroups.length ? articleGroups.map(([label, group]) =>
            <section key={label} className='space-y-2' aria-label={label}>
              <h3 className='knowledge-category-label'>{label}</h3>
              <div className='ios-group'>{group.map(article =>
                <button type='button' className={'knowledge-article-row ' + (!guide && selectedId === article.id ? 'is-selected' : '')} key={article.id} onClick={() => openArticle(article)} aria-current={!guide && selectedId === article.id ? 'true' : undefined}><span className='min-w-0 flex-1'><span className='block break-words text-[15px] font-medium'>{article.title}</span>{article.updated_at && <time className='mt-1 block text-xs text-muted-foreground'>{formatDateTime(article.updated_at)}</time>}</span><ChevronRight className='size-4 shrink-0 text-muted-foreground'/></button>)}</div>
            </section>) : <div className='ios-group'><p className='p-5 text-sm text-muted-foreground'>{search ? '未找到相关文档' : '暂无服务文档'}</p></div>}
        </section>
        <section className='space-y-3'><h2 className='ios-section-label'>客户端指南</h2><div className='ios-filter flex gap-1'>{['all', '桌面端', 'iOS'].map(value => <Button key={value} variant={category === value ? 'secondary' : 'ghost'} onClick={() => setCategory(value)}>{value === 'all' ? '全部' : value}</Button>)}</div><div className='ios-group'>
          {matchingTutorials.map(doc => mobile ? <details id={doc.id} key={doc.id} className='knowledge-tutorial'><summary><span><strong className='block text-[15px] font-medium'>{doc.title}</strong><span className='mt-1 block text-xs text-muted-foreground'>{doc.platform}</span></span><ChevronRight className='size-4'/></summary><div className='px-4 pb-4 text-sm leading-7 text-muted-foreground'><p>{doc.summary}</p><ol className='mt-2 list-decimal space-y-2 pl-5'>{doc.steps.map(step => <li key={step}>{step}</li>)}</ol><Link className='mt-3 inline-flex min-h-11 items-center text-primary' to='/clients'>前往订阅中心 ›</Link></div></details>
            : <Link key={doc.id} className={'knowledge-article-row ' + (guide?.id === doc.id ? 'is-selected' : '')} to={'/knowledge#' + doc.id} replace><span className='min-w-0 flex-1'><strong className='block text-[15px] font-medium'>{doc.title}</strong><span className='mt-1 block text-xs text-muted-foreground'>{doc.platform}</span></span><ChevronRight className='size-4'/></Link>)}
          {!matchingTutorials.length && <p className='p-5 text-sm text-muted-foreground'>未找到相关指南</p>}
        </div></section>
      </section>
      {!mobile && <article className='knowledge-reader ios-group' aria-label='文档正文'><header><h2>{guide?.title ?? detail.data?.title ?? (selectedId ? '文档详情' : '选择文档阅读')}</h2></header><div className='knowledge-reading-body'>{guide ? guideBody : selectedId ? articleBody : <p className='text-muted-foreground'>从左侧选择服务文档或客户端指南。</p>}</div></article>}
    </div>
  </div>
}
