import { PageHeader } from '@/components/page-header'
import { SupportChannels } from '@/components/support-dialog'
import { IosGroup, IosRow } from '@/components/ios-grouped-list'
import { BookOpen, Ticket } from 'lucide-react'
export function SupportPage() {
  return <div className='ios-page support-page'><PageHeader title='支持中心'/><div className='support-page-content px-4 lg:px-6'><section><h2 className='ios-section-label'>联系客服</h2><SupportChannels/></section><section><h2 className='ios-section-label'>自助与工单</h2><IosGroup><IosRow icon={<Ticket/>} tone='green' label='工单支持' detail='查看记录或创建工单' to='/tickets'/><IosRow icon={<BookOpen/>} tone='orange' label='帮助文档' detail='使用指南与常见问题' to='/knowledge'/></IosGroup></section></div></div>
}
