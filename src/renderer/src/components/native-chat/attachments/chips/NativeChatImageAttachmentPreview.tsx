import { isNativeChatPastedImagePath } from '../../../../../../shared/native-chat/attachments/native-chat-image-label'
import { basename, dirname } from '@/lib/path'
import {
  ImageNumberBadge,
  numberedLabel,
  attachmentLabel,
  RemoveAttachmentButton,
  NativeChatUnavailableImageChip
} from './NativeChatImageAttachmentChipParts'
import { readNativeChatComposerDraft } from '../../drafts/native-chat-composer-draft-store'
import { useEffect, useMemo, useRef, useState } from 'react'
import { FileText, Image as ImageIcon } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { useLocalImageSrcResult } from '@/components/editor/document-images/useLocalImageSrc'
import { NativeChatMediaViewer } from '../../media/notes/NativeChatMediaViewer'
import { useNativeChatAttachmentNotes } from '../../media/notes/native-chat-attachment-notes'
import {
  markNativeChatNotedImageEditing,
  nativeChatNotedImageBeingEdited,
  replaceNativeChatNotedImage,
  restoreNativeChatCleanImage,
  takeNativeChatNotedImage,
  useNativeChatNotesOriginal
} from '../../media/notes/native-chat-chip-notes'
import {
  dismissNativeChatNotesNoticeFor,
  nativeChatNotesRetryingUndo,
  showNativeChatNotesNotice
} from '../../media/notes/native-chat-notes-notice'
import { undoRemoveFailedText } from '../../media/notes/native-chat-notes-reasons'
import {
  nativeChatNotesImageName,
  nativeChatSentNotesNumberMax
} from '../../media/notes/native-chat-media-notes'
import {
  nativeChatNotesMediaKey,
  useNativeChatHeldNotesCount
} from '../../media/notes/native-chat-held-notes'
import { localImagePathToSrc } from '@/components/editor/document-images/local-image-src-path'
import type { NativeChatImageRuntimeContext } from '../../media/images/native-chat-image-runtime-context'
import { useNativeChatImageExport } from '../../media/images/native-chat-image-drag'
import { useNativeChatImageOriginal } from '../../media/images/native-chat-image-original'
import { useNativeChatImageThumbnail } from '../../media/images/native-chat-image-thumbnail'
import { observeTranscriptVisibility } from '../../media/images/native-chat-image-visibility'
import {
  NativeChatUploadFailedAlert,
  NativeChatUploadPendingDisc,
  NativeChatUploadProgressRing
} from '../../files/NativeChatUploadProgressRing'
import { useIsNativeChatStagedFileInScope } from '../../drafts/native-chat-draft-attachment-staging'
import { retryNativeChatStagedUpload } from '../../drafts/native-chat-staged-uploads'
import { useComposerUploadState } from '../uploads/native-chat-upload-refusal-copy'
import {
  copyableNativeChatImageSrc,
  keepPreviewOpenForChatMenu
} from '../../media/images/native-chat-image-copy'
import {
  isAgentConvertibleImagePath,
  isAgentInlineImagePath
} from '../../../../../../shared/native-chat/input/composer/agent-inline-image-types'
import type { NativeChatComposerImageAttachment } from './native-chat-image-attachment'
import { isAgentSessionAttachmentStorePath } from '../../../../../../shared/agent-session/agent-session-attachments'
import { chatImageAccess } from '@/lib/files/access/local-file-access'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import { listedRuntimeEnvironmentRevision } from '@/runtime/rpc/environment-revisions/runtime-environment-revision'
import { runtimeTargetForOwnerEnvironment } from '@/runtime/rpc/targets/runtime-client-target'
import { useAppStoreKey } from '@/store/use-app-store-keys'

// Named annotations keep their filename and put the paste ID on the parent folder.
const NAMED_PASTE_FOLDER = /^orca-paste-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

type Props = {
  terminalHost?: NativeChatImageRuntimeContext
  attachment: NativeChatComposerImageAttachment
  /** Structured-chat image position, shared by prompt chips and send markers. */
  number?: number
  /** The paired server the chat runs on; a file stored there is read back through it. */
  hostEnvironmentId?: string
  /** The draft holding this chip, whose marked images keep their notes. */
  notesScopeKey?: string
  /** Absent where the image only shows, as an answer held to send later does: then it is view-only,
   *  with no Remove and no notes to add. */
  onRemove?: (id: string) => void
}

