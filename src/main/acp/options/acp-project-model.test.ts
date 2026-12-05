import { expect, it, vi } from 'vitest'
import { customAcpLaunchSpec } from '../custom/custom-acp-launch-spec'
import { readSessionModels } from '../discovery/acp-listing-session-models'
import { readAcpModelPreview } from '../discovery/acp-model-preview'
import { AcpSessionRuntime } from '../protocol/acp-session-runtime'
import { AcpScriptedAgent } from '../process/testing/acp-scripted-agent.test-support'
import { applyAcpSessionOption } from './acp-session-option-write'
import { AcpStructuredOptions } from './acp-structured-options'
import { NewSessionResponseSchema } from '../generated/acp-protocol.generated'
import { AgentModelCatalogStore } from '../../native-chat/agent-model-catalog/agent-model-catalog-store'
import { agentModelCatalogResultFromEntry } from '../../native-chat/agent-model-catalog/agent-model-catalog-entry'

const scope = { 'orca.dev/modelWriteScope': 'project-default' }
const selector = (pending?: string) => ({
  id: 'provider-model',
  category: 'model',
  name: 'Model',
  type: 'select' as const,
  currentValue: 'model-a',
  options: [
    { value: 'model-a', name: 'Model A' },
    { value: 'model-b', name: 'Model B' }
  ],
  _meta: { ...scope, ...(pending ? { 'orca.dev/pendingModel': pending } : {}) }
})

it('keeps preview failures distinct from a handshake that omits the catalogue', () => {
  const initialize = (code: unknown, catalog?: unknown) => ({
    protocolVersion: 1,
    _meta: {
      'orca.dev/modelCatalogError': { code, privateDetail: 'provider-only detail' },
      ...(catalog === undefined ? {} : { 'orca.dev/modelCatalog': catalog })
    }
  })
  expect(readAcpModelPreview({ protocolVersion: 1 })).toBeUndefined()
  expect(() => readAcpModelPreview(initialize('timeout'))).toThrow(
    expect.objectContaining({ reason: 'timeout' })
  )
  expect(() => readAcpModelPreview(initialize('login_required'))).toThrow(
    expect.objectContaining({ unavailable: { reason: 'notSignedIn' } })
  )
  expect(() => readAcpModelPreview(initialize('unavailable'))).toThrow(
    expect.objectContaining({ reason: 'unavailable' })
  )
  for (const value of [
    initialize('invalid_response'),
    initialize({ arbitrary: 'value' }),
    initialize('timeout', selector()),
    { protocolVersion: 1, _meta: { 'orca.dev/modelCatalog': null } }
  ]) {
    expect(() => readAcpModelPreview(value)).toThrow(
      expect.objectContaining({
        reason: 'invalid-response',
        message: 'The model preview response is invalid.'
      })
    )
  }
})

it('enforces an explicit initialize deadline without issuing a second provider method', async () => {
  vi.useFakeTimers()
  const agent = new AcpScriptedAgent()
  const connection = new AcpSessionRuntime(agent.stdout, agent.stdin, {
    initializeMeta: { 'orca.dev/modelCatalogPreview': true },
    initializeTimeoutMs: 25
  })
  try {
    const rejected = expect(connection.initialize()).rejects.toMatchObject({
      name: 'AcpRequestTimeoutError',
      providerRequestTimeout: { method: 'initialize', timeoutMs: 25 }
    })
    await vi.advanceTimersByTimeAsync(25)
    await rejected
    expect(agent.frames.map(({ method }) => method)).toEqual(['initialize'])
  } finally {
    connection.close()
    agent.close()
    vi.useRealTimers()
  }
})

