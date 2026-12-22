import { Gift, TicketPercent } from 'lucide-react'
import { useAuth } from '@/features/auth/auth-context'
import { formatCurrency } from '@/lib/format'
import { IosGroup, IosRow } from '@/components/ios-grouped-list'

export function SectionCards() {
  const { user } = useAuth()
  return <IosGroup className='dashboard-quick-links'>
    <IosRow icon={<Gift/>} tone='purple' label='邀请返利' value={formatCurrency(user?.commission_balance ?? 0)} to='/invite'/>
    <IosRow icon={<TicketPercent/>} tone='orange' label='礼品卡兑换' to='/gift-card'/>
  </IosGroup>
}
