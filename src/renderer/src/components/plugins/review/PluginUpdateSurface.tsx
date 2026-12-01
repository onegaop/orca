import { useRef, type ReactNode } from 'react'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '../../ui/dialog'
import { SecuritySurface } from '../../ui/security-surface'

/** Routine feedback stays in Settings. Only review owns the window's keyboard focus. */
export function PluginUpdateSurface({
  title,
  review,
  busy,
  onClose,
  children
}: {
  title: string
  review: boolean
  busy: boolean
  onClose: () => void
  children: ReactNode
}): React.JSX.Element {
  const panel = useRef<HTMLElement>(null)
  const previousFocus = useRef<HTMLElement | null>(null)
  return (
    <SecuritySurface>
      <section
        ref={panel}
        tabIndex={-1}
        aria-label={title}
        className={
          review ? undefined : 'relative space-y-2 rounded-lg border bg-card p-3 text-sm shadow-xs'
        }
      >
        {review ? (
          <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
            <DialogContent
              size="form"
              surface="security"
              scrollable
              busy={busy}
              initialFocus="cancel"
              aria-describedby={undefined}
              onOpenAutoFocus={() => {
                previousFocus.current =
                  document.activeElement instanceof HTMLElement ? document.activeElement : null
              }}
              onCloseAutoFocus={(event) => {
                if (previousFocus.current?.isConnected && previousFocus.current !== document.body) {
                  event.preventDefault()
                  previousFocus.current.focus({ preventScroll: true })
                } else if (panel.current?.isConnected) {
                  event.preventDefault()
                  const action = panel.current.querySelector<HTMLElement>(
                    '[data-review-trigger]:not(:disabled)'
                  )
                  const target = action ?? panel.current
                  target.focus({ preventScroll: true })
                }
              }}
            >
              <DialogHeader>
                <DialogTitle>{title}</DialogTitle>
              </DialogHeader>
              {children}
            </DialogContent>
          </Dialog>
        ) : (
          <>
            <h3 className="font-medium">{title}</h3>
            {children}
          </>
        )}
      </section>
    </SecuritySurface>
  )
}
