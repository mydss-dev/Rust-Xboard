import { type ReactNode } from 'react'

export function FormSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="form-section" aria-label={title}>
      <h3 className="form-section-title">{title}</h3>
      {children}
    </section>
  )
}
