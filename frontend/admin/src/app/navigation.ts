import {
  Users,
  Ticket,
  Package,
  ReceiptText,
  Tag,
  Gift,
  Network,
  Server,
  Shield,
  Route,
  Settings2,
  CreditCard,
  Bell,
  BookOpen,
  Blocks,
  Activity,
  ChartNoAxesColumnIncreasing,
  UserRound,
  ShoppingCart,
  Megaphone,
  Share2,
  LibraryBig,
  SlidersHorizontal,
  Wrench,
  Banknote,
  Scale,
  ChartSpline,
  Mail,
  Files,
  FileCode,
  ScrollText,
  ShieldAlert,
  ShieldHalf,
  NotebookText,
  ShieldCheck,
  Send,
  Ban,
  ListChecks,
  LogIn,
  MailCheck,
  type LucideIcon,
} from 'lucide-react'

export type NavigationItem = [path: string, label: string, icon: LucideIcon]
export interface NavigationSection {
  id: string
  label: string
  icon: LucideIcon
  items: NavigationItem[]
}
export const navigation: NavigationSection[] = [
  {
    id: 'users',
    label: '用户服务',
    icon: Users,
    items: [
      ['/users', '用户管理', UserRound],
      ['/tickets', '工单管理', Ticket],
    ],
  },
  {
    id: 'statistics',
    label: '数据统计',
    icon: ChartNoAxesColumnIncreasing,
    items: [
      ['/statistics/revenue', '收入统计', Banknote],
      ['/statistics/traffic', '流量统计', ChartSpline],
    ],
  },
  {
    id: 'subscriptions',
    label: '订阅销售',
    icon: ShoppingCart,
    items: [
      ['/plans', '套餐管理', Package],
      ['/orders', '订单管理', ReceiptText],
      ['/reconciliation', '支付对账', Scale],
    ],
  },
  {
    id: 'marketing',
    label: '优惠营销',
    icon: Megaphone,
    items: [
      ['/coupons', '优惠券', Tag],
      ['/gift-cards', '礼品卡', Gift],
    ],
  },
  {
    id: 'network',
    label: '节点网络',
    icon: Network,
    items: [
      ['/nodes', '节点管理', Share2],
      ['/machines', '主机管理', Server],
      ['/groups', '权限分组', Shield],
      ['/routes', '路由规则', Route],
    ],
  },
  {
    id: 'security',
    label: '安全风控',
    icon: ShieldHalf,
    items: [
      ['/subscribe-guard', '订阅防共享', ShieldAlert],
      ['/subscribe-risk', '订阅风控', ShieldCheck],
      ['/ip-ban', 'IP 封禁', Ban],
    ],
  },
  {
    id: 'content',
    label: '内容管理',
    icon: LibraryBig,
    items: [
      ['/notices', '公告管理', Bell],
      ['/knowledge', '知识文档', BookOpen],
    ],
  },
  {
    id: 'templates',
    label: '模板管理',
    icon: Files,
    items: [
      ['/mail-templates', '邮件模板', Mail],
      ['/subscription-templates', '订阅模板', FileCode],
    ],
  },
  {
    id: 'system',
    label: '系统配置',
    icon: SlidersHorizontal,
    items: [
      ['/settings', '系统设置', Settings2],
      ['/payments', '支付渠道', CreditCard],
      ['/plugins', '插件管理', Blocks],
      ['/telegram-suite', 'Telegram 套件', Send],
    ],
  },
  {
    id: 'logs',
    label: '日志管理',
    icon: NotebookText,
    items: [
      ['/audit', '审计日志', ScrollText],
      ['/job-logs', '任务日志', ListChecks],
      ['/login-logs', '登录日志', LogIn],
      ['/mail-logs', '邮件日志', MailCheck],
    ],
  },
  {
    id: 'operations',
    label: '数据运维',
    icon: Wrench,
    items: [['/system', '运行状态', Activity]],
  },
]
export const navigationAliases: Record<string, string[]> = {
  '/machines': ['服务器', '机器'],
  '/groups': ['权限组'],
  '/knowledge': ['知识库'],
}
export function menuTarget(path: string) {
  if (path === '/themes') return '/settings'
  if (path === '/plugin-extensions' || path.startsWith('/plugin-extensions/')) return '/plugins'
  return path
}
export function sectionForPath(path: string) {
  return navigation.find((group) => group.items.some(([to]) => to === menuTarget(path)))?.id
}
export function sectionPreferences(value: unknown): Record<string, boolean> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const ids = new Set(navigation.map((group) => group.id))
  return Object.fromEntries(
    Object.entries(value).filter(
      ([key, v]) =>
        typeof v === 'boolean' &&
        (ids.has(key) || /^plugin:[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(key)),
    ),
  )
}
export function expandSection(previous: Record<string, boolean>, owner?: string) {
  return owner && !previous[owner] ? { ...previous, [owner]: true } : previous
}
export function sectionExpanded(preferences: Record<string, boolean>, id: string) {
  return preferences[id] ?? false
}
export function navigationLabel(path: string) {
  if (path === '/') return '仪表盘'
  if (path === '/themes') return '内置主题'
  if (path === '/plugin-extensions' || path.startsWith('/plugin-extensions/')) return '插件扩展'
  return navigation.flatMap((group) => group.items).find(([to]) => to === path)?.[1] ?? '管理后台'
}
