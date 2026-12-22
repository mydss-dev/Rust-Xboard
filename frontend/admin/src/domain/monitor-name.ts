// Queue/process identifiers are displayed as text. Keep readable Unicode names
// consistently across monitoring views without retaining URLs or credentials.
export function monitorName(value: unknown, fallback = '—') {
  return typeof value === 'string' && /^[\p{L}\p{N}_.:, -]{1,200}$/u.test(value) ? value : fallback
}
