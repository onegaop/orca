import { stripAnsiEscapeSequences } from '../../shared/terminal/protocol/escape/ansi-escape-sequences'
import type { AgentCliUpdateAgent } from '../../shared/agent-launch/installation/agent-cli-update'
import { AGENT_CLI_PRODUCT_NAMES } from '../../shared/agent-launch/installation/agent-cli-product-names'
import { englishTranslate } from '../../shared/i18n/english-translate'
import { getRuntimeDesktopSurface } from '../runtime/construction/runtime-desktop-surface'

// Spinners send the cursor back to the line start with a large count (e.g. ESC[999D); a short move
// only nudges within the line, so it stays text-preserving.
// oxlint-disable-next-line no-control-regex -- ESC is the sequence being matched.
const BACK_TO_LINE_START = /\u001b\[\d{3,}D/g

/**
 * An updater's output as a person reads it after the fact: plain text, and a spinner or progress
 * line that redraws itself (carriage return, or the cursor sent back to the line start) keeps only
 * its last frame.
 */
export function plainUpdaterOutput(text: string): string {
  return text
    .replace(BACK_TO_LINE_START, '\r')
    .split('\n')
    .map((line) => {
      const frames = stripAnsiEscapeSequences(line).split('\r')
      return frames.findLast((frame) => frame.trim() !== '') ?? ''
    })
    .join('\n')
    .trim()
}

export function agentCliUpdateVersionNote(
  agent: AgentCliUpdateAgent,
  location: string,
  version: string | null,
  latest: string | null
): string {
  const translate = getRuntimeDesktopSurface().translateNotification ?? englishTranslate
  const product = AGENT_CLI_PRODUCT_NAMES[agent]
  if (!version) {
    return translate(
      'agentCliUpdate.unreadAfterUpdate',
      'Orca could not read the version of {{location}} after the update.',
      { location }
    )
  }
  if (!latest) {
    return translate(
      'agentCliUpdate.readsVersion',
      'Orca reads {{agent}} {{version}} from {{location}}.',
      { agent: product, version, location }
    )
  }
  return translate(
    'agentCliUpdate.readsBehindLatest',
    'Orca reads {{agent}} {{version}} from {{location}}; the latest release is {{latest}}.',
    { agent: product, version, location, latest }
  )
}
