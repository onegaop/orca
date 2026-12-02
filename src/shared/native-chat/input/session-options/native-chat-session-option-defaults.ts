import {
  isCustomAcpAgentId,
  normalizeCustomAcpAgents
} from '../../../agent-launch/custom-acp/custom-acp-agent'
import { resolveAgentChoiceLayers } from '../../../agent-launch/choices/agent-choice-layers'
import { isTuiAgent } from '../../../agent-launch/catalog/tui-agent-config'
import type { AgentType } from '../../../agent-status/contracts/agent-status-types'
import {
  isAgentChatPermissionChoice,
  newChatPermissionModeForSettings,
  type NewChatPermissionSettings
} from '../../../agent-launch/permissions/agent-chat-permission-mode'
import { AGENT_CHAT_PERMISSION_MODE_OPTION_ID } from '../../../agent-launch/permissions/agent-chat-permission-mode-option-id'
import type { GlobalSettings } from '../../../settings/global-settings-types'
import { sessionOptionValueIsValid } from '../../../agent-session/options/agent-session-option-catalog'
import type {
  NativeChatSessionOptionSettingsMutation,
  PersistedNativeChatSessionOptions,
  SessionOptionValue
} from '../native-chat-session-options'
import {
  decodeStructuredAgentSessionOptionValue,
  encodeStructuredAgentSessionOptionValue
} from '../../../agent-session/options/selection/structured-agent-session-option-codec'
import { ANTIGRAVITY_LEVEL_SUFFIX } from '../../../agent-session/options/catalog-providers/agent-session-option-catalog-antigravity'
import { confirmsListedEffortAtSend } from '../../../agent-session/options/model-catalog/agent-model-catalog-ownership'
import { isCodexProviderModelId } from '../../../agent-session/options/model-catalog/codex-provider-model'

export function resolveNativeChatSessionOptionDefaults(
  persisted: PersistedNativeChatSessionOptions | null | undefined,
  agent: AgentType,
  modelOverride?: string
): Record<string, SessionOptionValue> | undefined {
  const entry = persisted?.[agent]
  // Preserve CLI-configured defaults until the user explicitly selects a model that authorizes launch flags.
  const candidate = modelOverride ?? entry?.model
  const modelId = typeof candidate === 'string' && candidate.trim() ? candidate : undefined
  if (!modelId) {
    return undefined
  }
  const values: Record<string, SessionOptionValue> = { model: modelId }
  const storedValues = entry?.valuesByModel?.[modelId]
  if (storedValues && typeof storedValues === 'object') {
    for (const [id, value] of Object.entries(storedValues)) {
      // A send may refuse a saved level for this agent, so each chat picks its own.
      if (
        sessionOptionValueIsValid(value) &&
        !(id === 'effort' && confirmsListedEffortAtSend(agent))
      ) {
        values[id] = value
      }
    }
  }
  return values
}

/** Canonical values seed through the existing durable string record; the codec
 *  is the only boundary that represents the boolean Fast preference as text. */
export const STRUCTURED_LAUNCH_SEED_OPTION_IDS = [
  'model',
  'effort',
  'fastMode',
  'serviceTier'
] as const

/** What a launch may hold and a create may seed; the permission mode never rewrites the selection. */
export const STRUCTURED_LAUNCH_OPTION_IDS = [
  ...STRUCTURED_LAUNCH_SEED_OPTION_IDS,
  'interactionMode',
  AGENT_CHAT_PERMISSION_MODE_OPTION_ID
] as const

/** Share bounded-string seed narrowing with orchestration --model/--effort. Empty results must be undefined:
 * an empty durable map throws agent_session_options_invalid outside wire refusals and strands launch fallback. */
export function narrowStructuredLaunchSeedOptions(
  values: Readonly<Record<string, unknown>> | null | undefined
): Record<string, string> | undefined {
  const seeded: Record<string, string> = {}
  for (const id of STRUCTURED_LAUNCH_SEED_OPTION_IDS) {
    const value = values?.[id]
    if (id !== 'fastMode' && !(typeof value === 'string' && value.trim())) {
      continue
    }
    if (typeof value === 'string' || typeof value === 'boolean') {
      const encoded = encodeStructuredAgentSessionOptionValue(id, value)
      if (encoded !== null) {
        seeded[id] = encoded
      }
    }
  }
  return Object.keys(seeded).length > 0 ? seeded : undefined
}

/** An already-encoded seed read from another host or from storage: the seedable ids whose value
 *  decodes, or `undefined` when nothing usable remains. */
