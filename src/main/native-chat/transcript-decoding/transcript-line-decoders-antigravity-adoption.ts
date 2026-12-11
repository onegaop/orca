import type { NativeChatMessage } from '../../../shared/native-chat/native-chat-types'
import { parseJsonObject } from '../../ai-vault/parsing/session-json-object'
import { decodeAntigravityJournalTextStep } from './antigravity-journal-text-step'

/** One agy transcript step as adoption chat history: the person's request or the model's reply text. */
export function decodeAntigravityAdoptionLine(
  line: string
): { recordId: string; message: NativeChatMessage } | null {
  const record = parseJsonObject(line)
  return record ? decodeAntigravityJournalTextStep(record) : null
}
