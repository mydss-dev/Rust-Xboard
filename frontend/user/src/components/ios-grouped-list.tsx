import type { ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import { cn } from '@/lib/utils'

export function IosGroup({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('ios-group', className)}>{children}</div>
}
export function IosRow({ icon, label, detail, value, to, onClick, tone = 'blue' }: {
  icon: ReactNode; label: string; detail?: string; value?: ReactNode; to?: string; onClick?: () => void; tone?: string
}) {
  const content = <><span className={`ios-row-icon ios-tone-${tone}`}>{icon}</span><span className='min-w-0 flex-1'><span className='block truncate text-[15px] font-medium'>{label}</span>{detail && <span className='mt-0.5 block text-xs leading-5 text-muted-foreground'>{detail}</span>}</span>{value && <span className='shrink-0 text-sm tabular-nums text-muted-foreground'>{value}</span>}{(to || onClick) && <ChevronRight className='size-4 shrink-0 text-muted-foreground/60' />}</>
  if (to) return <Link className='ios-row' to={to}>{content}</Link>
  if (onClick) return <button type='button' className='ios-row w-full text-left' onClick={onClick}>{content}</button>
  return <div className='ios-row'>{content}</div>
}
export function IosSwitch({ checked, onChange, disabled, label }: { checked: boolean; onChange: () => void; disabled?: boolean; label: string }) {
  return <button type='button' role='switch' aria-checked={checked} aria-label={label} disabled={disabled} onClick={onChange} className='ios-switch'><span className='ios-switch-track'><span className='ios-switch-thumb' /></span></button>
}
