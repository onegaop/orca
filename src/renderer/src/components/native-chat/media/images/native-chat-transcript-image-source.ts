import type { NativeChatBlock } from '../../../../../../shared/native-chat/native-chat-types'
import { chatImageAccess } from '../../../../lib/files/access/local-file-access'
import type { RuntimeFileOperationArgs } from '../../../../runtime/files/runtime-file-client-types'
import { localImagePathToSrc } from '../../../editor/document-images/local-image-src-path'
import {
  getLocalImageCacheKey,
  useLocalImageSrc
} from '../../../editor/document-images/useLocalImageSrc'

export function renderableImageSource(source: string | undefined): boolean {
  return Boolean(source && /^(?:https?|data|blob):/i.test(source))
}

export function transcriptImageIdentity(
  block: Extract<NativeChatBlock, { type: 'image-ref' }>,
  runtimeContext: RuntimeFileOperationArgs | null | undefined
): string {
  const source = block.url?.trim() || block.path
  const filePath = block.path ?? source ?? ''
  if (renderableImageSource(source)) {
    return `external\0${source ?? ''}`
  }
  return `${source ?? ''}\0${filePath}\0${
    runtimeContext === null
      ? 'unresolved'
      : runtimeContext === undefined
        ? 'pending'
        : getLocalImageCacheKey(source ?? '', runtimeContext.connectionId, runtimeContext)
  }`
}

// Roles do not prove who chose an auto-loaded path; main must validate local images by real file type.
export const TRANSCRIPT_IMAGE_ACCESS = chatImageAccess()

export type ImageRef = Extract<NativeChatBlock, { type: 'image-ref' }>

export function transcriptImageLocalRawSrc(block: ImageRef | undefined): string | undefined {
  const url = block?.url?.trim() || undefined
  if (url) {
    return renderableImageSource(url) ? undefined : url
  }
  return block?.path ? localImagePathToSrc(block.path) : undefined
}

/** One image's bytes while `active`, read from its owner (a URL loads as itself). */
export function useTranscriptImageSrc(
  block: ImageRef | undefined,
  runtimeContext: RuntimeFileOperationArgs | null | undefined,
  active: boolean
): { source: string | undefined; displaySrc: string | undefined; external: boolean } {
  const source = block?.url?.trim() || block?.path
  const filePath = block?.path ?? source ?? ''
  const external = renderableImageSource(source)
  const localRawSrc = transcriptImageLocalRawSrc(block)
  const localSrc = useLocalImageSrc(
    active && !external && runtimeContext !== undefined ? localRawSrc : undefined,
    filePath,
    runtimeContext?.connectionId,
    runtimeContext,
    TRANSCRIPT_IMAGE_ACCESS
  )
  return { source, displaySrc: external && active ? source : localSrc, external }
}