export function NativeChatImageAttachmentPreview({
  attachment,
  hostEnvironmentId,
  terminalHost,
  notesScopeKey,
  number,
  onRemove
}: Props): React.JSX.Element {
  if (attachment.unavailableName !== undefined) {
    return (
      <NativeChatUnavailableImageChip
        id={attachment.id}
        name={attachment.unavailableName}
        number={number}
        onRemove={onRemove}
      />
    )
  }
  return (
    <NativeChatImageThumbnail
      attachment={attachment}
      hostEnvironmentId={hostEnvironmentId}
      terminalHost={terminalHost}
      notesScopeKey={notesScopeKey}
      number={number}
      onRemove={onRemove}
    />
  )
}

function NativeChatImageThumbnail({
  attachment,
  hostEnvironmentId,
  terminalHost,
  notesScopeKey,
  number,
  onRemove
}: Props): React.JSX.Element {
  const t = useTranslate()
  const [isOpen, setIsOpen] = useState(false)
  // A marked image's notes reopen editable on the media they were made on.
  const notes = useNativeChatAttachmentNotes(notesScopeKey ?? '', attachment.id)
  const [isNearViewport, setIsNearViewport] = useState(false)
  const thumbnailRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const element = thumbnailRef.current
    if (!element || isNearViewport) {
      return
    }
    return observeTranscriptVisibility(element, (visible) => {
      if (visible) {
        setIsNearViewport(true)
      }
    })
  }, [isNearViewport])
  const isPending = attachment.pending === true
  const {
    ctx: uploadCtx,
    state: uploadState,
    progress: uploadProgress,
    failed: uploadFailed,
    failedState: uploadFailedState
  } = useComposerUploadState(attachment.path || undefined)
  const stagedInScope = useIsNativeChatStagedFileInScope(notesScopeKey, attachment.path)
  const isPairedClientStagedImage = Boolean(hostEnvironmentId && notesScopeKey && stagedInScope)
  // A stored attachment is a path on the paired server, read back through that server.
  const readEnvironmentId =
    hostEnvironmentId &&
    isAgentSessionAttachmentStorePath(attachment.path) &&
    !(notesScopeKey && stagedInScope)
      ? hostEnvironmentId
      : undefined
  const expectedEnvironmentPairingRevision = useAppStoreKey(
    'runtimeEnvironments',
    (runtimeEnvironments) => {
      if (!readEnvironmentId) {
        return undefined
      }
      const environment = runtimeEnvironments.find((entry) => entry.id === readEnvironmentId)
      return listedRuntimeEnvironmentRevision(environment, readEnvironmentId)
    }
  )
  const hostReadContext = useMemo(
    () =>
      readEnvironmentId
        ? {
            target: runtimeTargetForOwnerEnvironment(readEnvironmentId),
            worktreeId: null,
            worktreePath: null,
            expectedEnvironmentPairingRevision
          }
        : undefined,
    [expectedEnvironmentPairingRevision, readEnvironmentId]
  )
  // A terminal paste lives in its host's temp directory, outside the structured chat store.
  const terminalPaste =
    terminalHost !== undefined &&
    !attachment.connectionId &&
    (attachment.previewUrl !== undefined ||
      isNativeChatPastedImagePath(attachment.path) ||
      NAMED_PASTE_FOLDER.test(basename(dirname(attachment.path))))
  const local = useLocalImageSrcResult(
    !isPending && (isNearViewport || isOpen) ? localImagePathToSrc(attachment.path) : undefined,
    attachment.path,
    attachment.connectionId,
    terminalPaste ? terminalHost : hostReadContext,
    // Why chat-image: a draft handed off from the host queue may carry paths a paired client chose.
    chatImageAccess()
  )
  // Use the immediate clipboard preview for thumbnails and prefer the stored file for full-size viewing.
  const preview = useNativeChatImageOriginal(attachment.previewUrl)
  const file = useNativeChatImageThumbnail(
    local.src,
    !isPending && local.status !== 'failed',
    { targetWidth: 192, targetHeight: 192, crop: 'cover-center' },
    local.cacheKey
  )
  const fileSrc = local.status === 'ready' && !file.previousSrc ? local.src : undefined
  const localSrc = fileSrc
  const thumbnailSrc = preview.src ?? file.src ?? localSrc
  const imageExport = useNativeChatImageExport(thumbnailSrc, fileSrc)
  const canRetryRead = !isPending && local.status === 'failed' && local.cacheKey !== null
  const canRetryUpload = uploadFailedState && uploadCtx === null
  const fullSizeSrc = localSrc ?? attachment.previewUrl
  // Reopened, a marked image is edited on its clean original; the viewer waits until that is read.
  const original = useNativeChatNotesOriginal(notes, isOpen, hostReadContext)
  // A marked image is named for the media its notes are on, not as a generic pasted image.
  const filename = notes
    ? nativeChatNotesImageName(notes.mediaName, undefined)
    : attachmentLabel(attachment.path, t)
  const converting =
    attachment.pendingName !== undefined && isAgentConvertibleImagePath(attachment.pendingName)
  const pendingLabel = !attachment.pendingName
    ? t('components.native-chat.composer.imageSaving', 'Saving pasted image…')
    : converting
      ? t('components.native-chat.composer.convertingImage', 'Converting {{name}} to JPEG…', {
          name: attachment.pendingName
        })
      : t('components.native-chat.composer.uploadingFile', 'Uploading {{name}}…', {
          name: attachment.pendingName
        })
  const label = !isPending
    ? filename
    : converting
      ? pendingLabel
      : (attachment.pendingName ?? pendingLabel)
  // A dropped document uploads as a chip too, and becomes an `@` reference once stored.
  const isFile =
    attachment.pendingName !== undefined &&
    !converting &&
    !isAgentInlineImagePath(attachment.pendingName)
  const KindIcon = isFile ? FileText : ImageIcon
  // The thumbnail may be the downscaled clipboard preview; copy only the file.
  const copySrc = copyableNativeChatImageSrc(localSrc)
  // Notes kept for this image while the message box held a command mark it too.
  const plainSource = {
    path: attachment.path,
    ...(attachment.connectionId ? { connectionId: attachment.connectionId } : {})
  }
  const keptCount = useNativeChatHeldNotesCount(
    notesScopeKey,
    attachment.path ? nativeChatNotesMediaKey(plainSource) : undefined
  )
  const notesLabel = notes
    ? t('components.native-chat.notes.chipCount', '{{count}} notes', {
        defaultValue_one: '{{count}} note',
        count: notes.notes.length
      })
    : keptCount > 0
      ? t('components.native-chat.notes.kept', 'Notes kept')
      : null
  // Reopened in the viewer: these notes are being edited and are replaced when it closes.
  const editing = isOpen && notes !== null
  useEffect(() => {
    if (!editing || !notesScopeKey) {
      return undefined
    }
    // Reopened, the group is no longer the one its "added" line can undo, and it sits out Send.
    dismissNativeChatNotesNoticeFor(notesScopeKey, attachment.id)
    return markNativeChatNotedImageEditing(notesScopeKey, attachment.id)
  }, [attachment.id, editing, notesScopeKey])
  const remove = (): void => {
    if (!notes || !notesScopeKey) {
      onRemove?.(attachment.id)
      return
    }
    // Removing it would close another viewer's edit of it (here or in another window) under it.
    if (nativeChatNotedImageBeingEdited(notesScopeKey, attachment.id)) {
      showNativeChatNotesNotice(notesScopeKey, {
        text: t(
          'components.native-chat.notes.removeWhileEditing',
          'Finish editing elsewhere first.'
        )
      })
      return
    }
    // Its words stay saved until the draft without it is, so a restart never finds it without them.
    const putBack = takeNativeChatNotedImage(notesScopeKey, attachment.id, true)
    showNativeChatNotesNotice(notesScopeKey, {
      text: t('components.native-chat.notes.notesRemoved', '{{count}} notes removed', {
        defaultValue_one: '{{count}} note removed',
        count: notes.notes.length
      }),
      undo: nativeChatNotesRetryingUndo(notesScopeKey, putBack, undoRemoveFailedText(t))
    })
  }

  return (
    <>
      <div ref={thumbnailRef} className="relative size-14 shrink-0">
        <button
          type="button"
          aria-label={numberedLabel(
            number,
            isPending
              ? pendingLabel
              : uploadFailedState
                ? uploadCtx === null
                  ? `${label}: ${uploadFailedState.reason}`
                  : `${label}, not uploaded`
                : `${t('components.native-chat.composer.viewAttachment', 'View image')}: ${label}`,
            t
          )}
          aria-busy={isPending}
          disabled={!canRetryUpload && !thumbnailSrc && !canRetryRead}
          title={
            uploadFailedState && uploadCtx === null
              ? uploadFailedState.reason
              : uploadProgress !== undefined
                ? `${label} (${uploadProgress}%)`
                : label
          }
          data-native-chat-copy-image-src={copySrc}
          data-native-chat-attachment-id={attachment.id}
          onClick={() =>
            canRetryUpload ? retryNativeChatStagedUpload(attachment.path) : setIsOpen(true)
          }
          className={`relative flex size-full items-center justify-center overflow-hidden rounded-md border bg-chat-canvas transition-colors hover:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring${uploadFailed ? ' border-destructive/70' : ' border-border'}`}
        >
          {thumbnailSrc ? (
            <img
              src={thumbnailSrc}
              alt={label}
              className={`size-full object-cover transition-opacity duration-200${isPending || editing || uploadProgress !== undefined || uploadFailed ? ' opacity-55' : ''}`}
            />
          ) : isPending ? (
            <NativeChatUploadPendingDisc />
          ) : (
            <KindIcon className="size-5 text-muted-foreground" />
          )}
          {imageExport.dragSource}
        </button>
        {isPending && thumbnailSrc ? (
          <NativeChatUploadPendingDisc className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2" />
        ) : uploadFailed ? (
          <NativeChatUploadFailedAlert className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2" />
        ) : (
          <NativeChatUploadProgressRing
            state={uploadState}
            label={label}
            className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2"
          />
        )}
        {uploadFailed ? null : <ImageNumberBadge number={number} />}
        {notesLabel ? (
          <span
            title={notesLabel}
            className="pointer-events-none absolute inset-x-0.5 bottom-0.5 truncate rounded bg-background/90 px-1 text-center text-2xs font-medium text-foreground tabular-nums"
          >
            {editing ? t('components.native-chat.notes.editing', 'Editing…') : notesLabel}
          </span>
        ) : null}

        {onRemove ? <RemoveAttachmentButton onRemove={remove} /> : null}
      </div>
      <NativeChatMediaViewer
        open={isOpen && (!notes || Boolean(original.src) || original.failed)}
        onOpenChange={setIsOpen}
        key={notes ? (original.src ? 'original' : 'marked') : 'plain'}
        src={(notes ? original.src : null) ?? fullSizeSrc ?? null}
        title={notes?.mediaName ?? label}
        source={notes?.source ?? plainSource}
        opener={thumbnailRef}
        initialNotes={notes && original.src ? notes.notes : undefined}
        // Numbering goes on from the copy these notes were first drawn on.
        offset={
          notes?.offset ??
          (isOpen && notesScopeKey
            ? nativeChatSentNotesNumberMax(readNativeChatComposerDraft(notesScopeKey).text)
            : 0)
        }
        // Notes go to a chat's message box: a chip outside one (an item comment, the browser's
        // annotation strip) only views. Without its clean original a marked image can only be
        // viewed too: new marks would land on old ones.
        annotatable={
          Boolean(onRemove && notesScopeKey) &&
          !isPairedClientStagedImage &&
          (!notes || Boolean(original.src))
        }
        annotateHidden={isPairedClientStagedImage}
        replacesAttachmentId={attachment.id}
        // The marked image takes this chip's place; Undo puts this chip and its notes back.
        onAttached={
          notesScopeKey && onRemove
            ? () => replaceNativeChatNotedImage(notesScopeKey, attachment.id)
            : undefined
        }
        onCleared={
          notes && notesScopeKey && onRemove
            ? () => restoreNativeChatCleanImage(notesScopeKey, attachment.id, notes)
            : undefined
        }
        onInteractOutside={keepPreviewOpenForChatMenu}
        copySrc={copyableNativeChatImageSrc(fileSrc)}
        fallback={
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            {isPending ? (
              <>
                <LoadingSpinner className="size-4" />
                {pendingLabel}
              </>
            ) : (
              <>
                <ImageIcon className="size-4" />
                {t(
                  'components.native-chat.composer.imagePreviewUnavailable',
                  'Preview unavailable'
                )}
              </>
            )}
          </div>
        }
      />
    </>
  )
}
