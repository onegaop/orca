import { expect, it } from 'vitest'
import {
  ACP_PROTOCOL_VERSION,
  InitializeResponseSchema,
  NewSessionRequestSchema,
  type InitializeResponse
} from '../generated/acp-protocol.generated'
import { AcpAgentError } from '../transport/acp-errors'
import { setupAcpSession } from './acp-session-setup'

const INITIALIZED: InitializeResponse = {
  protocolVersion: ACP_PROTOCOL_VERSION,
  agentCapabilities: {
    loadSession: true,
    sessionCapabilities: { resume: {} }
  },
  authMethods: [
    { id: 'oauth-personal', name: 'Google' },
    { id: 'gemini-api-key', name: 'Gemini API key' }
  ]
}

it('sends only negotiated MCP transports on new, load and resume', async () => {
  const fixture = NewSessionRequestSchema.parse({
    cwd: '/workspace',
    mcpServers: [
      { name: 'stdio', command: '/synthetic/mcp', args: [], env: [] },
      { name: 'http', type: 'http', url: 'https://example.invalid/mcp', headers: [] },
      { name: 'sse', type: 'sse', url: 'https://example.invalid/events', headers: [] }
    ]
  })
  const cases = [
    { method: 'session/new', capabilities: {}, expected: ['stdio'] },
    { method: 'session/new', capabilities: { mcpCapabilities: {} }, expected: ['stdio'] },
    {
      method: 'session/new',
      capabilities: { _meta: { 'orca.dev/mcpStdio': false }, mcpCapabilities: { http: false } },
      expected: []
    },
    {
      method: 'session/load',
      capabilities: { loadSession: true, mcpCapabilities: { http: true, sse: false } },
      expected: ['stdio', 'http']
    },
    {
      method: 'session/resume',
      capabilities: { sessionCapabilities: { resume: {} }, mcpCapabilities: { sse: true } },
      expected: ['stdio', 'sse']
    },
    {
      method: 'session/resume',
      capabilities: {
        sessionCapabilities: { resume: {} },
        mcpCapabilities: { http: true, sse: true }
      },
      expected: ['stdio', 'http', 'sse']
    }
  ]
  const calls: { method: string; servers: string[] }[] = []
  for (const { method, capabilities } of cases) {
    await setupAcpSession(
      InitializeResponseSchema.parse({
        protocolVersion: ACP_PROTOCOL_VERSION,
        agentCapabilities: capabilities
      }),
      { ...fixture, ...(method === 'session/new' ? {} : { sessionId: 'session-1' }) },
      async (name, params, schema) => {
        calls.push({
          method: name,
          servers: NewSessionRequestSchema.parse(params).mcpServers.map((server) => server.name)
        })
        return schema.parse(name === 'session/new' ? { sessionId: 'session-1' } : {})
      }
    )
  }
  expect(calls).toEqual(cases.map(({ method, expected }) => ({ method, servers: expected })))
})

it('authenticates before resuming a session when authenticateBeforeSession is set', async () => {
  const calls: { method: string; params: unknown }[] = []
  const started = await setupAcpSession(
    INITIALIZED,
    {
      cwd: '/workspace',
      mcpServers: [],
      sessionId: 'conv-1',
      resumePreference: 'resume',
      authMethodId: 'gemini-api-key',
      authenticateBeforeSession: true
    },
    async (method, params, schema) => {
      calls.push({ method, params })
      if (method === 'authenticate') {
        return schema.parse({})
      }
      return schema.parse({})
    }
  )
  expect(started.kind).toBe('resume')
  expect(calls.map((call) => call.method)).toEqual(['authenticate', 'session/resume'])
  expect(calls[0]!.params).toEqual({ methodId: 'gemini-api-key' })
})

it('refuses before opening a session when the required auth method is not advertised', async () => {
  const calls: string[] = []
  await expect(
    setupAcpSession(
      { ...INITIALIZED, authMethods: [{ id: 'oauth-personal', name: 'Google' }] },
      {
        cwd: '/workspace',
        mcpServers: [],
        sessionId: 'conv-1',
        authMethodId: 'gemini-api-key',
        authenticateBeforeSession: true,
        authMethodUnavailableMessage: 'Update Antigravity.'
      },
      async (method, _params, schema) => {
        calls.push(method)
        return schema.parse({})
      }
    )
  ).rejects.toThrow('Update Antigravity.')
  expect(calls).toEqual([])
})

it('never falls back to session/load when session/resume fails even if loadSession is advertised', async () => {
  const calls: string[] = []
  const resumeError = new AcpAgentError(
    -32603,
    'Failed to read session conv-1; retry, or load it with session/load'
  )
  await expect(
    setupAcpSession(
      INITIALIZED,
      { cwd: '/workspace', mcpServers: [], sessionId: 'conv-1', resumePreference: 'resume' },
      async (method) => {
        calls.push(method)
        throw resumeError
      }
    )
  ).rejects.toBe(resumeError)
  expect(calls).toEqual(['session/resume'])
})
