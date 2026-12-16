import type React from 'react'
import type { DialogContent } from '@/components/ui/dialog'
import type { NativeChatMediaNote, NativeChatNotesSource } from './native-chat-media-notes'

export type NativeChatMediaViewerProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  src: string | null
  title: string
  source: NativeChatNotesSource
  opener: React.RefObject<Element | null>
  initialNotes?: readonly NativeChatMediaNote[]
  /** Editing an existing composer chip must preserve its saved notes and replacement identity. */
  replacesAttachmentId?: string
  onAttached?: (ids: string[]) => (() => boolean | void) | void | false
  onCleared?: () => () => boolean
  /** Numbering goes on after this: notes already drawn into an image being annotated again. */
  offset?: number
  fallback?: React.ReactNode
  annotatable?: boolean
  annotateHidden?: boolean
  startAnnotating?: boolean
  onInteractOutside?: React.ComponentProps<typeof DialogContent>['onInteractOutside']
  copySrc?: string
  onPrevious?: (() => void) | null
  position?: { index: number; count: number }
  onNext?: (() => void) | null
  kind?: 'image' | 'video'
  onOpenInEditor?: () => void
}
