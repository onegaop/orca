import { useCallback, useRef, useState } from 'react'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { useNativeChatImageFrame } from '../images/native-chat-image-original'
import type { NativeChatMediaViewerProps, ViewerActions } from './native-chat-media-viewer-props'
import {
  useNativeChatMediaViewerFocus,
  useNativeChatMediaViewerFocusSession
} from './use-native-chat-media-viewer-focus'
import { useImagePreviewCloseShortcut } from '@/components/editor/viewer-viewport/use-image-preview-close-shortcut'
import { ViewerBody } from './ViewerBody'
export type { NativeChatMediaViewerProps } from './native-chat-media-viewer-props'

/** Full-window image viewer with notes: Annotate, numbered pins and boxes, and a Notes panel. */
export function NativeChatMediaViewer(props: NativeChatMediaViewerProps): React.JSX.Element {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      {props.open ? <ViewerDialogShell {...props} /> : null}
    </Dialog>
  )
}

function ViewerDialogShell(props: NativeChatMediaViewerProps): React.JSX.Element {
  const focusSession = useNativeChatMediaViewerFocusSession()
  const actionsRef = useRef<ViewerActions | null>(null)
  const closeShortcutRef = useImagePreviewCloseShortcut(() => void actionsRef.current?.close())
  const mediaKey = props.imageKey ?? props.source.path ?? props.source.url ?? props.title
  const picture = useNativeChatImageFrame(mediaKey, props)
  // Kept on the stationary shell so repeated Next/Previous clicks never shift the dock under the pointer.
  const [frozenDockTop, setFrozenDockTop] = useState<number | null>(null)
  const focusMedia = useCallback(() => actionsRef.current?.focusMedia(), [])
  const focusHandlers = useNativeChatMediaViewerFocus(focusSession, focusMedia)

  return (
    <DialogContent
      ref={closeShortcutRef}
      aria-describedby={undefined}
      showCloseButton={false}
      surface="media-canvas"
      data-native-chat-copy-image-src={picture.copySrc}
      {...focusHandlers}
      onInteractOutside={(event) => {
        props.onInteractOutside?.(event)
        if (event.defaultPrevented) {
          return
        }
        event.preventDefault()
        void actionsRef.current?.close()
      }}
      onEscapeKeyDown={(event) => actionsRef.current?.onEscapeKeyDown(event)}
      onKeyDown={(event) => actionsRef.current?.onKeyDown(event)}
    >
      <DialogTitle className="sr-only">{props.title}</DialogTitle>
      <ViewerBody
        key={mediaKey}
        {...props}
        actionsRef={actionsRef}
        picture={picture}
        frozenDockTop={frozenDockTop}
        onFreezeDockTop={setFrozenDockTop}
      />
    </DialogContent>
  )
}
