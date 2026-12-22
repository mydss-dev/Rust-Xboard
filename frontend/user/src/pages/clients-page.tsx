import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { IconChevronDown, IconCopy, IconDeviceDesktop, IconDownload, IconExternalLink, IconQrcode } from '@tabler/icons-react'
import { toast } from 'sonner'
import { PageHeader } from '@/components/page-header'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { SubscriptionQrDialog } from '@/components/subscription-qr-dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useAuth } from '@/features/auth/auth-context'
import { usePageState } from '@/features/navigation/navigation-context'
import { copyText } from '@/lib/clipboard'
import { appConfig } from '@/lib/config'
import { formatDateTime } from '@/lib/format'
import { clientGuideHref } from '@/lib/client-guides'
import { subscriptionLifecycle } from '@/lib/subscription-lifecycle'

type DeviceType = 'desktop' | 'mobile'
type DesktopPlatform = 'windows' | 'mac-intel' | 'mac-apple-silicon'
type MobilePlatform = 'ios' | 'android'
type PlatformFilter = DesktopPlatform | MobilePlatform

type ClientDownloadOption = {
  label: string
  href: string
}

type ClientItem = {
  name: string
  platform: string
  icon?: typeof IconDeviceDesktop
  image?: string
  summary: string
  primary: string
  link: string
  downloads?: ClientDownloadOption[]
  docs?: string | null
  badges?: string[]
  supportsScheme?: boolean
  schemeLabel?: string
  schemeBuilder?: (url: string) => string
  importHint: string
  compatibilityNote?: string
  deviceTypes: DeviceType[]
  platforms: PlatformFilter[]
}

const desktopPlatformLabels: Record<DesktopPlatform, string> = {
  windows: 'Windows',
  'mac-intel': 'Mac (Intel)',
  'mac-apple-silicon': 'Mac (Apple Silicon)',
}

const mobilePlatformLabels: Record<MobilePlatform, string> = {
  ios: 'iOS',
  android: 'Android',
}

const v2rayNDownloads: ClientDownloadOption[] = [
  {
    label: 'Windows',
    href: appConfig.downloads.v2rayN.windows,
  },
  {
    label: 'Mac Intel 芯片',
    href: appConfig.downloads.v2rayN.macIntel,
  },
  {
    label: 'Mac M 芯片',
    href: appConfig.downloads.v2rayN.macAppleSilicon,
  },
]

const clashDownloads: ClientDownloadOption[] = [
  {
    label: 'Windows',
    href: appConfig.downloads.clash.windows,
  },
  {
    label: 'Mac Intel 芯片',
    href: appConfig.downloads.clash.macIntel,
  },
  {
    label: 'Mac M 芯片',
    href: appConfig.downloads.clash.macAppleSilicon,
  },
]

