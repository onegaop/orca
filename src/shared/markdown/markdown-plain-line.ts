import { sliceAtCodeUnitLimit } from '../text/surrogate-safe-text-slice'
import { withoutNativeChatVisualDirectiveLines } from '../native-chat/visuals/native-chat-visual-directive'
import { replaceInlineCodeSpans } from './markdown-inline-code-spans'

// Code spans stand aside as numbered placeholders, so marks around them still pair. Built at runtime:
// a literal control or private-use character in source is rewritten raw by the formatter and bundler.
const OPEN = String.fromCharCode(1)
const CLOSE = String.fromCharCode(2)
const PLACEHOLDER = new RegExp(`${OPEN}(\\d+)${CLOSE}`, 'g')
const DELIMITERS = new RegExp(`[${OPEN}${CLOSE}]`, 'g')
// A `*` between a path separator and another separator or a file extension is a glob (`src/*/x`,
// `C:\repo\*.ts`), as markdown-plain-delimiters reads it: it neither opens nor closes emphasis.
const SEPARATOR_BESIDE_NON_GLOB = String.raw`[/\\](?=\*(?![/\\]|\.\w))`
const SINGLE_STAR_EMPHASIS = new RegExp(
  String.raw`(^|[^\w*/\\]|${SEPARATOR_BESIDE_NON_GLOB})\*((?:[^\s*][^*]*?)?(?:[^\s*/\\]|${SEPARATOR_BESIDE_NON_GLOB}))\*(?=[^\w*]|$)`,
  'g'
)
// These expressions run before mobile web selects a route. Capture and restore the left
// boundary instead of using lookbehind, which iOS 15 cannot parse.
// A word in any script (設定_名_を確認, файл_конфиг) keeps its `_`.
const SINGLE_UNDERSCORE_EMPHASIS =
  /(^|[^\p{L}\p{M}\p{N}_])_([^\s_](?:[^_]*?[^\s_])?)_(?![\p{L}\p{M}\p{N}_])/gu
// `__` inside a word (APP__DATABASE__URL, main__init__) is not a mark; the body never spans another `__`.
const DOUBLE_UNDERSCORE_EMPHASIS =
  /(^|[^\p{L}\p{N}_])__(?=\S)((?:(?!__).)*?[^\s_])__(?!_*[\p{L}\p{N}])/gu

const WHITESPACE = /\s/

// A link's destination may hold escapes, a quoted title and one level of balanced parentheses, as wiki
// links do. An unbalanced one, or one starting inside an earlier scan, ends at its first `)`.
function plainLinks(line: string): string {
  let plain = ''
  let copied = 0
  let from = 0
  let scanned = 0
  while (true) {
    const open = line.indexOf('[', from)
    const labelEnd = open === -1 ? -1 : line.indexOf(']', open + 1)
    if (labelEnd === -1) {
      return plain + line.slice(copied)
    }
    from = labelEnd + 1
    if (line[from] !== '(') {
      continue
    }
    let close = -1
    if (from >= scanned) {
      let depth = 0
      let quote = ''
      let i = from + 1
      for (; i < line.length; i++) {
        const ch = line[i]
        if (ch === '\\') {
          i++
        } else if (quote) {
          if (ch === quote) {
            quote = ''
          }
        } else if (ch === '(') {
          if (depth !== 0) {
            break
          }
          depth = 1
        } else if (ch === ')') {
          if (depth === 0) {
            close = i
            break
          }
          depth = 0
        } else if ((ch === '"' || ch === "'") && depth === 0 && WHITESPACE.test(line[i - 1])) {
          quote = ch
        }
      }
      scanned = i
    }
    if (close === -1) {
      close = line.indexOf(')', from + 1)
    }
    if (close === -1) {
      return plain + line.slice(copied)
    }
    plain += line.slice(copied, line[open - 1] === '!' ? open - 1 : open)
    plain += line.slice(open + 1, labelEnd)
    copied = from = close + 1
  }
}

function plainInline(line: string): string {
  return plainLinks(line)
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(DOUBLE_UNDERSCORE_EMPHASIS, '$1$2')
    .replace(SINGLE_UNDERSCORE_EMPHASIS, '$1$2')
    .replace(SINGLE_STAR_EMPHASIS, '$1$2')
}

const DEFAULT_PREVIEW_SCAN_LIMIT = 4_000
const PREVIEW_SCAN_MULTIPLIER = 8
const PREVIEW_SCAN_OVERHEAD = 64

