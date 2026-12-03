import { join } from 'node:path'
import { homedir } from 'node:os'
import { ANTIGRAVITY_HISTORY_ROOTS } from '../../../shared/agent-session/lifecycle/provider-handles/antigravity-session-origin'
import { toHostReadableTranscriptPath } from './host-readable-transcript-path'
import { isSafeSessionIdPathSegment } from './session-id-path-segment'

// The full transcript keeps tool args that the compact one truncates.
const ANTIGRAVITY_TRANSCRIPT_FILES = ['transcript_full.jsonl', 'transcript.jsonl']

export function antigravityHostBrainDirs(): string[] {
  return ANTIGRAVITY_HISTORY_ROOTS.map((origin) => join(homedir(), '.gemini', origin, 'brain'))
}

export async function resolveAntigravityHookTranscript(
  filename: string,
  options: Parameters<typeof toHostReadableTranscriptPath>[1]
): Promise<string | null> {
  if (/([\\/])transcript\.jsonl$/i.test(filename)) {
    const preferred = filename.replace(/([\\/])transcript\.jsonl$/i, '$1transcript_full.jsonl')
    const full = await toHostReadableTranscriptPath(preferred, options)
    if (full) {
      return full
    }
  }
  return toHostReadableTranscriptPath(filename, options)
}

export async function findAntigravityBrainTranscript(
  brainDir: string,
  sessionId: string,
  signal?: AbortSignal
): Promise<string | null> {
  if (!isSafeSessionIdPathSegment(sessionId)) {
    return null
  }
  const logsDir = join(brainDir, sessionId, '.system_generated', 'logs')
  for (const filename of ANTIGRAVITY_TRANSCRIPT_FILES) {
    const candidate = await toHostReadableTranscriptPath(join(logsDir, filename), { signal })
    if (candidate) {
      return candidate
    }
  }
  return null
}
