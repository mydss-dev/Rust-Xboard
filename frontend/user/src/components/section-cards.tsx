import { BookOpen, Ticket, TicketPercent } from 'lucide-react'
import { IosGroup, IosRow } from '@/components/ios-grouped-list'

export function SectionCards() {
  return <IosGroup className='dashboard-quick-links'>
    <IosRow icon={<TicketPercent/>} tone='orange' label='礼品卡兑换' detail='查询权益与兑换记录' to='/gift-card'/>
    <IosRow icon={<Ticket/>} tone='green' label='工单支持' detail='查看记录或创建工单' to='/tickets'/>
    <IosRow icon={<BookOpen/>} tone='blue' label='帮助文档' detail='使用指南与常见问题' to='/knowledge'/>
  </IosGroup>
}