it('lists a project without assuming its default or relaxing session config options', () => {
  const { currentValue: _omitted, ...preview } = selector()
  const read = (catalog: unknown) =>
    readAcpModelPreview({
      protocolVersion: 1,
      _meta: { 'orca.dev/modelCatalog': catalog }
    })
  const models = read(preview)
  const withDefault = read(selector())
  if (!models || !withDefault) {
    throw new Error('Expected the project preview to report its model list')
  }
  expect(models.map(({ id, isDefault }) => [id, isDefault])).toEqual([
    ['model-a', false],
    ['model-b', false]
  ])
  expect(read({ ...preview, currentValue: 'another-project' })).toEqual(models)
  expect(read({ ...preview, options: [] })).toEqual([])
  expect(() => read({ ...preview, options: [{ name: 'No id' }] })).toThrow()
  expect(() => read({ ...preview, currentValue: null })).toThrow()
  expect(
    NewSessionResponseSchema.safeParse({ sessionId: 's', configOptions: [preview] }).success
  ).toBe(false)

  const store = new AgentModelCatalogStore()
  const agent = 'custom-acp-fixture'
  const key = 'preview-scope'
  store.recordSuccess(key, agent, { models: withDefault, origin: 'probe' }, 'discovery')
  store.recordSuccess(key, agent, { models, origin: 'probe' }, 'discovery')
  store.recordConfiguredDefault(key, { modelId: 'model-b' })
  const entry = store.get(key)
  if (!entry) {
    throw new Error('Expected the project preview to remain available')
  }
  expect(agentModelCatalogResultFromEntry(entry, true, false).models).toEqual(models)
})

it('reads the provider catalog without a session and demands explicit project-change proof', async () => {
  const agent = new AcpScriptedAgent()
  agent.on('initialize', (frame) =>
    agent.reply(frame, {
      protocolVersion: 1,
      _meta: { 'orca.dev/modelCatalog': selector() }
    })
  )
  agent.on('session/new', (frame) =>
    agent.reply(frame, { sessionId: 'model-test', configOptions: [selector()] })
  )
  agent.on('session/set_config_option', (frame) =>
    agent.reply(frame, { configOptions: [selector('model-b')] })
  )
  const connection = new AcpSessionRuntime(agent.stdout, agent.stdin)
  try {
    const spec = customAcpLaunchSpec({
      id: 'custom-acp-fixture',
      name: 'Fixture',
      command: 'fixture',
      args: [],
      env: {}
    })
    const listing = spec.modelDiscovery
    if (listing.kind !== 'session') {
      throw new Error('Expected Custom ACP discovery')
    }
    const result = await readSessionModels(
      spec,
      listing,
      {
        initialize: () => connection.initialize(),
        start: (options) => connection.start(options),
        setConfigOption: (id, value) => connection.setConfigOption(id, value),
        deleteSession: (id) => connection.deleteSession(id),
        close: async () => connection.close()
      },
      '/fixture'
    )
    const store = new AgentModelCatalogStore()
    const entry = store.recordSuccess(
      'model-test',
      spec.agent,
      { models: result.models, origin: 'probe' },
      'discovery'
    )
    if (!entry) {
      throw new Error('Expected a registered model listing')
    }
    const scoped = agentModelCatalogResultFromEntry(entry, false, false)
    expect(scoped.listingNamesConfiguredModel).toBe(false)
    expect(
      scoped.models.map(({ id, isDefault, projectDefaultOnPick }) => [
        id,
        isDefault,
        projectDefaultOnPick
      ])
    ).toEqual([
      ['model-a', true, true],
      ['model-b', false, true]
    ])
    expect(agent.frames.map(({ method }) => method)).toEqual(['initialize'])

    const options = new AcpStructuredOptions(spec.dialect)
    options.adoptInitialize(await connection.initialize())
    options.adoptSession(
      (await connection.start({ cwd: '/fixture', mcpServers: [] })).response,
      'new'
    )
    const session = { spec, connection, options }
    const bound = { agent: spec.agent, timeoutMs: 1_000 }
    await expect(
      applyAcpSessionOption(session, { key: 'model', value: 'model-b' }, bound)
    ).rejects.toThrow('needs confirmation')
    expect(agent.frames.map(({ method }) => method)).toEqual(['initialize', 'session/new'])

    await applyAcpSessionOption(
      session,
      { key: 'model', value: 'model-b', confirmProjectModelChange: true },
      bound
    )
    expect(options.read().current.model).toBe('model-a')
    expect(agent.frames.at(-1)).toMatchObject({
      method: 'session/set_config_option',
      params: {
        configId: 'provider-model',
        value: 'model-b',
        _meta: { 'orca.dev/confirmProjectModelChange': true }
      }
    })
  } finally {
    connection.close()
    agent.close()
  }
})
