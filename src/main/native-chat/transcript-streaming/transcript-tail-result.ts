import type { NativeChatMessage } from '../../../shared/native-chat/native-chat-types'

export type TranscriptTailLineObserver = (
  line: string,
  fallbackId: string,
  offset: number,
  message: NativeChatMessage | null
) => void

export type TranscriptTailResult<L> = {
  messages: NativeChatMessage[]
  lifecycle?: L
  messageOffsets?: number[]
  consumedTo: number
  hasMore: boolean
  beforeOffset: number
  latestTimestamp?: number
  malformedRecordCount?: number
  oversizedRecordCount?: number
}
