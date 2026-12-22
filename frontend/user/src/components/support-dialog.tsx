import { useQuery } from '@tanstack/react-query'
import { getAccountFeatures } from '@/lib/api/services/account-features'
import { getTelegramUrl } from '@/lib/support-links'
import { BookOpen, Ticket, Send, Users, ArrowUpRight } from 'lucide-react'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { IosGroup, IosRow } from '@/components/ios-grouped-list'
import { appConfig } from '@/lib/config'

export function SupportDialog({ open, onOpenChange }: {
  open: boolean; onOpenChange: (open: boolean) => void
}) {
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className='support-dialog'>
      <DialogHeader><DialogTitle>获取支持</DialogTitle><DialogDescription>联系客服、加入群组，或通过工单获得帮助。</DialogDescription></DialogHeader>
      <SupportChannels/>
      <IosGroup>
        <div>
          <IosRow icon={<Ticket/>} tone='green' label='工单支持' detail='查看记录或创建工单' to='/tickets'/>
          <IosRow icon={<BookOpen/>} tone='orange' label='帮助文档' detail='使用指南与常见问题' to='/knowledge'/>
        </div>
      </IosGroup>
    </DialogContent>
  </Dialog>
}

export function SupportChannels(){
  const config=useQuery({queryKey:['user-config'],queryFn:getAccountFeatures,staleTime:60_000})
  const channels = [
    { title: 'Telegram 客服', description: '联系在线客服', url: appConfig.support.telegramContactUrl, label: appConfig.support.telegramContactLabel, icon: Send },
    { title: 'Telegram 群组', description: '加入服务交流群', url: config.data?.telegramDiscussUrl || appConfig.support.telegramGroupUrl, label: appConfig.support.telegramGroupLabel, icon: Users },
  ]
  return <div className='support-channels'>{channels.map(({ icon: Icon, ...channel }) => {
        const url = getTelegramUrl(channel.url)
        const content = <><span className='support-channel-icon'><Icon className='size-5'/></span><strong>{channel.title}</strong><span className='support-channel-label'>{url && channel.label && !/your_|example/i.test(channel.label) ? channel.label : url ? channel.description : '暂未配置'}</span>{url && <ArrowUpRight className='support-channel-arrow size-4'/>}</>
        return url
          ? <a key={channel.title} href={url} target='_blank' rel='noopener noreferrer' className='support-channel'>{content}</a>
          : <div key={channel.title} className='support-channel is-unavailable' aria-label={channel.title+'，暂未配置'}>{content}</div>
      })}</div>
}
