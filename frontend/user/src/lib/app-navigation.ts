import { pageTitles } from '@/lib/page-titles'
export const rootNavigation=[
 {url:'/dashboard',label:'总览'},{url:'/clients',label:'订阅'},{url:'/plans',label:'套餐'},{url:'/node-status',label:'节点'},{url:'/settings',label:'账户'},
] as const
export type NavigationTarget={url:string;label:string}
export function safeAppUrl(value:string):string|null{
 if(!value.startsWith('/')||value.startsWith('//'))return null
 try{const parsed=new URL(value,'https://app.invalid');if(parsed.origin!=='https://app.invalid'||!Object.hasOwn(pageTitles,parsed.pathname))return null;return parsed.pathname+parsed.search+parsed.hash}catch{return null}
}
export function isRootPage(pathname:string){return rootNavigation.some(item=>item.url===pathname)}
export function navigationOwner(pathname:string){
 if(pathname==='/announcements'||pathname==='/usage'||pathname==='/gift-card')return '/dashboard'
 return rootNavigation.find(item=>item.url===pathname)?.url??'/settings'
}
export function desktopNavigationOwner(url:string){
 const parsed=new URL(url,'https://app.invalid')
 if(parsed.pathname==='/support'||parsed.pathname==='/tickets'||parsed.pathname==='/knowledge'||parsed.pathname==='/settings'&&parsed.searchParams.get('panel')==='support')return '/support'
 if(parsed.pathname==='/orders'||parsed.pathname==='/invite')return parsed.pathname
 return navigationOwner(parsed.pathname)
}
export function navigationLabel(url:string){
 const parsed=new URL(url,'https://app.invalid')
 if(parsed.pathname==='/settings'&&parsed.searchParams.get('panel')==='support')return '获取支持'
 if(parsed.pathname==='/settings'&&parsed.searchParams.get('panel')==='notifications')return '邮件通知'
 return rootNavigation.find(item=>item.url===parsed.pathname)?.label??pageTitles[parsed.pathname]??'返回'
}
export function localNavigationParent(url:string):NavigationTarget|null{
 const parsed=new URL(url,'https://app.invalid')
 const layers:Record<string,[string,string]>={'/orders':['trade_no','订单列表'],'/announcements':['id','公告列表'],'/tickets':['ticket','工单列表'],'/knowledge':['article','文档列表'],'/settings':['panel','账户']}
 const layer=layers[parsed.pathname]
 if(layer&&parsed.searchParams.has(layer[0])){parsed.searchParams.delete(layer[0]);return{url:parsed.pathname+parsed.search,label:layer[1]}}
 return null
}
export function defaultNavigationParent(pathname:string):NavigationTarget{
 if(pathname==='/announcements'||pathname==='/usage'||pathname==='/gift-card')return{url:'/dashboard',label:'总览'}
 if(pathname==='/tickets'||pathname==='/knowledge')return{url:'/support',label:'支持中心'}
 return{url:'/settings',label:'账户'}
}
export function resolveNavigationBack(url:string,source?:string):NavigationTarget{
 const safe=source?safeAppUrl(source):null
 const parsed=new URL(url,'https://app.invalid')
 if(parsed.pathname==='/settings'&&parsed.searchParams.has('panel')&&safe&&new URL(safe,'https://app.invalid').pathname!=='/settings')return{url:safe,label:navigationLabel(safe)}
 const local=localNavigationParent(url)
 if(local)return local
 if(safe&&safe!==url)return{url:safe,label:navigationLabel(safe)}
 return defaultNavigationParent(new URL(url,'https://app.invalid').pathname)
}
