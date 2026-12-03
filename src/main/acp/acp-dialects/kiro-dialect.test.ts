import { expect, it } from 'vitest'
import type { SessionConfigOption } from '../generated/acp-protocol.generated'
import { acpModelMenuModels } from '../options/acp-model-menu'
import { acpSessionSlashCommand } from '../options/acp-session-slash-command'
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
