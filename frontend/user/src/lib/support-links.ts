export function getTelegramUrl(value: string) {
  if (!value) return null
  try {
    const url = new URL(value)
    const placeholder = ['your_support','your_group'].includes(url.pathname.replace(/^\/|\/$/g,''))
    return url.protocol === 'https:' && ['t.me','telegram.me'].includes(url.hostname.toLowerCase()) && url.pathname !== '/' && !placeholder && !url.username && !url.password ? url.href : null
  } catch { return null }
}
