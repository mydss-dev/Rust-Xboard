import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'

function cells(html: string, tag: 'th' | 'td') {
  return [...html.matchAll(new RegExp(`<${tag}\\b([^>]*)>([\\s\\S]*?)<\\/${tag}>`, 'g'))].map(
    (m) => ({
      kind: m[1].match(/data-column-kind="([^"]+)"/)?.[1],
      align: m[1].match(/text-align:([^;" ]+)/)?.[1],
      content: m[2],
    }),
  )
}

describe('shared table column layout', () => {
  it('keeps headers and conditional fragment cells aligned after an automatic selection column', () => {
    const html = renderToStaticMarkup(
      <Table
        columns={['text', 'number', 'metric', 'status', 'actions']}
        selection={{
          label: '记录',
          keys: ['1'],
          selected: new Set(),
          disabled: false,
          toggle() {},
        }}
      >
        <TableHeader>
          <TableRow>
            <TableHead>ID</TableHead>
            <TableHead>金额</TableHead>
            <TableHead>在线用户</TableHead>
            <TableHead>状态</TableHead>
            <TableHead>操作</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow selectionKey="1">
            <>
              <TableCell>1</TableCell>
              {true && (
                <>
                  <TableCell>12.30</TableCell>
                  <TableCell>8</TableCell>
                  <TableCell>正常</TableCell>
                </>
              )}
            </>
            <TableCell>更多操作</TableCell>
          </TableRow>
        </TableBody>
      </Table>,
    )
    expect(cells(html, 'th').map(({ kind, align }) => [kind, align])).toEqual([
      ['selection', 'center'],
      ['text', 'left'],
      ['number', 'center'],
      ['metric', 'center'],
      ['status', 'center'],
      ['actions', 'center'],
    ])
    expect(cells(html, 'td').map(({ kind, align }) => [kind, align])).toEqual(
      cells(html, 'th').map(({ kind, align }) => [kind, align]),
    )
    expect(html).toContain('min-width:140px')
  })

  it('advances across merged cells without shifting the following column', () => {
    const html = renderToStaticMarkup(
      <Table columns={['text', 'number', 'status']}>
        <TableBody>
          <TableRow>
            <TableCell colSpan={2}>汇总</TableCell>
            <TableCell>完成</TableCell>
          </TableRow>
        </TableBody>
      </Table>,
    )
    expect(cells(html, 'td').map((c) => c.align)).toEqual(['left', 'center'])
  })

  it('isolates column definitions between tables', () => {
    const html = renderToStaticMarkup(
      <>
        <Table columns={['number']}>
          <TableBody>
            <TableRow>
              <TableCell>10</TableCell>
            </TableRow>
          </TableBody>
        </Table>
        <Table columns={['text']}>
          <TableBody>
            <TableRow>
              <TableCell>10</TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </>,
    )
    expect(cells(html, 'td').map((c) => c.align)).toEqual(['center', 'left'])
  })
})
