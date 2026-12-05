import { expect, it } from 'vitest'
import { targetPhase, type RunTarget } from './agent-cli-update-card-run'

it('only counts a removed CLI update row as done when the host reported success', () => {
  const target: RunTarget = {
    hostKey: '',
    hostLabel: null,
    agent: 'opencode2',
    from: '2.4.4',
    to: '2.5.0'
  }
  const remainingRows = new Map()
  expect(targetPhase(target, remainingRows, false)).toBeNull()
  expect(targetPhase(target, remainingRows, true)).toBe('done')
})
