import { expect, it } from 'vitest'
import { readCustomAcpQuotaResponse } from './custom-acp-quota-response'

it('keeps server counts and drops any fields outside the quota contract', () => {
  const quota = { used: 0, limit: 0, remaining: 0, month: '2030-02', regime: 'unknown', models: [] }
  expect(
    readCustomAcpQuotaResponse({
      code: 0,
      stdout: `${JSON.stringify({ ...quota, privateDetail: 'private' })}\n`,
      stderr: ''
    })
  ).toEqual({ status: 'quota', quota })
  expect(
    readCustomAcpQuotaResponse({ code: 0, stdout: JSON.stringify({ used: 0 }), stderr: '' })
  ).toEqual({ status: 'quota-unavailable', reason: 'unavailable' })
})

it.each([
  [3, 'login_required', 401, 'loginRequired'],
  [3, 'ego_login_redirect', undefined, 'loginRequired'],
  [3, 'access_denied', 403, 'accessDenied'],
  [4, 'backend_error', 429, 'rateLimited'],
  [4, 'backend_error', 503, 'temporary'],
  [4, 'ego_unavailable', undefined, 'temporary'],
  [4, 'unexpected_response', undefined, 'unavailable'],
  [5, 'ego_timeout', undefined, 'timeout'],
  [7, 'cli_busy', undefined, 'busy'],
  [3, 'cli_busy', undefined, 'unavailable']
])(
  'decodes exit %i and machine code %s without leaking diagnostics',
  (exit, code, httpStatus, reason) => {
    const stderr = JSON.stringify({ ok: false, code, message: 'private diagnostic', httpStatus })
    expect(readCustomAcpQuotaResponse({ code: exit, stdout: '', stderr })).toEqual({
      status: 'quota-unavailable',
      reason
    })
    expect(readCustomAcpQuotaResponse({ code: exit, stdout: stderr, stderr: '' })).toEqual({
      status: 'quota-unavailable',
      reason: 'unavailable'
    })
  }
)
