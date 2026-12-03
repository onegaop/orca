import {
  acpEffortOption,
  acpInteractionModeValue,
  acpListedModels,
  acpSelectChoices
} from './acp-select-choices'
import type { AcpDialect } from '../acp-dialects/acp-dialect'
import type { AgentSessionOptionChoice } from '../../../shared/agent-session/agent-session-wire'
import type { AgentSessionModelOption } from '../../../shared/agent-session/options/model-catalog/agent-session-model-option'
import type { AgentSessionOptionsResult } from '../../../shared/agent-session/options/protocol/agent-session-options-result'
import type { SessionConfigOption, SessionModelState } from '../generated/acp-protocol.generated'

type SelectOption = Extract<SessionConfigOption, { type: 'select' }>

/** Native choices never establish an unobserved model's capability or configured default. */
export function acpModelMenuModels(input: {
  dialect: Pick<
    AcpDialect,
    'modelEfforts' | 'modelOptionEfforts' | 'familyEfforts' | 'includeModelInCatalog'
  >
  modelOption: SelectOption | null
  effortOption: SelectOption | null
  state: SessionModelState | null
  currentModel: string | undefined
}): AgentSessionModelOption[] {
  const { dialect, modelOption, effortOption, state, currentModel } = input
  const sessionEfforts: AgentSessionOptionChoice[] = effortOption
    ? acpSelectChoices(effortOption).map((choice) => ({
        value: choice.value,
        label: choice.name,
        ...(choice.description ? { description: choice.description } : {})
      }))
    : []
  const { includeModelInCatalog } = dialect
  const listed = acpListedModels(modelOption, state)
  const models = includeModelInCatalog
    ? listed.filter(({ id }) => includeModelInCatalog(id))
    : listed
  return models.map((model) => {
    const info = state?.availableModels.find((entry) => entry.modelId === model.id)
    const optionAdvertised = modelOption
      ? dialect.modelOptionEfforts?.(modelOption, model.id)
      : undefined
    // The running model's live menu outranks variants advertised for its family.
    const advertised =
      optionAdvertised ??
      (info
        ? dialect.modelEfforts?.(info)
        : model.id === currentModel
          ? undefined
          : dialect.familyEfforts?.(model.id, state?.availableModels ?? []))
    // A current-session menu supplies no negative evidence about an unobserved model. An empty
    // advertised menu marked unknown says the dialect has no opinion, not that the model has none.
    const sessionMenu =
      model.id === currentModel
        ? { efforts: sessionEfforts }
        : (modelOption || effortOption) && (!advertised || advertised.effortsKnown === false)
          ? { efforts: [], effortsKnown: false as const }
          : { efforts: [] }
    // Exact per-model metadata is authoritative even when it says the model has no efforts.
    const selected =
      optionAdvertised ??
      (advertised && (advertised.efforts.length > 0 || model.id !== currentModel)
        ? advertised
        : sessionMenu)
    return {
      ...model,
      isDefault: false,
      ...selected,
      ...(advertised?.declaredDefaultEffort !== undefined
        ? { declaredDefaultEffort: advertised.declaredDefaultEffort }
        : {})
    }
  })
}

/** The agent's Fast option as Orca's toggle, for the running model only. */
export function withFastModeOption<T extends Pick<AgentSessionOptionsResult, 'models' | 'current'>>(
  menu: T,
  fast: { currentValue: string } | null
): T & Pick<AgentSessionOptionsResult, 'fastModeSupport'> {
  if (!fast) {
    return menu
  }
  return {
    ...menu,
    fastModeSupport: { supported: true },
    models: menu.models.map((model) =>
      model.id === menu.current.model ? { ...model, supportsFastMode: true } : model
    ),
    current: {
      ...menu.current,
      fastMode: fast.currentValue === 'true',
      confirmed: [...(menu.current.confirmed ?? []), 'fastMode']
    }
  }
}

/** The chat server's id for a model value, so one write sets a `#variant` model and its effort. */
export function acpChatModel(
  dialect: Pick<AcpDialect, 'chatModelIds' | 'chatModelSplitsVariant'>,
  value: string,
  modelOption: SelectOption | null
): string {
  const model = dialect.chatModelIds?.get(value) ?? value
  const hash = dialect.chatModelSplitsVariant ? model.indexOf('#') : -1
  // A listed id that contains `#` is that model, not a selector.
  if (hash <= 0 || (modelOption && acpSelectChoices(modelOption).some((c) => c.value === model))) {
    return model
  }
  return `${model.slice(0, hash)}/${model.slice(hash + 1)}`
}

export type AcpOptionWrite =
  | { method: 'config'; configId: string; value: string }
  | { method: 'model'; modelId: string }

function selectByCategory(
  options: readonly SessionConfigOption[],
  category: string
): SelectOption | null {
  const option = options.find(
    (entry) => entry.category === category || (category === 'model' && entry.id === 'model')
  )
  return option?.type === 'select' ? option : null
}

/** True only when the selected model's own config metadata establishes that it has no efforts. */
export function acpModelHasNoEffort(
  dialect: Pick<AcpDialect, 'modelOptionEfforts'>,
  configOptions: readonly SessionConfigOption[]
): boolean {
  const modelOption = selectByCategory(configOptions, 'model')
  return (
    !!modelOption &&
    dialect.modelOptionEfforts?.(modelOption, modelOption.currentValue)?.efforts.length === 0
  )
}

export function resolveAcpOptionWrite(
  dialect: AcpDialect,
  configOptions: readonly SessionConfigOption[],
  models: SessionModelState | null,
  key: string,
  value: string
): AcpOptionWrite | null {
  if (key === 'fastMode' || key === 'thinking') {
    const id = key === 'fastMode' ? dialect.fastConfigId : dialect.thinkingConfigId
    const option = id ? configOptions.find((entry) => entry.id === id) : undefined
    return option?.type === 'select' ? { method: 'config', configId: option.id, value } : null
  }
  if (key === 'model') {
    const option = selectByCategory(configOptions, 'model')
    const model = acpChatModel(dialect, value, option)
    return option
      ? { method: 'config', configId: option.id, value: model }
      : models
        ? { method: 'model', modelId: model }
        : null
  }
  if (key === 'effort') {
    const option = acpEffortOption(configOptions)
    return option ? { method: 'config', configId: option.id, value } : null
  }
  if (key === 'interactionMode') {
    const option = selectByCategory(configOptions, 'mode')
    const native = acpInteractionModeValue(dialect.interactionModes, option, value)
    return option && native ? { method: 'config', configId: option.id, value: native } : null
  }
  return null
}
