export function startsWithIgnoreCase(value: string, search: string, fromIndex: number): boolean {
  if (fromIndex + search.length > value.length) {
    return false
  }
  for (let index = 0; index < search.length; index += 1) {
    if (
      toLowerAscii(value.charCodeAt(fromIndex + index)) !== toLowerAscii(search.charCodeAt(index))
    ) {
      return false
    }
  }
  return true
}

function toLowerAscii(code: number): number {
  return code >= 65 && code <= 90 ? code + 32 : code
}

export function isTagBoundary(code: number): boolean {
  return Number.isNaN(code) || code === 62 || isWhitespaceCode(code)
}

export function isWordBoundary(code: number): boolean {
  return Number.isNaN(code) || !isWordCode(code)
}

function isWordCode(code: number): boolean {
  return (
    (code >= 48 && code <= 57) ||
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    code === 95
  )
}

export function isWhitespaceCode(code: number): boolean {
  return (
    code === 32 ||
    (code >= 9 && code <= 13) ||
    code === 160 ||
    code === 5760 ||
    (code >= 8192 && code <= 8202) ||
    code === 8232 ||
    code === 8233 ||
    code === 8239 ||
    code === 8287 ||
    code === 12288 ||
    code === 65279
  )
}

export function codePointLength(value: string, index: number): number {
  const code = value.charCodeAt(index)
  return isHighSurrogate(code) && isLowSurrogate(value.charCodeAt(index + 1)) ? 2 : 1
}

function isHighSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff
}

function isLowSurrogate(code: number): boolean {
  return code >= 0xdc00 && code <= 0xdfff
}
