import { createContext,useCallback,useContext,useEffect,useLayoutEffect,useRef,useState,type Dispatch,type SetStateAction } from 'react'
import { useLocation,useNavigate,useNavigationType } from 'react-router-dom'
import { resolveNavigationBack,safeAppUrl,type NavigationTarget } from '@/lib/app-navigation'

type Source={key:string;url:string;index:number}
type Entry=Source&{origin?:Source;scroll:number}
type NavigationValue={back:()=>void;backTarget:NavigationTarget;memory:Map<string,unknown>}
const NavigationContext=createContext<NavigationValue|null>(null)
const historyIndex=()=>typeof window.history.state?.idx==='number'?window.history.state.idx:0
export function AppNavigationProvider({children}:{children:React.ReactNode}){
 const location=useLocation(),navigate=useNavigate(),kind=useNavigationType()
 const url=location.pathname+location.search+location.hash
 const [entry,setEntry]=useState<Entry>(()=>({key:location.key,url,index:historyIndex(),scroll:0}))
 const entries=useRef(new Map<string,Entry>()),active=useRef<Entry|null>(null)
 const [memory]=useState(()=>new Map<string,unknown>())
 const pending=useRef<{url:string;copy?:Entry}|null>(null)
 useLayoutEffect(()=>{
  const previous=active.current
  let next=entries.current.get(location.key)
  const requested=pending.current?.url===url?pending.current:null
  if(!next){
   const origin=requested?.copy?requested.copy.origin:kind==='PUSH'&&previous?{key:previous.key,url:previous.url,index:previous.index}:kind==='REPLACE'?previous?.origin:undefined
   next={key:location.key,url,index:historyIndex(),origin,scroll:requested?.copy?.scroll??(previous?.url.split(/[?#]/)[0]===location.pathname?previous.scroll:0)}
   entries.current.set(location.key,next)
  }
  pending.current=null
  active.current=next
  setEntry(next)
  const samePage=previous?.url.split(/[?#]/)[0]===location.pathname
  if(kind==='PUSH'&&samePage)return
  const y=kind==='POP'||requested?.copy?next.scroll:0
  let frame=0,observer:ResizeObserver|undefined,timer:ReturnType<typeof setTimeout>|undefined
  const restore=()=>{window.scrollTo({top:y,behavior:'instant'})}
  frame=requestAnimationFrame(()=>{restore();if(document.documentElement.scrollHeight-window.innerHeight<y){observer=new ResizeObserver(restore);observer.observe(document.body);timer=setTimeout(()=>observer?.disconnect(),2000)}})
  return()=>{cancelAnimationFrame(frame);observer?.disconnect();if(timer)clearTimeout(timer)}
 },[location.key,location.pathname,url,kind])
 useEffect(()=>{
  const previous=window.history.scrollRestoration
  window.history.scrollRestoration='manual'
  const onScroll=()=>{if(active.current)active.current.scroll=window.scrollY}
  window.addEventListener('scroll',onScroll,{passive:true})
  return()=>{window.history.scrollRestoration=previous;window.removeEventListener('scroll',onScroll)}
 },[])
 const current=entry.key===location.key?entry:undefined
 const backTarget=resolveNavigationBack(url,current?.origin?.url)
 const back=useCallback(()=>{
  const target=resolveNavigationBack(url,active.current?.origin?.url)
  if(!safeAppUrl(target.url))return
  const now=active.current
  const source=now?.origin?entries.current.get(now.origin.key):undefined
  if(now&&source&&source.url===target.url&&source.index<now.index){navigate(source.index-now.index);return}
  pending.current={url:target.url,copy:source?.url===target.url?source:undefined}
  navigate(target.url,{replace:true})
 },[navigate,url])
 return <NavigationContext.Provider value={{back,backTarget,memory}}>{children}</NavigationContext.Provider>
}
export function useAppNavigation(){
 const context=useContext(NavigationContext)
 if(!context)throw new Error('App navigation is unavailable')
 return context
}
export function usePageState<T>(name:string,initial:T|(()=>T)):[T,Dispatch<SetStateAction<T>>]{
 const {memory}=useAppNavigation(),{pathname}=useLocation()
 const key=pathname+':'+name
 const [value,setValue]=useState<T>(()=>memory.has(key)?memory.get(key) as T:typeof initial==='function'?(initial as ()=>T)():initial)
 useEffect(()=>{memory.set(key,value)},[key,memory,value])
 return[value,setValue]
}
