import type { NativeChatMessage } from '../../../shared/native-chat/native-chat-types'
import { extractAntigravityUserRequest } from '../../../shared/agent-hook-listener/transcript-lines'

export const USER_REQUEST_OPENER = '<USER_REQUEST>'
const USER_REQUEST_CLOSER = '</USER_REQUEST>'
export const SYSTEM_MESSAGE_SUFFIX =
  /\n*The following is a <SYSTEM_MESSAGE> not actually sent by the user[\s\S]*$/

export function unwrapAntigravityUserText(content: string): string | null {
  if (!content.trim()) {
    return null
  }
  const start = content.indexOf(USER_REQUEST_OPENER)
  const bodyStart = start + USER_REQUEST_OPENER.length
  const end = start === -1 ? -1 : content.indexOf(USER_REQUEST_CLOSER, bodyStart)
  const body = start === -1 ? content : content.slice(bodyStart, end === -1 ? undefined : end)
  return (
    body
      .replace(SYSTEM_MESSAGE_SUFFIX, '')
      .replace(
        /<(?:ADDITIONAL_METADATA|USER_SETTINGS_CHANGE|SYSTEM_MESSAGE)>[\s\S]*?(?:<\/(?:ADDITIONAL_METADATA|USER_SETTINGS_CHANGE|SYSTEM_MESSAGE)>|$)/g,
        ''
      )
      .trim() || null
  )
}

/** Raw unstripped text of a decoded record so reconciliation digests stay aligned with native prompts. */
export function rawAntigravityTranscriptText(
  record: Record<string, unknown>,
  message: NativeChatMessage
): string {
  if (message.role === 'user' && typeof record.content === 'string') {
    const raw = extractAntigravityUserRequest(record.content)
    if (raw !== undefined) {
      return raw
    }
  }
  return message.blocks.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join('\n')
}

/** Unstripped user message copy when stripping changed a prompt exceeding `maxBytes`, for matching pre-fix truncated imports. */
export function oversizedRawAntigravityUserMessage(
  rawText: string,
  message: NativeChatMessage,
  maxBytes: number
): NativeChatMessage | null {
  const first = message.blocks[0]
  return message.role === 'user' &&
    first?.type === 'text' &&
    first.text !== rawText &&
    Buffer.byteLength(rawText, 'utf8') > maxBytes
    ? { ...message, blocks: [{ type: 'text', text: rawText }] }
    : null
}

/** First-closer fallback when `<ADDITIONAL_METADATA>` also holds a literal `</USER_REQUEST>` tag. */
export function extractFirstCloserAntigravityUserRequest(content: unknown): string | undefined {
  if (typeof content !== 'string') {
    return undefined
  }
  const opener = '<USER_REQUEST>'
  const startIndex = content.indexOf(opener)
  if (startIndex === -1) {
    return undefined
  }
  const bodyStart = startIndex + opener.length
  const firstEnd = content.indexOf('</USER_REQUEST>', bodyStart)
  const lastEnd = content.lastIndexOf('</USER_REQUEST>')
  if (firstEnd === -1 || firstEnd === lastEnd) {
    return undefined
  }
  const trimmed = content.slice(bodyStart, firstEnd).replace(/\r\n?/g, '\n').trim()
  return trimmed.length > 0 ? trimmed : undefined
}
