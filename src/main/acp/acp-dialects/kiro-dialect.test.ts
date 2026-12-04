import { expect, it } from 'vitest'
import type { SessionConfigOption } from '../generated/acp-protocol.generated'
import { acpModelMenuModels } from '../options/acp-model-menu'
import { isAdmissibleAgentSessionContextUsage } from '../../../shared/agent-session/conversation-context/agent-session-context-usage-schema'
import { acpSessionSlashCommand } from '../options/acp-session-slash-command'
import { AcpTimelineTranslator } from '../timeline/acp-timeline-translator'
import { KIRO_ACP_DIALECT } from './kiro-dialect'

type SelectOption = Extract<SessionConfigOption, { type: 'select' }>

type KiroEffortMeta =
  | { hasEffort: false }
  | { hasEffort: true; effortLevels: unknown; defaultEffortLevel?: string }

function modelOption(
  currentValue: string,
  models: { value: string; meta?: KiroEffortMeta }[]
): SelectOption {
  return {
    id: 'model',
    name: 'Model',
    category: 'model',
    type: 'select',
    currentValue,
    options: models.map(({ value, meta }) => ({
      value,
      name: value,
      ...(meta ? { _meta: { kiro: meta } } : {})
    }))
  }
}

it('reads Kiro effort capabilities from model choice metadata', () => {
  const option = modelOption('gpt-5.6-sol', [
    {
      value: 'gpt-5.6-sol',
      meta: {
        hasEffort: true,
        effortLevels: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
        defaultEffortLevel: 'high'
      }
    },
    { value: 'amazon-ergo', meta: { hasEffort: false } },
    { value: 'missing' },
    { value: 'malformed', meta: { hasEffort: true, effortLevels: [] } },
    {
      value: 'invalid-default',
      meta: { hasEffort: true, effortLevels: ['low'], defaultEffortLevel: 'high' }
    }
  ])

  expect(KIRO_ACP_DIALECT.modelOptionEfforts?.(option, 'gpt-5.6-sol')).toEqual({
    efforts: [
      { value: 'none', label: 'None' },
      { value: 'low', label: 'Low' },
      { value: 'medium', label: 'Medium' },
      { value: 'high', label: 'High' },
      { value: 'xhigh', label: 'Extra high' },
      { value: 'max', label: 'Max' }
    ],
    defaultEffort: 'high'
  })
  expect(KIRO_ACP_DIALECT.modelOptionEfforts?.(option, 'amazon-ergo')).toEqual({ efforts: [] })
  expect(KIRO_ACP_DIALECT.modelOptionEfforts?.(option, 'missing')).toBeUndefined()
  expect(KIRO_ACP_DIALECT.modelOptionEfforts?.(option, 'malformed')).toBeUndefined()
  expect(KIRO_ACP_DIALECT.modelOptionEfforts?.(option, 'invalid-default')).toEqual({
    efforts: [{ value: 'low', label: 'Low' }]
  })
})

it('uses each Kiro model choice metadata for current and inactive effort menus', () => {
  const option = modelOption('gpt-5.6-sol', [
    {
      value: 'gpt-5.6-sol',
      meta: { hasEffort: true, effortLevels: ['low', 'high'], defaultEffortLevel: 'high' }
    },
    {
      value: 'grok-4.7',
      meta: { hasEffort: true, effortLevels: ['medium', 'xhigh'], defaultEffortLevel: 'xhigh' }
    },
    { value: 'amazon-ergo', meta: { hasEffort: false } }
  ])

  const models = acpModelMenuModels({
    dialect: KIRO_ACP_DIALECT,
    modelOption: option,
    effortOption: null,
    state: null,
    currentModel: 'gpt-5.6-sol'
  })

  expect(models).toEqual([
    {
      id: 'gpt-5.6-sol',
      label: 'gpt-5.6-sol',
      isDefault: false,
      efforts: [
        { value: 'low', label: 'Low' },
        { value: 'high', label: 'High' }
      ],
      defaultEffort: 'high'
    },
    {
      id: 'grok-4.7',
      label: 'grok-4.7',
      isDefault: false,
      efforts: [
        { value: 'medium', label: 'Medium' },
        { value: 'xhigh', label: 'Extra high' }
      ],
      defaultEffort: 'xhigh'
    },
    { id: 'amazon-ergo', label: 'amazon-ergo', isDefault: false, efforts: [] }
  ])
})

