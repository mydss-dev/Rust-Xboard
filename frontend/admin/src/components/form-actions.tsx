import { type ReactNode } from 'react'

export function FormActions({
  auxiliary,
  children,
}: {
  auxiliary?: ReactNode
  children: ReactNode
}) {
  return (
    <div className="form-actions">
      {auxiliary && <div className="form-actions-auxiliary">{auxiliary}</div>}
      <div className="form-actions-primary">{children}</div>
    </div>
  )
}
