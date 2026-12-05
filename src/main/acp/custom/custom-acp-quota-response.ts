import { z } from 'zod'
import {
  CustomAcpQuota,
  type CustomAcpQuotaResult,
  type CustomAcpQuotaUnavailable
} from '../../../shared/agent-usage/custom-acp-quota'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'

const failureLine = lazyZodSchema(() =>
  z.object({
    ok: z.literal(false),
    code: z.string().max(64),
    message: z.string().max(4096),
    httpStatus: z.number().int().min(100).max(599).optional()
  })
)

function parseLine(raw: string): unknown {
  const line = raw.replace(/\r?\n$/, '')
  if (!line || /[\r\n]/.test(line)) {
    return null
  }
  try {
    return JSON.parse(line)
  } catch {
    return null
  }
}

export function quotaUnavailable(reason: CustomAcpQuotaUnavailable): CustomAcpQuotaResult {
  return { status: 'quota-unavailable', reason }
}

export function readCustomAcpQuotaResponse(process: {
  code: number | null
  stdout: string
  stderr: string
  timedOut?: boolean
  outputTruncated?: boolean
}): CustomAcpQuotaResult {
  if (process.timedOut) {
    return quotaUnavailable('timeout')
  }
  if (process.outputTruncated || process.code === null) {
    return quotaUnavailable('unavailable')
  }
  if (process.code === 0 && process.stderr === '') {
    const value = parseLine(process.stdout)
    if (value && typeof value === 'object' && 'ok' in value) {
      return quotaUnavailable('unavailable')
    }
    const parsed = CustomAcpQuota.safeParse(value)
    return parsed.success
      ? { status: 'quota', quota: parsed.data }
      : quotaUnavailable('unavailable')
  }
  if (process.stdout !== '' || process.code === 0) {
    return quotaUnavailable('unavailable')
  }
  const { data } = failureLine.safeParse(parseLine(process.stderr))
  if (!data) {
    return quotaUnavailable('unavailable')
  }
  const { code, httpStatus } = data
  switch (process.code) {
    case 3:
      if (code === 'login_required' || code === 'ego_login_redirect') {
        return quotaUnavailable('loginRequired')
      }
      if (code === 'access_denied') {
        return quotaUnavailable('accessDenied')
      }
      break
    case 4:
      if (httpStatus === 429 && code === 'backend_error') {
        return quotaUnavailable('rateLimited')
      }
      if (code === 'unreachable' || code === 'ego_unavailable' || code === 'backend_error') {
        return quotaUnavailable('temporary')
      }
      break
    case 5:
      if (code === 'ego_timeout') {
        return quotaUnavailable('timeout')
      }
      break
    case 7:
      if (code === 'cli_busy') {
        return quotaUnavailable('busy')
      }
      break
  }
  return quotaUnavailable('unavailable')
}
