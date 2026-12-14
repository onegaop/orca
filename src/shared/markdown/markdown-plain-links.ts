const WHITESPACE = /\s/

function indexOrEnd(line: string, ch: string, from: number): number {
  const index = line.indexOf(ch, from)
  return index === -1 ? line.length : index
}

// A label pairs its brackets, so `[Release [draft]](url)` keeps `[draft]`, and a link inside it keeps
// only its own label. A link's destination may hold escapes, a quoted title and one level of balanced
// parentheses, as wiki links do. An unbalanced one, or one starting inside an earlier scan, ends at its
// first `)`. Each `[`, `\[` and `\]` reserves a drop slot in line order and a link fills the slots of its
// marks, so the drops stay in line order however deep labels nest.
export function plainLinks(line: string): string {
  if (!line.includes('](')) {
    return line
  }
  const dropFrom: number[] = []
  const dropTo: number[] = []
  const openSlots: number[] = []
  const escapeSlots: number[] = []
  let scanned = 0
  let nextOpen = indexOrEnd(line, '[', 0)
  let nextClose = indexOrEnd(line, ']', 0)
  let nextEscape = indexOrEnd(line, '\\', 0)
  for (let resume = 0; ;) {
    if (nextOpen < resume) {
      nextOpen = indexOrEnd(line, '[', resume)
    }
    if (nextClose < resume) {
      nextClose = indexOrEnd(line, ']', resume)
    }
    if (nextEscape < resume) {
      nextEscape = indexOrEnd(line, '\\', resume)
    }
    const at = Math.min(nextOpen, nextClose, nextEscape)
    if (at === line.length) {
      break
    }
    resume = at + 1
    if (at === nextEscape) {
      if (line[at + 1] === '[' || line[at + 1] === ']') {
        escapeSlots.push(dropFrom.length)
        dropFrom.push(-1)
        dropTo.push(at + 1)
      }
      resume = at + 2
      continue
    }
    if (at === nextOpen) {
      openSlots.push(dropFrom.length)
      dropFrom.push(-1)
      dropTo.push(at + 1)
      continue
    }
    const openSlot = openSlots.pop()
    const from = at + 1
    if (openSlot === undefined || line[from] !== '(') {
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
      break
    }
    const open = dropTo[openSlot] - 1
    dropFrom[openSlot] = line[open - 1] === '!' ? open - 1 : open
    for (
      let slot = escapeSlots.at(-1);
      slot !== undefined && slot > openSlot;
      slot = escapeSlots.at(-1)
    ) {
      dropFrom[slot] = dropTo[slot] - 1
      escapeSlots.pop()
    }
    dropFrom.push(at)
    dropTo.push(close + 1)
    resume = close + 1
  }
  let plain = ''
  let copied = 0
  for (let slot = 0; slot < dropFrom.length; slot++) {
    if (dropFrom[slot] !== -1) {
      plain += line.slice(copied, dropFrom[slot])
      copied = dropTo[slot]
    }
  }
  return plain + line.slice(copied)
}
