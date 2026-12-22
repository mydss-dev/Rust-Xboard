import { type RecordData } from '@/api/client'
import { canonical } from '@/domain/records'

export const selectionLimit = 500
export async function readSelectedRows(rows: RecordData[], load: () => Promise<RecordData[]>) {
  const ids = rows.map((r) => String(r.id))
  if (
    !rows.length ||
    rows.length > selectionLimit ||
    rows.some((r) => r.id == null) ||
    new Set(ids).size !== rows.length
  )
    throw Error('请选择有效且不重复的记录，最多500条')
  const fresh = await load()
  for (const row of rows) {
    const matches = fresh.filter((r) => String(r.id) === String(row.id))
    if (matches.length !== 1 || canonical(matches[0]) !== canonical(row))
      throw Error('所选记录已变化或不存在，请刷新后重新选择；尚未执行本批操作')
  }
  return rows.map((row) => fresh.find((r) => String(r.id) === String(row.id))!)
}
export async function runSelectedRows({
  rows,
  load,
  execute,
  onConfirmed,
}: {
  rows: RecordData[]
  load: () => Promise<RecordData[]>
  execute: (row: RecordData) => Promise<unknown>
  onConfirmed: (id: string) => void
}) {
  // Check the whole selected range before the first write, then reuse each domain's guards.
  await readSelectedRows(rows, load)
  for (const row of rows) {
    await execute(row)
    onConfirmed(String(row.id))
  }
}

export function selectionCsv(rows: RecordData[], columns: [string, string][]) {
  if (!columns.length || new Set(columns.map((c) => c[0])).size !== columns.length)
    throw Error('导出字段无效')
  const cell = (value: unknown) => {
    const text =
      value == null ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value)
    return '"' + (/^[\s\uFEFF]*[=+\-@]/.test(text) ? "'" + text : text).replaceAll('"', '""') + '"'
  }
  return new Blob(
    [
      '\uFEFF',
      [columns.map((c) => c[1]), ...rows.map((r) => columns.map(([key]) => r[key]))]
        .map((r) => r.map(cell).join(','))
        .join('\r\n') + '\r\n',
    ],
    { type: 'text/csv;charset=utf-8' },
  )
}
