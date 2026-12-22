import { createContext, useContext, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { PageTitle } from '@/components/common'

const ActionTarget = createContext<HTMLDivElement | null>(null)

// Tab content keeps its own query and action state while sharing one header position.
export function PageLayout({
  title,
  description,
  children,
}: {
  title: string
  description: string
  children: ReactNode
}) {
  const [target, setTarget] = useState<HTMLDivElement | null>(null)
  return (
    <ActionTarget.Provider value={target}>
      <PageTitle title={title} description={description} actionsRef={setTarget} />
      {children}
    </ActionTarget.Provider>
  )
}

export function PageActions({ children }: { children: ReactNode }) {
  const target = useContext(ActionTarget)
  return target ? createPortal(children, target) : null
}
