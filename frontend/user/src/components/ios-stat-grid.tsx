import type { ReactNode } from 'react'

export function IosStatGrid({ items }: { items: { label: string; icon: ReactNode; value: ReactNode; valueClassName?: string }[] }) {
  return <div className='ios-stat-grid'>{items.map(item => <div className='ios-stat-cell' key={item.label}>
    <div className='ios-stat-label'>{item.icon}<span>{item.label}</span></div>
    <div className={`ios-stat-value ${item.valueClassName ?? ''}`}>{item.value}</div>
  </div>)}</div>
}
