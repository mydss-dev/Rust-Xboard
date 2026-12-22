export function clashClientDownloadUrl(value: string | undefined, platform: 'windows' | 'macos') {
  const fallback = 'https://wiki.metacubex.one/startup/client/client/#' + platform
  if (!value) return fallback
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:' || url.username || url.password) return fallback
    if (url.hostname === 'github.com' && /^\/MetaCubeX\/mihomo\/releases/i.test(url.pathname)) return fallback
    return url.href
  } catch { return fallback }
}