export function parseStructuredLaunchSeedOptions(
  value: unknown
): Record<string, string> | undefined {
  if (!value || typeof value !== 'object') {
    return undefined
  }
  const entries = new Map<string, unknown>(Object.entries(value))
  const parsed: Record<string, string> = {}
  for (const id of STRUCTURED_LAUNCH_SEED_OPTION_IDS) {
    const encoded = entries.get(id)
    if (
      typeof encoded === 'string' &&
      encoded.trim() &&
      decodeStructuredAgentSessionOptionValue(id, encoded) !== null
    ) {
      parsed[id] = encoded
    }
  }
  const permissionMode = entries.get(AGENT_CHAT_PERMISSION_MODE_OPTION_ID)
  if (isAgentChatPermissionChoice(permissionMode)) {
    parsed[AGENT_CHAT_PERMISSION_MODE_OPTION_ID] = permissionMode
  }
  return Object.keys(parsed).length > 0 ? parsed : undefined
}

/** The saved selection a structured create seeds into its string-valued reservation. */
export function resolveStructuredLaunchSeedOptions(
  persisted: PersistedNativeChatSessionOptions | null | undefined,
  agent: AgentType
): Record<string, string> | undefined {
  return narrowStructuredLaunchSeedOptions(resolveNativeChatSessionOptionDefaults(persisted, agent))
}

/** A new chat's seed: the saved selection plus the permission default narrowed to the agent. */
export function structuredLaunchSeedOptions(
  settings:
    | (Pick<
        GlobalSettings,
        'nativeChatSessionOptions' | 'nativeChatPermissionMode' | 'agentLaunchChoices'
      > &
        Partial<Pick<GlobalSettings, 'customAcpAgents'>> &
        NewChatPermissionSettings)
    | null
    | undefined,
  agent: AgentType
): Record<string, string> | undefined {
  const remembered = resolveStructuredLaunchSeedOptions(settings?.nativeChatSessionOptions, agent)
  const choices = isTuiAgent(agent)
    ? resolveAgentChoiceLayers({
        agent,
        argumentOwner: 'defaults',
        defaults: settings?.agentLaunchChoices?.[agent],
        remembered: {
          model: remembered?.model,
          options: Object.fromEntries(
            Object.entries(remembered ?? {}).filter(([key]) => key !== 'model')
          )
        }
      })
    : undefined
  // Like a built-in agent's Settings default, a custom agent's default model beats the last chat
  // pick; the options remembered for that model come with it.
  const customModel = isCustomAcpAgentId(agent)
    ? normalizeCustomAcpAgents(settings?.customAcpAgents).find(({ id }) => id === agent)
        ?.defaultModel
    : undefined
  const persisted = settings?.nativeChatSessionOptions
  const selection = choices
    ? parseStructuredLaunchSeedOptions({ ...choices.options, model: choices.model })
    : customModel
      ? resolveStructuredLaunchSeedOptions(
          { ...persisted, [agent]: { ...persisted?.[agent], model: customModel } },
          agent
        )
      : remembered
  const permissionMode = newChatPermissionModeForSettings(agent, settings)
  return permissionMode
    ? { ...selection, [AGENT_CHAT_PERMISSION_MODE_OPTION_ID]: permissionMode }
    : selection
}

/** What a new chat seeds when picked onto `requested.model`: that model's saved `valuesByModel`
 *  entry and any Settings > Agents defaults that apply to it, with explicit overrides on top. */
export function structuredLaunchModelSeedOptions(
  settings: Parameters<typeof structuredLaunchSeedOptions>[0],
  agent: AgentType,
  requested: Readonly<Record<string, string>> & { model: string }
): Record<string, string> {
  // A leveled Antigravity id names its effort, so saved or default effort must not override it (#45701).
  if (agent === 'antigravity' && ANTIGRAVITY_LEVEL_SUFFIX.test(requested.model)) {
    return { ...requested }
  }
  const remembered = narrowStructuredLaunchSeedOptions(
    resolveNativeChatSessionOptionDefaults(
      settings?.nativeChatSessionOptions,
      agent,
      requested.model
    )
  )
  const agentDefaults = isTuiAgent(agent) ? settings?.agentLaunchChoices?.[agent] : undefined
  const defaults =
    agentDefaults && (agentDefaults.model === undefined || agentDefaults.model === requested.model)
      ? agentDefaults
      : undefined
  const choices = isTuiAgent(agent)
    ? resolveAgentChoiceLayers({
        agent,
        argumentOwner: 'defaults',
        defaults,
        remembered: {
          model: remembered?.model,
          options: Object.fromEntries(
            Object.entries(remembered ?? {}).filter(([key]) => key !== 'model')
          )
        },
        explicit: {
          model: requested.model,
          options: Object.fromEntries(Object.entries(requested).filter(([key]) => key !== 'model'))
        }
      })
    : undefined
  const selection = choices
    ? parseStructuredLaunchSeedOptions({ ...choices.options, model: choices.model })
    : { ...remembered, ...requested }
  return selection ?? { ...requested }
}