const clients: ClientItem[] = [
  {
    name: 'v2rayN',
    platform: 'Windows / macOS',
    image: 'https://pub-56954302827c4850ac0f10fdb853206b.r2.dev/original/landscape/20260410-a5535cd1.avif',
    summary: '适合 Windows 与 macOS 日常使用。',
    primary: '选择版本下载',
    link: 'https://github.com/2dust/v2rayN/releases',
    downloads: v2rayNDownloads,
    docs: clientGuideHref("v2rayn"),
    badges: ['推荐'],
    importHint: '下载按钮已按 Windows、Mac Intel、Mac M 芯片区分，可直接选择对应版本。',
    deviceTypes: ['desktop'],
    platforms: ['windows', 'mac-intel', 'mac-apple-silicon'],
  },
  {
    name: 'Clash',
    platform: 'Windows / macOS',
    image: 'https://pub-56954302827c4850ac0f10fdb853206b.r2.dev/landscape/webp/20260410-cdfbe690.webp',
    summary: '适合作为主力桌面客户端，支持配置切换与规则分流。',
    primary: '选择版本下载',
    link: 'https://github.com/MetaCubeX/mihomo/releases',
    downloads: clashDownloads,
    docs: clientGuideHref("clash-meta"),
    supportsScheme: true,
    schemeLabel: '快速导入配置',
    schemeBuilder: (url) => `clash://install-config?url=${encodeURIComponent(url)}&name=${encodeURIComponent(`${appConfig.appName}订阅`)}`,
    importHint: '已支持 Clash Scheme，可快速拉起并导入配置。',
    deviceTypes: ['desktop'],
    platforms: ['windows', 'mac-intel', 'mac-apple-silicon'],
  },
  {
    name: 'Shadowrocket',
    platform: 'iOS',
    image: 'https://pub-56954302827c4850ac0f10fdb853206b.r2.dev/original/landscape/20260410-21f67e37.webp',
    summary: '适合 iPhone 与 iPad 使用，支持订阅导入和分流规则。',
    primary: '前往下载',
    link: 'https://apps.apple.com/us/app/shadowrocket/id932747118',
    docs: clientGuideHref("shadowrocket"),
    badges: ['推荐', 'iOS', 'Mac (Apple Silicon)'],
    supportsScheme: true,
    schemeBuilder: (url) => `shadowrocket://add/sub://${btoa(url)}`,
    importHint: '支持 Shadowrocket 一键导入，也可以通过二维码扫码添加。',
    compatibilityNote: 'Apple Silicon Mac 可直接运行对应 iOS 客户端。',
    deviceTypes: ['desktop', 'mobile'],
    platforms: ['ios', 'mac-apple-silicon'],
  },
  {
    name: 'Stash',
    platform: 'iOS',
    image: 'https://pub-56954302827c4850ac0f10fdb853206b.r2.dev/original/landscape/20260410-6a72b2b5.webp',
    summary: '适合需要规则分流与策略组的 Apple 用户。',
    primary: '前往下载',
    link: 'https://apps.apple.com/us/app/stash-rule-based-proxy/id1596063349',
    docs: clientGuideHref("stash"),
    badges: ['iOS', 'Mac (Apple Silicon)'],
    supportsScheme: true,
    schemeBuilder: (url) => `stash://install-config?url=${encodeURIComponent(url)}`,
    importHint: '支持 Stash 一键导入，也可以复制订阅后手动导入。',
    compatibilityNote: 'Apple Silicon Mac 可直接运行对应 iOS 客户端。',
    deviceTypes: ['desktop', 'mobile'],
    platforms: ['ios', 'mac-apple-silicon'],
  },
  {
    name: 'Quantumult X',
    platform: 'iOS',
    image: 'https://pub-56954302827c4850ac0f10fdb853206b.r2.dev/original/landscape/20260410-26167905.webp',
    summary: '适合需要策略分流、自定义规则和脚本能力的 iOS 用户。',
    primary: '前往下载',
    link: 'https://apps.apple.com/us/app/quantumult-x/id1443988620',
    docs: clientGuideHref("quantumult-x"),
    badges: ['iOS', 'Mac (Apple Silicon)'],
    supportsScheme: true,
    schemeBuilder: (url) => `quantumult-x:///update-resource?remote-resource=${encodeURIComponent(url)}`,
    importHint: '支持 Quantumult X 一键导入，失败时可复制订阅后手动添加资源。',
    compatibilityNote: 'Apple Silicon Mac 可直接运行对应 iOS 客户端。',
    deviceTypes: ['desktop', 'mobile'],
    platforms: ['ios', 'mac-apple-silicon'],
  },
  {
    name: 'Surge',
    platform: 'iOS / macOS',
    image: 'https://pub-56954302827c4850ac0f10fdb853206b.r2.dev/original/landscape/20260410-88fbe0bc.webp',
    summary: '适合需要高级分流、脚本与策略控制的 Apple 用户。',
    primary: '前往下载',
    link: 'https://apps.apple.com/us/app/surge-5/id1442620678',
    docs: clientGuideHref("surge"),
    badges: ['iOS', 'Mac (Apple Silicon)'],
    supportsScheme: true,
    schemeBuilder: (url) => `surge:///install-config?url=${encodeURIComponent(url)}`,
    importHint: '支持 Surge 一键导入，失败时可复制订阅后手动新建远程配置。',
    compatibilityNote: '仅在 Apple Silicon Mac 下归入桌面端筛选结果。',
    deviceTypes: ['desktop', 'mobile'],
    platforms: ['ios', 'mac-apple-silicon'],
  },
  {
    name: 'NekoBox',
    platform: 'Android',
    image: 'https://pub-56954302827c4850ac0f10fdb853206b.r2.dev/landscape/webp/20260410-d92866f9.webp',
    summary: '适合 Android 设备，支持订阅导入与常见代理协议。',
    primary: '前往下载',
    link: 'https://github.com/MatsuriDayo/NekoBoxForAndroid/releases',
    docs: clientGuideHref("nekobox"),
    badges: ['Android'],
    importHint: 'Android 端推荐复制订阅或使用二维码扫码导入。',
    deviceTypes: ['mobile'],
    platforms: ['android'],
  },
]

