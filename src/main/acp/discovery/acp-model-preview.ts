import type { InitializeResponse } from '../generated/acp-protocol.generated'
import { observeAcpForkSupport } from '../capabilities/acp-fork-support'
import { acpClientInfo } from '../launch/acp-client-info'
import type { AcpLaunchSpec } from '../launch/acp-launch-contract'
import { acpInitializeModelCatalog } from '../options/acp-model-menu'
import type { AcpAgentConnectionOptions } from '../process/acp-agent-connection'
import type { AcpModelCatalogConnection } from './acp-listing-session-models'
import type { AcpModelListing } from './acp-model-discovery-policy'
import { ACP_MODEL_CATALOG_PREVIEW_INITIALIZE_TIMEOUT_MS } from '../../../shared/agent-session/options/model-catalog/agent-model-catalog-request-timeout'
import {
  assertStructuredAgentResolutionCurrent,
  type StructuredAgentResolutionOperation
} from '../../native-chat/agent-launch/structured-agent-command-resolution'
import { AgentModelCatalogProbeError } from '../../native-chat/agent-model-catalog/agent-model-catalog-probe-runner'
import { AgentModelCatalogUnavailableError } from '../../native-chat/agent-model-catalog/agent-model-catalog-unavailable'

export function acpModelCatalogConnectionOptions(
  spec: AcpLaunchSpec,
  listing: AcpModelListing
): AcpAgentConnectionOptions {
  const clientInfo = acpClientInfo(spec)
  return listing.kind === 'initialize' && listing.manualPreview
    ? {
        clientInfo,
        initializeMeta: { 'orca.dev/modelCatalogPreview': true },
        initializeTimeoutMs: ACP_MODEL_CATALOG_PREVIEW_INITIALIZE_TIMEOUT_MS
      }
    : { clientInfo }
}

export function acpInitializedModelReader(
  listing: Extract<AcpModelListing, { kind: 'initialize' }>,
  agent: AcpLaunchSpec['agent'],
  onInitialized: () => void,
  operation?: StructuredAgentResolutionOperation
) {
  return async (connection: AcpModelCatalogConnection) => {
    if (listing.manualPreview) {
      await connection.spawned
      assertStructuredAgentResolutionCurrent(operation)
    }
    const initialized = await connection.initialize()
    assertStructuredAgentResolutionCurrent(operation)
    observeAcpForkSupport(agent, initialized)
    onInitialized()
    return listing.read(initialized, connection)
  }
}

/** A preview failure leaves the ACP handshake valid. Do not turn it into an empty catalogue. */
export function readAcpModelPreview(initialized: InitializeResponse) {
  const meta = initialized._meta
  if (!meta || !Object.hasOwn(meta, 'orca.dev/modelCatalogError')) {
    const models = acpInitializeModelCatalog(initialized)
    if (models === undefined && meta && Object.hasOwn(meta, 'orca.dev/modelCatalog')) {
      throw new AgentModelCatalogProbeError(
        'The model preview response is invalid.',
        'invalid-response'
      )
    }
    return models
  }
  const failure = meta['orca.dev/modelCatalogError']
  const code =
    !Object.hasOwn(meta, 'orca.dev/modelCatalog') &&
    typeof failure === 'object' &&
    failure !== null &&
    'code' in failure
      ? failure.code
      : undefined

  switch (code) {
    case 'timeout':
      throw new AgentModelCatalogProbeError('The model preview timed out.', 'timeout')
    case 'login_required':
      throw new AgentModelCatalogUnavailableError({ reason: 'notSignedIn' })
    case 'unavailable':
      throw new AgentModelCatalogProbeError('The model preview is unavailable.', 'unavailable')
    default:
      throw new AgentModelCatalogProbeError(
        'The model preview response is invalid.',
        'invalid-response'
      )
  }
}