/** The owner's explicit new-chat choice for `agent` (Settings > Agents), without the selection
 *  remembered from their last chat pick or the permission default. Unattended work starts on this, so
 *  a model the owner happened to pick in some chat never decides what a background run uses. */
export function explicitStructuredLaunchSeedOptions(
  settings: Parameters<typeof structuredLaunchSeedOptions>[0],
  agent: AgentType
): Record<string, string> | undefined {
  const { [AGENT_CHAT_PERMISSION_MODE_OPTION_ID]: _permission, ...seed } =
    structuredLaunchSeedOptions(
      settings ? { ...settings, nativeChatSessionOptions: undefined } : settings,
      agent
    ) ?? {}
  return Object.keys(seed).length > 0 ? seed : undefined
}

/** Apply settled picks in one pass for surfaces replacing the whole record, so later picks cannot drop earlier ones. */
export function applyNativeChatSessionOptionPicks(args: {
  persisted: PersistedNativeChatSessionOptions | null | undefined
  agent: AgentType
  picks: Extract<NativeChatSessionOptionSettingsMutation, { type: 'apply-picks' }>['picks']
}): PersistedNativeChatSessionOptions {
  let persisted = args.persisted ?? {}
  for (const pick of args.picks) {
    persisted = updateNativeChatSessionOptionDefaults({ persisted, agent: args.agent, ...pick })
  }
  return persisted
}

/** Applies user picks; null means the saved selection stays unchanged. */
export function applyNativeChatSessionOptionSettingsMutation(
  persisted: PersistedNativeChatSessionOptions | null | undefined,
  mutation: NativeChatSessionOptionSettingsMutation
): PersistedNativeChatSessionOptions | null {
  if (mutation.type === 'apply-picks') {
    return applyNativeChatSessionOptionPicks({
      persisted,
      agent: mutation.agent,
      picks: mutation.picks
    })
  }
  // Older clients still send catalog-based clearing; observations cannot change a saved pick.
  return null
}

export function updateNativeChatSessionOptionDefaults(args: {
  persisted: PersistedNativeChatSessionOptions | null | undefined
  agent: AgentType
  modelId: string
  optionId: string
  value: SessionOptionValue
  /** Adopt by default or no launch can use the option. Picker withholds unconfirmed CLI-default guesses:
   * adopting one would emit -m on later launches and can fail on accounts lacking that model. */
  adoptModelAsLaunchDefault?: boolean
}): PersistedNativeChatSessionOptions {
  const pickedModel = args.optionId === 'model' ? String(args.value) : args.modelId
  // Shared launch preferences can also seed a Codex terminal.
  if (args.agent === 'codex' && isCodexProviderModelId(pickedModel)) {
    return args.persisted ?? {}
  }
  const currentAgent = args.persisted?.[args.agent]
  const currentModelValues = currentAgent?.valuesByModel?.[args.modelId] ?? {}
  const valuesByModel = {
    ...currentAgent?.valuesByModel,
    ...(args.optionId === 'model'
      ? {}
      : {
          [args.modelId]: { ...currentModelValues, [args.optionId]: args.value }
        })
  }
  return {
    ...args.persisted,
    [args.agent]: {
      ...currentAgent,
      ...(args.adoptModelAsLaunchDefault === false ? {} : { model: pickedModel }),
      valuesByModel
    }
  }
}

export function seededPermissionMode(
  options: Readonly<Record<string, string>> | undefined
): Record<string, string> {
  const mode = options?.[AGENT_CHAT_PERMISSION_MODE_OPTION_ID]
  return mode ? { [AGENT_CHAT_PERMISSION_MODE_OPTION_ID]: mode } : {}
}

export {
  structuredLaunchRequestedOptions,
  structuredLaunchCompatibleOptions
} from './native-chat-launch-requested-options'
