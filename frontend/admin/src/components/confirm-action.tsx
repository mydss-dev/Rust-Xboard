import { FormActions } from '@/components/form-actions'
import { useSyncExternalStore, useState } from 'react'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

type Confirmation = {
  title: string
  description: string
  confirmLabel?: string
  destructive?: boolean
  confirmation?: { expected: string; label: string }
}
type Request = Confirmation & { resolve: (result: boolean) => void }
let request: Request | null = null
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
function finish(result: boolean) {
  const current = request
  request = null
  listeners.forEach((listener) => listener())
  current?.resolve(result)
}
export function confirmAction(options: Confirmation): Promise<boolean> {
  // A second click must not queue a stale destructive action behind an open confirmation.
  if (request) return Promise.resolve(false)
  return new Promise((resolve) => {
    request = { ...options, resolve }
    listeners.forEach((listener) => listener())
  })
}
export function ConfirmationHost() {
  const current = useSyncExternalStore(
    subscribe,
    () => request,
    () => null,
  )
  return current ? <ConfirmationDialog key={current.title} request={current} /> : null
}
function ConfirmationDialog({ request: current }: { request: Request }) {
  const [input, setInput] = useState('')
  const ready = !current.confirmation || input === current.confirmation.expected
  return (
    <Dialog open onOpenChange={(open) => !open && finish(false)}>
      <DialogContent
        className="confirm-dialog"
        onInteractOutside={(event) => event.preventDefault()}
      >
        <form
          className="min-w-0 space-y-5"
          onSubmit={(event) => {
            event.preventDefault()
            if (ready) finish(true)
          }}
        >
          <DialogHeader>
            <DialogTitle>{current.title}</DialogTitle>
            <DialogDescription className="whitespace-pre-line break-words">
              {current.description}
            </DialogDescription>
          </DialogHeader>
          {current.confirmation && (
            <label className="field">
              {current.confirmation.label}
              <Input
                aria-label={current.confirmation.label}
                value={input}
                onChange={(event) => setInput(event.target.value)}
                autoComplete="off"
              />
            </label>
          )}
          <DialogFooter className="flex-row justify-end">
            <FormActions>
              <Button type="button" variant="outline" onClick={() => finish(false)} autoFocus>
                取消
              </Button>
              <Button
                type="submit"
                variant={current.destructive ? 'destructive' : 'default'}
                disabled={!ready}
              >
                {current.confirmLabel ?? '确认执行'}
              </Button>
            </FormActions>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
