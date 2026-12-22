import { useEffect, useState } from 'react'
import { type RecordData } from '@/api/client'
import { selectionLimit } from '@/domain/list-selection'
import { type TableSelection } from '@/components/ui/table'

export function useRecordSelection(
  scope: string,
  visible: RecordData[],
  label: string,
  disabled: boolean,
) {
  const [state, setState] = useState<{ scope: string; rows: Map<string, RecordData> }>({
    scope,
    rows: new Map(),
  })
  const rows = state.scope === scope ? state.rows : new Map<string, RecordData>()
  useEffect(() => {
    setState((old) => (old.scope === scope ? old : { scope, rows: new Map() }))
  }, [scope])
  const clear = () => setState({ scope, rows: new Map() })
  const remove = (ids: string[]) =>
    setState((old) => {
      const next = new Map(old.scope === scope ? old.rows : [])
      ids.forEach((id) => next.delete(id))
      return { scope, rows: next }
    })
  const updateRows = (fresh: RecordData[]) =>
    setState((old) => ({
      scope,
      rows: new Map(
        fresh
          .filter((row) => old.scope === scope && old.rows.has(String(row.id)))
          .map((row) => [String(row.id), row]),
      ),
    }))
  const table: TableSelection = {
    label,
    keys: visible.map((r) => String(r.id)),
    selected: new Set(rows.keys()),
    disabled,
    toggle(keys, checked) {
      setState((old) => {
        const next = new Map(old.scope === scope ? old.rows : [])
        for (const key of keys) {
          if (!checked) next.delete(key)
          else if (next.size < selectionLimit) {
            const record = visible.find((r) => String(r.id) === key)
            if (record) next.set(key, record)
          }
        }
        return { scope, rows: next }
      })
    },
  }
  return { rows: [...rows.values()], table, clear, remove, updateRows }
}