it('classifies Kiro ACP skills separately from bundled custom agents', () => {
  expect(
    acpSessionSlashCommand(
      {
        name: 'tdd',
        description: 'Run test-driven workflow',
        input: { hint: 'optional context' },
        _meta: { kiro: { type: 'skill', resource: { resourceType: 'skill' } } }
      },
      KIRO_ACP_DIALECT,
      false
    )
  ).toEqual({
    name: 'tdd',
    kind: 'skill',
    description: 'Run test-driven workflow',
    argumentHint: 'optional context'
  })

  expect(
    acpSessionSlashCommand(
      {
        name: 'general-task-execution',
        description: 'General-purpose sub-agent',
        input: { hint: 'task to delegate' },
        _meta: { kiro: { type: 'custom-agent', resource: { resourceType: 'agent' } } }
      },
      KIRO_ACP_DIALECT,
      false
    )
  ).toEqual({
    name: 'general-task-execution',
    kind: 'command',
    description: 'General-purpose sub-agent',
    argumentHint: 'task to delegate'
  })
})

it("persists Kiro V3's context share, which it states only as a percentage", () => {
  const lane = new AcpTimelineTranslator({ sessionId: 'sess-1', dialect: KIRO_ACP_DIALECT })
  const info = (kiro: unknown) => ({
    sessionId: 'sess-1',
    update: { sessionUpdate: 'session_info_update', _meta: { kiro } }
  })
  // Shape kiro-cli 3.8.1 sends after session/new, breakdown trimmed.
  const captured = info({
    contextUsage: { usagePercentage: 0.9, summarizationThreshold: 80 },
    breakdown: {
      tools: { tokens: 5316, percent: 0.5 },
      yourPrompts: { tokens: 4401, percent: 0.4 }
    },
    kind: 'context_usage',
    usagePercentage: 0.9,
    summarizationThreshold: 80
  })
  const usages = [
    captured,
    info({ kind: 'context_usage', usagePercentage: 1.4 }),
    info({ kind: 'display_error', contextUsage: {}, usagePercentage: 95, message: 'boom' }),
    info({ contextUsage: { usagePercentage: 12.5 } })
  ]
    .flatMap((params, index) => lane.notification('session/update', params, index + 1))
    .flatMap((event) => (event.type === 'context.usage' ? [event.usage] : []))
  expect(usages).toEqual([
    { used: { kind: 'percentage', percentage: 1, capturedAt: 1 } },
    { used: { kind: 'percentage', percentage: 13, capturedAt: 4 } }
  ])
  expect(isAdmissibleAgentSessionContextUsage(usages[0])).toBe(true)

  // Replay during session/load coalesces to one event on finishLoad, rejects overlapping prompts, and keeps dedupe across repeated finishLoad calls.
  const replayed = new AcpTimelineTranslator({ sessionId: 'sess-1', dialect: KIRO_ACP_DIALECT })
  replayed.beginLoad()
  expect(() => replayed.openPrompt('msg-1', 10)).toThrow('ACP prompt overlaps a prompt or load')
  const duringLoad = [info({ kind: 'context_usage', usagePercentage: 20 }), captured].flatMap(
    (params, index) => replayed.notification('session/update', params, index + 10)
  )
  expect(duringLoad).toEqual([])
  expect(replayed.finishLoad()).toEqual([
    {
      type: 'context.usage',
      usage: { used: { kind: 'percentage', percentage: 1, capturedAt: 11 } },
      join: { thread: 'sess-1' }
    }
  ])
  expect(replayed.finishLoad()).toEqual([])
  expect(replayed.notification('session/update', captured, 12)).toEqual([])
})
