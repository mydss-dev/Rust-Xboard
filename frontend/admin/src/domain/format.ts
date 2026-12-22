export function money(value: unknown, unit: 'yuan' | 'cent') {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return '—'
  return new Intl.NumberFormat('zh-CN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(value) / (unit === 'cent' ? 100 : 1))
}
export function traffic(value: unknown) {
  if (value == null || !Number.isFinite(Number(value))) return '—'
  const n = Number(value)
  if (n === 0) return '0 B'
  const i = Math.min(4, Math.max(0, Math.floor(Math.log(Math.abs(n)) / Math.log(1024))))
  return `${(n / 1024 ** i).toFixed(i === 0 ? 0 : 2)} ${['B', 'KiB', 'MiB', 'GiB', 'TiB'][i]}`
}
export function date(value: unknown) {
  if (!value) return '—'
  const d = new Date(typeof value === 'number' ? value * 1000 : String(value))
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString('zh-CN', { hour12: false })
}
export const text = (value: unknown) => (value == null ? '—' : String(value))