export function ClientsPage() {
  const { subscribe, user } = useAuth()
  const life = subscriptionLifecycle(subscribe, user)
  const subscribeUrl = subscribe?.subscribe_url ?? ''
  const [copied, setCopied] = useState(false)
  const [qrOpen, setQrOpen] = useState(false)
  const [initialPlatform] = useState<PlatformFilter>(() => {
    if (/iPad|iPhone|iPod/i.test(navigator.userAgent) || (/Mac/i.test(navigator.platform) && navigator.maxTouchPoints > 1)) return 'ios'
    if (/Android/i.test(navigator.userAgent)) return 'android'
    return /Mac/i.test(navigator.platform) ? 'mac-intel' : 'windows'
  })
  const [platformFilter, setPlatformFilter] = usePageState<PlatformFilter>('platform', initialPlatform)
  const deviceType: DeviceType = platformFilter === 'ios' || platformFilter === 'android' ? 'mobile' : 'desktop'
  const platforms = [...Object.entries(desktopPlatformLabels), ...Object.entries(mobilePlatformLabels)]
  const filteredClients = useMemo(() => clients.filter(client => client.platforms.includes(platformFilter)), [platformFilter])

  async function copySubscribe() {
    if (!subscribeUrl) return
    try { await copyText(subscribeUrl); setCopied(true); window.setTimeout(() => setCopied(false), 1500) }
    catch { toast.error('复制失败，请通过二维码弹窗手动复制') }
  }
  function importClient(client: ClientItem) {
    if (!client.schemeBuilder || !subscribeUrl) return
    window.location.href = client.schemeBuilder(subscribeUrl)
    toast.info('正在尝试打开 ' + client.name + '，未打开时可复制订阅手动添加')
  }
  const sharedActions = <><Button disabled={!subscribeUrl} onClick={copySubscribe}><IconCopy className='size-4'/>{copied ? '已复制' : '复制订阅'}</Button><Button variant='secondary' disabled={!subscribeUrl} onClick={() => setQrOpen(true)}><IconQrcode className='size-4'/>订阅二维码</Button></>
  return <div className='ios-page clients-page'>
    <PageHeader title='订阅中心' actions={sharedActions}/>
    <div className='client-layout px-4 lg:px-6'>
      <header className='client-catalog-header'><div><h2>选择客户端</h2><p>安装后导入订阅即可使用</p></div><Select value={platformFilter} onValueChange={value => setPlatformFilter(value as PlatformFilter)}><SelectTrigger aria-label='系统平台'><SelectValue/></SelectTrigger><SelectContent>{platforms.map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent></Select></header>
      <section className='client-catalog min-w-0'>
        {!subscribeUrl && <div className='ios-inline-error'>订阅地址暂不可用。{!subscribe?.plan && !user?.plan ? <Link to='/plans'>选购套餐 ›</Link> : <span>请稍后刷新重试。</span>}</div>}
        <div className='client-cards'>{filteredClients.map(client => {
          const Icon = client.icon ?? IconDeviceDesktop
          const guidance = client.name === 'Clash' && client.downloads?.every(item => item.href.includes('wiki.metacubex.one'))
          return <article key={client.name} className='client-card ios-group'>
            <header><span className='client-icon'><Icon className='size-6'/>{client.image && <img src={client.image} alt='' loading='lazy' onError={event => { event.currentTarget.hidden = true }}/>}</span><div className='min-w-0'><h3>{client.name}</h3><p>{deviceType === 'mobile' ? mobilePlatformLabels[platformFilter as MobilePlatform] : desktopPlatformLabels[platformFilter as DesktopPlatform]}</p></div>{client.badges?.includes('推荐') && <Badge variant='secondary'>推荐</Badge>}</header>
            <p className='client-description'>{client.summary}</p>
            {deviceType === 'desktop' && platformFilter === 'mac-apple-silicon' && client.compatibilityNote && <p className='client-compatibility'>{client.compatibilityNote}</p>}
            <div className='client-actions'>
              {guidance ? <Button asChild variant='secondary'><a href={'https://wiki.metacubex.one/startup/client/client/#' + (platformFilter === 'windows' ? 'windows' : 'macos')} target='_blank' rel='noreferrer'><IconDownload className='size-4'/>查看客户端指引</a></Button> : client.downloads?.length ? <DropdownMenu><DropdownMenuTrigger asChild><Button variant={client.supportsScheme ? 'secondary' : 'default'}><IconDownload className='size-4'/>下载客户端<IconChevronDown className='size-4'/></Button></DropdownMenuTrigger><DropdownMenuContent align='start'>{client.downloads.map(download => <DropdownMenuItem key={download.label} asChild><a href={download.href} target='_blank' rel='noreferrer'>{download.label}</a></DropdownMenuItem>)}</DropdownMenuContent></DropdownMenu> : <Button variant={client.supportsScheme ? 'secondary' : 'default'} asChild><a href={client.link} target='_blank' rel='noreferrer'><IconDownload className='size-4'/>下载客户端</a></Button>}
              {client.supportsScheme && <Button disabled={!subscribeUrl} onClick={() => importClient(client)}><IconExternalLink className='size-4'/>一键导入</Button>}
            </div>
            {client.docs && <Link className='client-tutorial-link' to={client.docs}>查看导入教程 ›</Link>}
          </article>
        })}</div>
      </section>
      <aside className='client-subscription-summary ios-group' aria-label='当前订阅摘要'><div className='p-5'><h2 className='text-[15px] font-semibold'>当前订阅</h2><p className='mt-4 break-words text-lg font-semibold'>{life.plan ?? '尚未订阅'}</p><p className='mt-2 text-xs leading-6 text-muted-foreground'>{life.expiryLabel}{life.expiry != null && life.expiry > 0 && <><br/>{formatDateTime(life.expiry)} {life.expired?'已到期':'到期'}</>}</p><div className='client-global-actions mt-5'>{sharedActions}</div><Link className='mt-3 flex min-h-11 items-center text-sm text-primary' to='/settings/security'>账户与订阅安全 ›</Link></div></aside>
    </div>
    <SubscriptionQrDialog open={qrOpen} onOpenChange={setQrOpen} url={subscribeUrl}/>
  </div>
}
