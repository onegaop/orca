import { readdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { AgentSubagentSnapshot } from '../../../agent-status/contracts/agent-status-subagent-snapshot'
import { isRecord } from '../../../agent-status/child-work/agent-status-child-work-value-guards'
import { readPathFromKeys } from '../../../agent-session/lifecycle/agent-session-resume'
import { readNodeFileWithinLimit } from '../../../file-content/node-bounded-file-reader'
import { readFirstString } from '../../interactive-tool'
import type { AgentHookEventPayload, AntigravityChildWork } from '../../listener-event'
import type { HookListenerState } from '../../listener-state'
import { parseAgentHookJson } from '../../request-body'
import {
  readFirstTranscriptRecordAsync,
  readLastTextFromTranscriptAsync
} from '../../transcript-reader'
import { isAntigravityStopStillBusy } from './antigravity-event-rules'
import { extractAntigravityToolFields } from './antigravity-tool-fields'
import { updatedAntigravityTerminalPane } from './antigravity-transcript-prefetch-scope'

const MAX_ROSTER_MEMBERS = 64
const MAX_METADATA_BYTES = 256 * 1024
const BRAIN_LOG_SUFFIX = /[\\/]\.system_generated[\\/]logs[\\/]transcript(?:_full)?\.jsonl$/

type ChildHook = {
  seenAt: number
  state: 'working' | 'waiting' | 'done'
  toolName?: string
  toolInput?: string
  model?: string
}

type Member = {
  id: string
  name: string
  kind: string
  worker: boolean
  awake: boolean
  model?: string
  startedAt?: number
  settled?: boolean
}

export type AntigravityTerminalRoster = {
  rootId: string
  brainDir: string
  startedAt: number
  observed: Map<string, ChildHook>
  members?: readonly Member[]
}

export function antigravityTerminalBrain(
  payload: Record<string, unknown>,
  transcript: string | undefined
): string | undefined {
  return (
    readPathFromKeys(payload, ['artifactDirectoryPath', 'artifact_directory_path']) ??
    (transcript && BRAIN_LOG_SUFFIX.test(transcript)
      ? transcript.replace(BRAIN_LOG_SUFFIX, '')
      : undefined)
  )
}

async function readRecord(path: string): Promise<Record<string, unknown> | undefined> {
  try {
    const { buffer } = await readNodeFileWithinLimit(path, MAX_METADATA_BYTES, {
      regularFileOnly: true
    })
    const decoded = parseAgentHookJson(buffer.toString('utf8'))
    return isRecord(decoded) ? decoded : undefined
  } catch {
    return undefined
  }
}

async function readMemberTranscript(brainDir: string, id: string) {
  if (!/^[\w-]+$/.test(id)) {
    return {}
  }
  const path = join(dirname(brainDir), id, '.system_generated', 'logs', 'transcript.jsonl')
  let settled: boolean | undefined, model: string | undefined
  const [first] = await Promise.all([
    readFirstTranscriptRecordAsync(path),
    readLastTextFromTranscriptAsync(path, (line) => {
      try {
        const record = parseAgentHookJson(line)
        if (!isRecord(record) || record.type !== 'PLANNER_RESPONSE') {
          return undefined
        }
        settled =
          ['DONE', 'ERROR', 'CANCELLED'].includes(String(record.status)) &&
          (!Array.isArray(record.tool_calls) || record.tool_calls.length === 0)
        model = readTerminalModel(record, ['model'])
        return line
      } catch {
        return undefined
      }
    })
  ])
  const startedAt = isRecord(first) ? Date.parse(String(first.created_at)) : Number.NaN
  return { startedAt: Number.isFinite(startedAt) ? startedAt : undefined, settled, model }
}

function readTerminalModel(record: Record<string, unknown>, keys: string[]): string | undefined {
  const model = readFirstString(record, keys)
  return model?.toLowerCase() === 'auto' ? undefined : model
}

export async function readAntigravityTerminalMembers(
  brainDir: string,
  rootId: string
): Promise<Member[]> {
  const metadata = join(brainDir, '.system_generated')
  const directory = join(metadata, 'subagents')
  const [swarm, names] = await Promise.all([
    readRecord(join(metadata, 'swarm', 'members.json')),
    readdir(directory).catch(() => [])
  ])
  const members = new Map<string, Member>()
  if (isRecord(swarm?.members)) {
    for (const [name, entry] of Object.entries(swarm.members).slice(0, MAX_ROSTER_MEMBERS)) {
      const id = isRecord(entry)
        ? readFirstString(entry, ['conversation_id', 'conversationId'])
        : undefined
      if (!id || id === rootId || !isRecord(entry) || entry.role === 'coordinator') {
        continue
      }
      members.set(id, {
        id,
        name,
        kind: 'Swarm Worker',
        worker: true,
        awake:
          entry.phase === 'RUNNING' &&
          entry.desired_state !== 'KILLED' &&
          entry.killed !== true &&
          entry.wake_mode !== 'mentions',
        model: readTerminalModel(entry, ['applied_model', 'model'])
      })
    }
  }
  const disk = await Promise.all(
    names
      .filter((name) => name.endsWith('.json'))
      .slice(0, MAX_ROSTER_MEMBERS)
      .map((name) => readRecord(join(directory, name)))
  )
  for (const entry of disk) {
    const id = entry ? readFirstString(entry, ['conversationId', 'conversation_id']) : undefined
    if (!entry || !id || id === rootId || members.has(id)) {
      continue
    }
    const descriptor = isRecord(entry.subagentDescriptor) ? entry.subagentDescriptor : {}
    const kind = readFirstString(descriptor, ['typeName', 'type_name']) ?? 'subagent'
    members.set(id, {
      id,
      name: readFirstString(descriptor, ['role']) ?? kind,
      kind,
      worker: false,
      awake: entry.state !== 'SUBAGENT_STATE_KILLED'
    })
  }
  return Promise.all(
    [...members.values()].slice(0, MAX_ROSTER_MEMBERS).map(async (member) => {
      if (!member.awake) {
        return member
      }
      const evidence = await readMemberTranscript(brainDir, member.id)
      return { ...evidence, ...member, model: member.model ?? evidence.model }
    })
  )
}

export function recordAntigravityTerminalChild(
  roster: AntigravityTerminalRoster,
  id: string,
  name: unknown,
  payload: Record<string, unknown>
): void {
  if (
    !['PreInvocation', 'PostInvocation', 'PreToolUse', 'PostToolUse', 'Stop'].includes(String(name))
  ) {
    return
  }
  if (!roster.observed.has(id) && roster.observed.size >= MAX_ROSTER_MEMBERS) {
    return
  }
  const previous = roster.observed.get(id)
  const tool =
    name === 'PreToolUse' ? extractAntigravityToolFields('PreToolUse', payload) : undefined
  const state =
    name === 'Stop' && !isAntigravityStopStillBusy(payload)
      ? 'done'
      : tool?.toolName === 'ask_question' || tool?.toolName === 'ask_permission'
        ? 'waiting'
        : 'working'
  roster.observed.set(id, {
    seenAt: previous?.seenAt ?? Date.now(),
    state,
    model: readTerminalModel(payload, ['modelName', 'model']) ?? previous?.model,
    toolName: tool?.toolName,
    toolInput: tool?.toolInput
  })
}

export function activeAntigravityTerminalMembers(
  roster: AntigravityTerminalRoster
): AgentSubagentSnapshot[] {
  const members = roster.members ?? []
  const ids = new Set(members.map((member) => member.id))
  const observed = [...roster.observed.keys()]
    .filter((id) => !ids.has(id))
    .map((id): Member => ({ id, name: 'Subagent', kind: 'subagent', worker: false, awake: true }))
  return [...members, ...observed].flatMap((member): AgentSubagentSnapshot[] => {
    const hook = roster.observed.get(member.id)
    if (!member.awake || hook?.state === 'done' || (!member.worker && member.settled && !hook)) {
      return []
    }
    return [
      {
        id: member.id,
        description: member.name,
        agentType: member.kind,
        model: member.worker ? (member.model ?? hook?.model) : (hook?.model ?? member.model),
        state: hook?.state === 'waiting' ? 'waiting' : 'working',
        toolName: hook?.toolName,
        toolInput: hook?.toolInput,
        startedAt: member.startedAt ?? hook?.seenAt ?? roster.startedAt
      }
    ]
  })
}

export function projectAntigravityTerminalRoster<T extends AgentHookEventPayload>(
  event: T,
  work: AntigravityChildWork
): T {
  const roster = work.terminalRoster
  if (!roster || event.providerSession?.id !== roster.rootId) {
    return event
  }
  const subagents = activeAntigravityTerminalMembers(roster)
  const lead = event.payload.mainAgent
  const waiting = subagents.some((agent) => agent.state === 'waiting')
  const held = subagents.length > 0 || (work.commands?.size ?? 0) > 0 || work.swarmWaitParked
  const state = waiting
    ? 'waiting'
    : subagents.length > 0 || (lead?.state === 'done' && held)
      ? 'working'
      : (lead?.state ?? event.payload.state)
  return {
    ...event,
    hookEventName: undefined,
    hasExplicitPrompt: undefined,
    statusAdmissionSession: undefined,
    payload: { ...event.payload, state, subagents: subagents.length ? subagents : undefined }
  }
}

export function antigravityTerminalHookUpdate(
  state: HookListenerState
): AgentHookEventPayload | undefined {
  const paneKey = updatedAntigravityTerminalPane()
  if (!paneKey) {
    return undefined
  }
  const original = state.lastStatusByPaneKey.get(paneKey)
  const work = state.antigravityChildWorkByPaneKey.get(paneKey)
  if (!original || !work) {
    return undefined
  }
  const next = projectAntigravityTerminalRoster(original, work)
  return next.payload.state !== original.payload.state ||
    JSON.stringify(next.payload.subagents) !== JSON.stringify(original.payload.subagents)
    ? next
    : undefined
}
