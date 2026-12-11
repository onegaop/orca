import {
  extendTaskTeardown,
  type TaskTeardownSuffix
} from '../../../shared/agent-session/requests/turn-reply-task-teardown'
import type { JournalStatusItem } from './journal-status-items'

/** Completed task teardown can follow an answer without turning it into commentary. */
export function markerFollowsWork(tools: Iterable<JournalStatusItem>): boolean {
  let suffix: TaskTeardownSuffix | undefined
  for (const { item } of tools) {
    suffix = item.body.kind === 'tool-call' ? extendTaskTeardown(suffix, item.body) : undefined
    if (!suffix) {
      return true
    }
  }
  return suffix?.kind === 'lookup'
}
