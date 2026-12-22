import { type ReactNode } from 'react'
import { Check } from 'lucide-react'

export function ChoiceCard({
  label,
  displayLabel = label,
  checked,
  onChange,
  compact = false,
}: {
  label: string
  displayLabel?: ReactNode
  checked: boolean
  onChange: (checked: boolean) => void
  compact?: boolean
}) {
  return (
    <label className="relative block min-w-0 cursor-pointer">
      <input
        type="checkbox"
        aria-label={label}
        className="peer sr-only"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span
        className={`flex min-h-11 min-w-0 items-center gap-2.5 rounded-lg border px-3 py-2.5 text-sm transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-ring/50 peer-disabled:cursor-not-allowed peer-disabled:opacity-50 ${checked ? 'border-foreground/50 bg-accent text-foreground' : 'border-border bg-background text-muted-foreground hover:border-foreground/25 hover:bg-muted/40'} ${compact ? 'justify-center' : ''}`}
      >
        <span
          className={`flex size-4 shrink-0 items-center justify-center rounded border ${checked ? 'border-primary bg-primary text-primary-foreground' : 'border-input bg-background'}`}
          aria-hidden="true"
        >
          {checked && <Check className="size-3" strokeWidth={2.5} />}
        </span>
        <span className="min-w-0 break-words">{displayLabel}</span>
      </span>
    </label>
  )
}
