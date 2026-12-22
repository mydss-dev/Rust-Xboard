import * as React from 'react'
import { cn } from '@/lib/utils'
import { Checkbox } from '@/components/ui/checkbox'
import { pageSelection } from '@/domain/selection'
import { selectionLimit } from '@/domain/list-selection'
import { ArrowLeftRight } from 'lucide-react'

export interface TableSelection {
  label: string
  keys: string[]
  selected: Set<string>
  disabled: boolean
  toggle: (keys: string[], checked: boolean) => void
}
const Selection = React.createContext<TableSelection | undefined>(undefined)
const Header = React.createContext(false)
export type TableColumnKind = 'text' | 'number' | 'metric' | 'status' | 'selection' | 'actions'
const Columns = React.createContext<readonly TableColumnKind[]>([])
type CellProps = React.ComponentProps<'td'> & { columnKind?: TableColumnKind }

function columnStyle(kind: TableColumnKind): React.CSSProperties {
  return {
    textAlign: kind === 'text' ? 'left' : 'center',
    ...(kind === 'actions'
      ? { width: 140, minWidth: 140 }
      : kind === 'selection'
        ? { width: 48 }
        : {}),
  }
}

function alignCells(
  children: React.ReactNode,
  columns: readonly TableColumnKind[],
  offset: number,
) {
  let index = 0
  const visit = (nodes: React.ReactNode): React.ReactNode =>
    React.Children.map(nodes, (node) => {
      if (!React.isValidElement<CellProps>(node)) return node
      if (node.type === React.Fragment)
        return React.cloneElement(node, undefined, visit(node.props.children))
      if (node.type !== TableHead && node.type !== TableCell) return node
      const column = index
      index += Math.max(1, Number(node.props.colSpan) || 1)
      return React.cloneElement(node, {
        columnKind: columns[column] ?? 'text',
        'data-column-index': column + offset,
      } as CellProps)
    })
  return visit(children)
}

function Table({
  className,
  selection,
  columns,
  ...props
}: React.ComponentProps<'table'> & {
  selection?: TableSelection
  columns: readonly TableColumnKind[]
}) {
  const container = React.useRef<HTMLDivElement>(null)
  const [overflow, setOverflow] = React.useState(false)
  const hint = React.useId()
  React.useEffect(() => {
    const element = container.current
    if (!element) return
    const measure = () => setOverflow(element.scrollWidth > element.clientWidth + 1)
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    if (element.firstElementChild) observer.observe(element.firstElementChild)
    measure()
    return () => observer.disconnect()
  }, [])
  return (
    <Columns.Provider value={columns}>
      <Selection.Provider value={selection}>
        {overflow && (
          <div id={hint} className="table-scroll-hint">
            <ArrowLeftRight aria-hidden="true" size={13} />
            左右滑动查看更多
          </div>
        )}
        <div
          ref={container}
          data-slot="table-container"
          className="relative w-full overflow-x-auto"
          tabIndex={overflow ? 0 : undefined}
          aria-describedby={overflow ? hint : undefined}
        >
          <table
            data-slot="table"
            data-column-layout={(selection ? ['selection', ...columns] : columns).join(',')}
            className={cn('w-full min-w-[760px] caption-bottom text-sm', className)}
            {...props}
          />
        </div>
      </Selection.Provider>
    </Columns.Provider>
  )
}

function TableHeader({ className, ...props }: React.ComponentProps<'thead'>) {
  return (
    <Header.Provider value>
      <thead data-slot="table-header" className={cn('[&_tr]:border-b', className)} {...props} />
    </Header.Provider>
  )
}

function TableBody({ className, ...props }: React.ComponentProps<'tbody'>) {
  return (
    <tbody
      data-slot="table-body"
      className={cn('[&_tr:last-child]:border-0', className)}
      {...props}
    />
  )
}

function TableFooter({ className, ...props }: React.ComponentProps<'tfoot'>) {
  return (
    <tfoot
      data-slot="table-footer"
      className={cn('border-t bg-muted/50 font-medium [&>tr]:last:border-b-0', className)}
      {...props}
    />
  )
}

function TableRow({
  className,
  selectionKey,
  children,
  ...props
}: React.ComponentProps<'tr'> & { selectionKey?: string; 'data-state'?: string }) {
  const selection = React.useContext(Selection),
    header = React.useContext(Header),
    columns = React.useContext(Columns)
  const selected = selectionKey != null && selection?.selected.has(selectionKey)
  const Cell = header ? TableHead : TableCell
  return (
    <tr
      data-slot="table-row"
      className={cn(
        'border-b transition-colors hover:bg-muted/50 data-[state=selected]:bg-muted',
        className,
      )}
      {...props}
      data-state={selected ? 'selected' : props['data-state']}
    >
      {selection && (header || selectionKey != null) && (
        <Cell className="w-12 px-4" columnKind="selection" data-column-index={0}>
          <Checkbox
            aria-label={
              header ? `选择当前页${selection.label}` : `选择${selection.label} #${selectionKey}`
            }
            checked={header ? pageSelection(selection.keys, selection.selected) : !!selected}
            disabled={
              selection.disabled ||
              (!header && !selected && selection.selected.size >= selectionLimit)
            }
            onCheckedChange={(checked) =>
              selection.toggle(header ? selection.keys : [selectionKey!], checked === true)
            }
          />
        </Cell>
      )}
      {alignCells(children, columns, selection && (header || selectionKey != null) ? 1 : 0)}
    </tr>
  )
}

function TableHead({
  className,
  columnKind = 'text',
  style,
  ...props
}: React.ComponentProps<'th'> & { columnKind?: TableColumnKind }) {
  return (
    <th
      data-slot="table-head"
      data-column-kind={columnKind}
      style={{ ...style, ...columnStyle(columnKind) }}
      className={cn(
        'h-10 px-4 text-start align-middle font-medium whitespace-nowrap text-foreground *:[[role=checkbox]]:translate-y-0.5',
        className,
      )}
      {...props}
    />
  )
}

function TableCell({ className, columnKind = 'text', style, ...props }: CellProps) {
  return (
    <td
      data-slot="table-cell"
      data-column-kind={columnKind}
      style={{ ...style, ...columnStyle(columnKind) }}
      className={cn(
        'px-4 py-2 align-middle whitespace-nowrap *:[[role=checkbox]]:translate-y-0.5',
        // Wrapped titles and notes need a readable column even on narrow screens.
        className?.split(/\s+/).includes('whitespace-normal') && 'min-w-40',
        className,
        (columnKind === 'number' || columnKind === 'metric') && 'tabular-nums',
      )}
      {...props}
    />
  )
}

function TableCaption({ className, ...props }: React.ComponentProps<'caption'>) {
  return (
    <caption
      data-slot="table-caption"
      className={cn('mt-4 text-sm text-muted-foreground', className)}
      {...props}
    />
  )
}

export { Table, TableHeader, TableBody, TableFooter, TableHead, TableRow, TableCell, TableCaption }
