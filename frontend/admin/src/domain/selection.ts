export function pageSelection<T>(keys: readonly T[], selected: ReadonlySet<T>) {
  const count = keys.filter((key) => selected.has(key)).length
  return count === 0 ? false : count === keys.length ? true : ('indeterminate' as const)
}

export function updateSelection<T>(
  selected: ReadonlySet<T>,
  keys: readonly T[],
  checked: boolean,
  limit = Infinity,
) {
  const next = new Set(selected)
  for (const key of keys) {
    if (!checked) next.delete(key)
    else if (next.size < limit) next.add(key)
  }
  return next
}
