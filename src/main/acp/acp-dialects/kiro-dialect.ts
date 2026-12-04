import { fileURLToPath } from 'node:url'
import { z } from 'zod'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import { acpSelectChoices } from '../options/acp-select-choices'
import type { SessionConfigOption, ToolCallUpdate } from '../generated/acp-protocol.generated'
import type { AcpAdvertisedEfforts, AcpDialect, AcpDialectNotification } from './acp-dialect'

const skillMetaSchema = lazyZodSchema(() =>
  z.looseObject({
    _meta: z.looseObject({ kiro: z.looseObject({ type: z.literal('skill') }) })
  })
)

const modelEffortMetaSchema = lazyZodSchema(() =>
  z.looseObject({
    _meta: z.looseObject({
      kiro: z.discriminatedUnion('hasEffort', [
        z.looseObject({ hasEffort: z.literal(false) }),
        z.looseObject({
          hasEffort: z.literal(true),
          effortLevels: z.array(z.string().min(1)).min(1),
          defaultEffortLevel: z.string().min(1).optional()
        })
      ])
    })
  })
)

const EFFORT_LABELS: Readonly<Record<string, string>> = {
  none: 'None',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'Extra high',
  max: 'Max'
}

type SelectOption = Extract<SessionConfigOption, { type: 'select' }>

function modelOptionEfforts(
  modelOption: SelectOption,
  modelId: string
): AcpAdvertisedEfforts | undefined {
  const choice = acpSelectChoices(modelOption).find(({ value }) => value === modelId)
  const parsed = modelEffortMetaSchema.safeParse(choice)
  if (!parsed.success) {
    return undefined
  }
  const meta = parsed.data._meta.kiro
  if (!meta.hasEffort) {
    return { efforts: [] }
  }
  return {
    efforts: meta.effortLevels.map((value) => ({
      value,
      label: EFFORT_LABELS[value] ?? value
    })),
    ...(meta.defaultEffortLevel && meta.effortLevels.includes(meta.defaultEffortLevel)
      ? { defaultEffort: meta.defaultEffortLevel }
      : {})
  }
}

const UsagePercentage = lazyZodSchema(() => z.number().finite().nonnegative())

const kiroContextUsageEnvelopeSchema = lazyZodSchema(() =>
  z.object({
    sessionId: z.string(),
    update: z.object({
      sessionUpdate: z.literal('session_info_update'),
      _meta: z.object({
        kiro: z.object({
          kind: z.unknown().optional(),
          usagePercentage: UsagePercentage.optional().catch(undefined),
          contextUsage: z
            .object({ usagePercentage: UsagePercentage.optional().catch(undefined) })
            .optional()
            .catch(undefined)
        })
      })
    })
  })
)

// Kiro's V3 engine reports context only as a share of the window, read as its own TUI reads it.
function contextUsage(
  method: string,
  params: unknown,
  at: number
): AcpDialectNotification | undefined {
  if (method !== 'session/update') {
    return undefined
  }
  const kiro = kiroContextUsageEnvelopeSchema.safeParse(params).data?.update._meta.kiro
  if (!kiro || (kiro.kind !== undefined && kiro.kind !== 'context_usage')) {
    return undefined
  }
  const raw =
    kiro.kind === 'context_usage'
      ? (kiro.usagePercentage ?? kiro.contextUsage?.usagePercentage)
      : kiro.contextUsage?.usagePercentage
  return raw === undefined
    ? undefined
    : {
        disposition: 'map',
        usage: { used: { kind: 'percentage', percentage: Math.round(raw), capturedAt: at } }
      }
}

// Kiro's V3 engine names a diff's file with a file:// URI where ACP expects a path.
function diffPath(path: string): string {
  if (!path.startsWith('file:')) {
    return path
  }
  try {
    return fileURLToPath(path)
  } catch {
    return path
  }
}

function normalizeToolUpdate(update: ToolCallUpdate): ToolCallUpdate {
  const content = update.content
  if (!content?.some((block) => block.type === 'diff' && block.path.startsWith('file:'))) {
    return update
  }
  return {
    ...update,
    content: content.map((block) =>
      block.type === 'diff' ? { ...block, path: diffPath(block.path) } : block
    )
  }
}

export const KIRO_ACP_DIALECT: AcpDialect = {
  normalizeToolUpdate,
  modelOptionEfforts,
  notification: contextUsage,
  skillDescription: (command) =>
    skillMetaSchema.safeParse(command).success ? command.description : null,
  // Kiro runs user hooks only for ACP clients that opt in at initialize, as its own TUI does.
  clientCapabilities: { _meta: { kiro: { hooks: { enabled: true, v2: true } } } }
}
