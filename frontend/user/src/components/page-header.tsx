import type { ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { ChevronLeft } from 'lucide-react'
import { pageTitles } from '@/lib/page-titles'
import { isRootPage } from '@/lib/app-navigation'
import { useAppNavigation } from '@/features/navigation/navigation-context'
import { useIsMobile } from '@/hooks/use-mobile'
export function PageHeader({badge,title,actions,meta}:{badge?:string;title:string;description?:string;actions?:ReactNode;meta?:ReactNode}){
 const {pathname}=useLocation()
 const mobile=useIsMobile()
 const {back,backTarget}=useAppNavigation()
 const text=mobile&&pathname==='/dashboard'?'总览':pageTitles[pathname]??title
 if(mobile&&!isRootPage(pathname))return <header className='task-page-header'>
  <div className='task-navigation'><button type='button' className='task-back' onClick={back} aria-label={'返回'+backTarget.label}><ChevronLeft className='size-5'/><span>{backTarget.label}</span></button><h1>{text}</h1><span className='task-navigation-balance' aria-hidden='true'/></div>
  {(actions||meta)&&<div className='task-toolbar'>{meta&&<span className='ios-page-meta'>{meta}</span>}{actions&&<div className='task-actions'>{actions}</div>}</div>}
 </header>
 return <header className='ios-page-header'><div className='ios-page-title min-w-0'>{badge&&<span className='sr-only'>{badge}</span>}<h1>{text}</h1></div>{meta&&<div className='ios-page-meta'>{meta}</div>}{actions&&<div className='ios-page-actions'>{actions}</div>}</header>
}
