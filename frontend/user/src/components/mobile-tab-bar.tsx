import { Link,useLocation } from 'react-router-dom'
import { CreditCard,House,Link2,Network,UserRound } from 'lucide-react'
import { isRootPage,rootNavigation } from '@/lib/app-navigation'
const icons=[House,Link2,CreditCard,Network,UserRound]
export function MobileTabBar(){
 const {pathname}=useLocation()
 if(!isRootPage(pathname))return null
 return <nav className='ios-tabbar' aria-label='移动端主导航'>{rootNavigation.map(({url,label},index)=>{const Icon=icons[index],active=pathname===url;return <Link key={url} to={url} aria-current={active?'page':undefined} className={'ios-tab '+(active?'is-active':'')}><Icon className='size-[23px]' strokeWidth={active?2.4:1.7}/><span>{label}</span></Link>})}</nav>
}
