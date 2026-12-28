import { expect, it } from 'vitest'
import { LayoutDashboard } from 'lucide-react'
import {
  navigation,
  menuTarget,
  sectionForPath,
  sectionPreferences,
  expandSection,
  sectionExpanded,
  navigationLabel,
} from '../src/app/navigation'

it('retains twenty-nine explicit sidebar destinations plus overview, with optional pages mapped to their parent', () => {
  const paths = navigation.flatMap((group) => group.items.map(([path]) => path))
  expect(new Set(paths).size).toBe(29)
  expect(paths).toEqual(
    expect.arrayContaining([
      '/users',
      '/nodes',
      '/plans',
      '/orders',
      '/reconciliation',
      '/settings',
      '/plugins',
      '/audit',
      '/statistics/revenue',
      '/statistics/traffic',
      '/system',
    ]),
  )
  expect(menuTarget('/themes')).toBe('/settings')
  expect(menuTarget('/plugin-extensions/qa/records')).toBe('/plugins')
  expect(sectionForPath('/themes')).toBe('system')
  expect(sectionForPath('/plugin-extensions')).toBe('system')
  expect(navigationLabel('/themes')).toBe('内置主题')
  expect(sectionForPath('/notices')).toBe('content')
  expect(sectionForPath('/knowledge')).toBe('content')
  expect(sectionForPath('/mail-templates')).toBe('templates')
  expect(sectionForPath('/subscription-templates')).toBe('templates')
  expect(navigation.findIndex((group) => group.id === 'templates') + 1).toBe(
    navigation.findIndex((group) => group.id === 'system'),
  )
  expect(sectionForPath('/plans')).toBe('subscriptions')
  expect(sectionForPath('/orders')).toBe('subscriptions')
  expect(sectionForPath('/reconciliation')).toBe('subscriptions')
  expect(sectionForPath('/coupons')).toBe('marketing')
  expect(sectionForPath('/statistics/revenue')).toBe('statistics')
  expect(sectionForPath('/statistics/traffic')).toBe('statistics')
  expect(paths).not.toContain('/statistics')
  expect(sectionForPath('/gift-cards')).toBe('marketing')
  expect(sectionForPath('/subscribe-guard')).toBe('security')
  expect(sectionForPath('/subscribe-risk')).toBe('security')
  expect(sectionForPath('/telegram-suite')).toBe('system')
  expect(sectionForPath('/ip-ban')).toBe('security')
  expect(navigation.find((group) => group.id === 'security')?.label).toBe('安全风控')
  expect(navigation.find((group) => group.id === 'logs')?.label).toBe('日志管理')
  for (const path of ['/audit', '/job-logs', '/login-logs', '/mail-logs'])
    expect(sectionForPath(path)).toBe('logs')
  expect(sectionForPath('/system')).toBe('operations')
  expect(paths.slice().sort()).toEqual(
    [
      '/users',
      '/tickets',
      '/plans',
      '/orders',
      '/reconciliation',
      '/coupons',
      '/gift-cards',
      '/nodes',
      '/machines',
      '/groups',
      '/routes',
      '/settings',
      '/payments',
      '/mail-templates',
      '/subscription-templates',
      '/notices',
      '/knowledge',
      '/plugins',
      '/system',
      '/statistics/revenue',
      '/statistics/traffic',
      '/audit',
      '/subscribe-guard',
      '/subscribe-risk',
      '/telegram-suite',
      '/ip-ban',
      '/job-logs',
      '/login-logs',
      '/mail-logs',
    ].sort(),
  )
})
it('places statistics below user services and leaves operations at the bottom', () => {
  expect(navigation.slice(0, 3).map(({ id }) => id)).toEqual([
    'users',
    'statistics',
    'subscriptions',
  ])
  expect(navigation.at(-1)?.id).toBe('operations')
})
it('assigns a distinct icon to each built-in sidebar group and destination', () => {
  const icons = [
    LayoutDashboard,
    ...navigation.flatMap((group) => [group.icon, ...group.items.map((item) => item[2])]),
  ]
  expect(new Set(icons).size).toBe(icons.length)
})
it('only expands the target section, retaining other open and manually closed sections', () => {
  expect(navigation.every((group) => !sectionExpanded({}, group.id))).toBe(true)
  expect(sectionExpanded({ users: false }, 'users')).toBe(false)
  expect(sectionExpanded({ users: true }, 'users')).toBe(true)
  expect(sectionExpanded({}, 'plugin:qa')).toBe(false)
  const manual = { users: false, network: true, system: false }
  expect(expandSection(manual, 'system')).toEqual({ users: false, network: true, system: true })
  expect(manual).toEqual({ users: false, network: true, system: false })
  expect(expandSection({}, sectionForPath('/'))).toEqual({})
  expect(expandSection({}, sectionForPath('/orders'))).toEqual({ subscriptions: true })
  expect(expandSection({}, sectionForPath('/mail-templates'))).toEqual({ templates: true })
  expect(expandSection({}, sectionForPath('/coupons'))).toEqual({ marketing: true })
  expect(expandSection({}, sectionForPath('/ip-ban'))).toEqual({ security: true })
  expect(expandSection({}, sectionForPath('/login-logs'))).toEqual({ logs: true })
})
it('ignores malformed or unrelated stored preferences, preserving only boolean section choices', () => {
  expect(sectionPreferences(null)).toEqual({})
  expect(sectionPreferences(['users'])).toEqual({})
  expect(
    sectionPreferences(
      JSON.parse(
        '{"users":false,"network":true,"system":"false","unknown":true,"__proto__":true,"plugin:qa":false}',
      ),
    ),
  ).toEqual({ users: false, network: true, 'plugin:qa': false })
  // Old system preferences stay with configuration; the new content group starts unchosen.
  expect(
    sectionPreferences({ system: true, subscriptions: true, users: false, operations: true }),
  ).toEqual({
    system: true,
    subscriptions: true,
    users: false,
    operations: true,
  })
})
