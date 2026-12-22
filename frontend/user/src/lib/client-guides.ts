export type TutorialDoc = {
  id: string
  title: string
  platform: string
  summary: string
  steps: string[]
  tag: string
}

export const clientGuides: TutorialDoc[] = [
  {
    id: 'clash-meta',
    title: 'Clash Meta 导入教程',
    platform: 'Windows / macOS',
    tag: '桌面端',
    summary: '适合希望使用规则分流和配置切换的桌面端用户。',
    steps: [
      '下载安装 Clash Meta 或兼容的 mihomo 图形客户端。',
      '登录用户中心，进入订阅中心复制订阅链接。',
      '打开客户端的配置或订阅管理，选择从 URL 导入。',
      '粘贴订阅后更新配置，启用新配置并选择节点即可。',
    ],
  },
  {
    id: 'v2rayn',
    title: 'v2rayN 导入教程',
    platform: 'Windows',
    tag: '桌面端',
    summary: '适合 Windows 用户日常使用，导入方式直观。',
    steps: [
      '下载并解压 v2rayN，首次启动请允许必要的系统权限。',
      '在订阅中心复制订阅链接。',
      '回到 v2rayN，进入订阅分组，添加新的订阅地址。',
      '保存后执行更新订阅，再选择节点并启用系统代理。',
    ],
  },
  {
    id: 'shadowrocket',
    title: 'Shadowrocket 导入教程',
    platform: 'iOS',
    tag: 'iOS',
    summary: '支持一键导入、扫码导入和手动粘贴订阅。',
    steps: [
      '先从订阅中心点击一键导入，若系统成功唤起 Shadowrocket 可直接添加。',
      '若一键导入失败，可改为点击复制订阅，打开 Shadowrocket 后新建订阅粘贴地址。',
      '也可以在订阅中心打开订阅二维码，用 Shadowrocket 扫码导入。',
      '导入完成后更新订阅并启用节点即可。',
    ],
  },
  {
    id: 'stash',
    title: 'Stash 导入教程',
    platform: 'iOS',
    tag: 'iOS',
    summary: '适合偏好策略组与规则配置的 Apple 用户。',
    steps: [
      '安装 Stash 后进入配置或订阅相关页面。',
      '在用户中心订阅中心复制订阅链接。',
      '回到 Stash，选择新建远程配置或订阅，粘贴链接后保存。',
      '更新配置并启用默认策略组后即可开始使用。',
    ],
  },
]

export function clientGuideHref(id: string) { return clientGuides.some(guide => guide.id === id) ? '/knowledge#' + id : null }
