import { expect, it } from 'vitest'
import { markdownPlainLine } from './markdown-plain-line'

it('keeps a __ inside a word and drops __ marks around words', () => {
  for (const line of ['Set APP__DATABASE__URL first', 'Read my_module__helper and other__thing']) {
    expect(markdownPlainLine(line)).toBe(line)
  }
  expect(markdownPlainLine('Rename __init__ to main__init__')).toBe('Rename init to main__init__')
  expect(markdownPlainLine('a __bold__ word and ___tri___')).toBe('a bold word and tri')
  expect(markdownPlainLine('__foo__bar __baz__')).toBe('__foo__bar baz')
  expect(markdownPlainLine('__*bold italic*__')).toBe('bold italic')
  expect(markdownPlainLine('__/tmp/logs/__')).toBe('/tmp/logs/')
})

it('preserves separators between marked words and rejects whitespace at the edges', () => {
  expect(markdownPlainLine('(__A__),__b c__!_字_。')).toBe('(A),b c!字。')
  expect(markdownPlainLine('__ left__ / __right __')).toBe('__ left__ / __right __')
})
