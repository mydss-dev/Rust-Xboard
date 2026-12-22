import { useId, useState, type ReactNode } from 'react'
import { SlidersHorizontal, ChevronDown } from 'lucide-react'
import { Button } from '@/components/ui/button'

/** Keep the desktop toolbar intact; secondary controls expand in place on phones. */
export function ToolbarFilters({ children, active = 0 }: { children: ReactNode; active?: number }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  return (
    <div className="toolbar-filters" data-open={open}>
      <Button
        type="button"
        variant="outline"
        className="toolbar-filter-toggle"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
      >
        <SlidersHorizontal aria-hidden="true" size={16} />
        筛选{active > 0 && `（${active}）`}
        <ChevronDown aria-hidden="true" size={14} className={open ? 'rotate-180' : ''} />
      </Button>
      <div id={id} className="toolbar-filter-fields">
        {children}
      </div>
    </div>
  )
}
