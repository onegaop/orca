import type SyncDatabase from '../../sqlite/sync-database'
import type { SessionSearchScope } from './session-search-engine-types'
import type { MessageRow } from './session-search-hit-ranking'
import { scopedExpression } from './session-search-query-planner'

const EXAMINED_POSTINGS_LIMIT = 10_000
export const SESSION_SEARCH_MESSAGE_CANDIDATES = 2000

type PostingWindow = {
  rows: MessageRow[]
  after: number | null
  complete: boolean
}

/** One request shares its index work across retrieval routes and spelling probes. */
export class SessionSearchPostings {
  private remaining = EXAMINED_POSTINGS_LIMIT
  private readonly windows = new Map<string, PostingWindow>()
  exhausted = false

  constructor(
    private readonly db: SyncDatabase,
    private readonly scope: SessionSearchScope,
    private readonly acceptsSession: (id: number) => boolean = () => true
  ) {}

  private examinePosting(): boolean {
    // The first row beyond the shared budget is the request's only exhaustion probe.
    if (this.remaining === 0) {
      this.exhausted = true
      return false
    }
    this.remaining--
    return true
  }

  *matching(expression: string): Generator<MessageRow> {
    let window = this.windows.get(expression)
    if (!window) {
      window = { rows: [], after: null, complete: false }
      this.windows.set(expression, window)
    }
    // Why: an own-term probe and its later retrieval must share the already-examined window.
    yield* window.rows
    if (window.complete || this.exhausted) {
      return
    }
    const bound = window.after === null ? [] : [window.after]
    const from = `FROM messages_fts WHERE messages_fts MATCH ?${bound.length ? ' AND rowid < CAST(? AS INTEGER)' : ''}`
    const scoped =
      this.scope === 'conversation'
        ? this.db
            .prepare(`SELECT rowid AS scoped_rowid ${from} ORDER BY rowid DESC`)
            .iterate(scopedExpression(this.scope, expression), ...bound)
        : null
    try {
      let scopedPosting = scoped?.next()
      if (scopedPosting?.done) {
        // Charge the unscoped postings budget even when none of its rows can be accepted.
        const row = this.db
          .prepare(`SELECT count(*) AS examined FROM (SELECT rowid ${from} LIMIT ?)`)
          .get(expression, ...bound, this.remaining + 1)
        const count = Number(row?.examined)
        window.complete = count <= this.remaining
        this.exhausted = !window.complete
        this.remaining = Math.max(0, this.remaining - count)
        return
      }

      const statement = this.db.prepare(
        `SELECT messages_fts.rowid, s.id AS session_row_id, m.role, m.ts FROM messages_fts
         LEFT JOIN messages m ON m.id = messages_fts.rowid AND m.role != 'tool'
         LEFT JOIN sessions s ON s.id = m.session_row_id
         WHERE messages_fts MATCH ?${bound.length ? ' AND messages_fts.rowid < CAST(? AS INTEGER)' : ''}
         ORDER BY messages_fts.rowid DESC`
      )
      for (const posting of statement.iterate(expression, ...bound)) {
        if (!this.examinePosting()) {
          return
        }
        window.after = Number(posting.rowid)
        // Scoped matches form a descending subset of the unscoped stream.
        if (
          scopedPosting &&
          (scopedPosting.done || Number(scopedPosting.value.scoped_rowid) !== window.after)
        ) {
          continue
        }
        scopedPosting = scoped?.next()
        const row = posting
        if (row.session_row_id == null || !this.acceptsSession(Number(row.session_row_id))) {
          continue
        }
        const match: MessageRow = {
          rowid: window.after,
          session_row_id: Number(row.session_row_id),
          role: String(row.role),
          ts: typeof row.ts === 'string' ? row.ts : null,
          score: 0
        }
        window.rows.push(match)
        yield match
      }
      window.complete = true
    } finally {
      scoped?.return?.()
    }
  }
}
