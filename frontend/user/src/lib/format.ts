export type CurrencyConfig = { currency?: string | null; currency_symbol?: string | null }

export function formatCurrency(cents?: number | null, config?: CurrencyConfig | null) {
  if (cents == null || !Number.isSafeInteger(cents)) return '--'
  const absolute = Math.abs(cents)
  const major = Math.floor(absolute / 100).toLocaleString('zh-CN')
  const minor = String(absolute % 100).padStart(2, '0')
  const amount = (cents < 0 ? '-' : '') + (config?.currency_symbol || (config?.currency ? config.currency + ' ' : '')) + major + '.' + minor
  return config?.currency_symbol || config?.currency ? amount : amount + '（币种未确认）'
}

export function formatBytes(bytes?: number | null) {
  if (bytes == null) return '--';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  return `${value.toFixed(unitIndex === 0 ? 0 : 1)} ${units[unitIndex]}`;
}

export function formatDateTime(timestamp?: number | null) {
  if (!timestamp) return '--';
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(timestamp * 1000);
}