// Single-line text without Markdown metacharacters or leading list markers skips all regex passes.
const MARKDOWN_SYNTAX_HINT = /[\r\n\u2028\u2029*_`[\]#>|~\\]/
const LEADING_LIST_MARKER = /^\s*(?:[-+]|\d+[.)])(?:\s|$)/
const FENCE_OPEN = /^ {0,3}(`{3,}(?=[^`]*$)|~{3,})/
const FENCE_CLOSE = /^ {0,3}(`{3,}|~{3,})[ \t]*$/
const CODE_SPAN_OR_ESCAPE = /(`+)(.+?)\1|\\([\\`*_{}[\]()#+\-.!~|>])/g
const MARKDOWN_LINK = /!?\[([^\]]*)\]\([^()]*(?:\([^()]*\)[^()]*)*\)/g
const BARE_URL = /https?:\/\/[^\s<>[\]]+/g
const GLOB_DOUBLE_STAR = /(^|[\s([{"',;:=])(\*\*)(?=\/)|(\/)(\*\*)(?=$|[\s/,;.)\]}'"])/g
const LOWERCASE_DUNDER_TOKEN = /(^|[^\w_/\\])(__[a-z][a-z0-9_]*__)(?=$|[^\w_./\\]|\.(?!\w))/g

function trimBareUrlBoundary(url: string, precedingChar: string | undefined): string {
  let end = url.length
  while (end > 0) {
    const ch = url[end - 1]
    if (ch === '.' || ch === ',' || ch === ';' || ch === ':' || ch === '!' || ch === '?') {
      end -= 1
      continue
    }
    if (ch === ')' && !url.slice(0, end).includes('(')) {
      end -= 1
      continue
    }
    if ((ch === '*' || ch === '_' || ch === '~') && precedingChar === ch) {
      end -= 1
      continue
    }
    break
  }
  return url.slice(0, end)
}

/** One line of Markdown as plain words: no `**`, `*`, `#`, list marks, code ticks or link syntax.
 *  Code spans, backslash escapes, URLs, globs (`*.log`, `src/**`), `_segment_` paths and `__dunder__` / `snake_case` survive. */
function markdownPreviewLine(line: string): string {
  const spans: string[] = []
  const protect = (value: string): string => `${OPEN}${spans.push(value) - 1}${CLOSE}`
  const restore = (value: string): string =>
    value.replace(PLACEHOLDER, (_, index: string) => spans[Number(index)] ?? '')
  // The delimiters are dropped from the input first, so only real placeholders are expanded back.
  return restore(
    line
      .replace(DELIMITERS, '')
      .replace(CODE_SPAN_OR_ESCAPE, (_, _ticks: string, code: string, escaped: string) =>
        protect(escaped ?? code)
      )
      .trim()
      .replace(/^(?:(?:#{1,6}|>|[-*+]|\d+[.)])(?:\s+|$))+/, '')
      .replace(MARKDOWN_LINK, '$1')
      .replace(BARE_URL, (url: string, offset: number, full: string) => {
        const core = trimBareUrlBoundary(url, offset > 0 ? full[offset - 1] : undefined)
        if (!core || core === 'http://' || core === 'https://') {
          return url
        }
        return `${protect(restore(core))}${url.slice(core.length)}`
      })
      .replace(
        GLOB_DOUBLE_STAR,
        (
          _,
          leadPrefix: string | undefined,
          leadStars: string | undefined,
          slash: string | undefined,
          slashStars: string | undefined
        ) => `${leadPrefix ?? slash ?? ''}${protect(leadStars ?? slashStars ?? '**')}`
      )
      .replace(
        LOWERCASE_DUNDER_TOKEN,
        (_, prefix: string, token: string) => `${prefix}${protect(token)}`
      )
      .replace(/\*\*\*(\S.*?[^\s/]|[^\s/])\*\*\*/g, '$1')
      .replace(/(^|[^\w_/\\])___(\S.*?\S|\S)___(?=$|[^\w_./\\]|\.(?!\w))/g, '$1$2')
      .replace(/\*\*([^\s*](?:(?!\*\*).)*?[^\s*/]|[^\s*/])\*\*/g, '$1')
      .replace(
        /(^|[^\w_/\\])__([^\s_](?:(?!__).)*?[^\s_]|[^\s_])__(?=$|[^\w_./\\]|\.(?!\w))/g,
        '$1$2'
      )
      .replace(/~~(\S.*?\S|\S)~~/g, '$1')
      .replace(/(^|[^\w*])\*([^\s*](?:[^*]*?[^\s*])?)\*(?=$|[^\w*./]|\.(?!\w))/g, '$1$2')
      .replace(/(^|[^\w_/\\])_([^\s_](?:[^_]*?[^\s_])?)_(?=$|[^\w_./\\]|\.(?!\w))/g, '$1$2')
  ).trim()
}

export type MarkdownPreviewTextOptions = {
  /** Tool stdout/stderr (e.g. `git branch`'s `* main`) is not Markdown prose and stays unstripped. */
  isToolOutput?: boolean
  /** Bounds the scan window when the caller truncates to a short preview cap. */
  maxLength?: number
}

/** One-line plain-text preview of Markdown prose for agent and chat lists, computed once on ingest. */
export function markdownPreviewText(text: string, options?: MarkdownPreviewTextOptions): string {
  if (!text) {
    return ''
  }
  const scanLimit =
    options?.maxLength !== undefined
      ? options.maxLength * PREVIEW_SCAN_MULTIPLIER + PREVIEW_SCAN_OVERHEAD
      : DEFAULT_PREVIEW_SCAN_LIMIT
  if (options?.isToolOutput) {
    return sliceAtCodeUnitLimit(text, scanLimit).replace(/\s+/g, ' ').trim()
  }
  const visible = sliceAtCodeUnitLimit(withoutNativeChatVisualDirectiveLines(text), scanLimit)
  if (!visible) {
    return ''
  }
  if (!MARKDOWN_SYNTAX_HINT.test(visible) && !LEADING_LIST_MARKER.test(visible)) {
    return visible.replace(/\s+/g, ' ').trim()
  }
  let fence: string | null = null
  const parts: string[] = []
  for (const rawLine of visible.split(/\r?\n|[\u2028\u2029]/)) {
    if (fence) {
      const closer = FENCE_CLOSE.exec(rawLine)?.[1]
      if (closer !== undefined && closer[0] === fence[0] && closer.length >= fence.length) {
        fence = null
      } else {
        const trimmed = rawLine.trim()
        if (trimmed) {
          parts.push(trimmed)
        }
      }
      continue
    }
    const opener = FENCE_OPEN.exec(rawLine)?.[1]
    if (opener) {
      fence = opener
      continue
    }
    if (/^\s*\|/.test(rawLine)) {
      continue
    }
    const plain = markdownPreviewLine(rawLine)
    if (plain) {
      parts.push(plain)
    }
  }
  return parts.join(' ').replace(/\s+/g, ' ').trim()
}

// Persisted Bot question replies use this exact formatting as their matching key.
export function markdownPlainLine(line: string): string {
  return plainLine(line, plainInline, replaceInlineCodeSpans)
}

type CodeSpanPass = (line: string, onCodeSpan: (code: string) => string) => string

function plainLine(
  line: string,
  inline: (line: string) => string,
  codeSpans: CodeSpanPass
): string {
  const spans: string[] = []
  // The delimiters are dropped from the input first, so only real code spans become placeholders.
  const unmarked = codeSpans(
    line.replace(DELIMITERS, ''),
    (code) => `${OPEN}${spans.push(code) - 1}${CLOSE}`
  )
    .trim()
    .replace(/^(#{1,6}|>|[-*+]|\d+[.)])(?:\s+|$)/, '')
  return inline(unmarked)
    .replace(PLACEHOLDER, (_, index: string) => spans[Number(index)] ?? '')
    .trim()
}

/** The first line of `text` with words, as plain words, or ''. `lineLimit` bounds the Markdown pass on one
 *  huge line; `skipLine` passes over lines that hold only structure; `inline` replaces the link, `**`, `__`,
 *  single `*` and `_` pass; `codeSpans` replaces the code-span pass. */
export function firstMarkdownPlainLine(
  text: string,
  {
    lineLimit,
    skipLine,
    inline = plainInline,
    codeSpans = replaceInlineCodeSpans
  }: {
    lineLimit?: number
    skipLine?: RegExp
    inline?: (line: string) => string
    codeSpans?: CodeSpanPass
  } = {}
): string {
  // plainLine trims a CRLF's '\r'.
  for (const line of text.split('\n')) {
    const plain = skipLine?.test(line) ? '' : plainLine(line.slice(0, lineLimit), inline, codeSpans)
    if (plain) {
      return plain
    }
  }
  return ''
}
