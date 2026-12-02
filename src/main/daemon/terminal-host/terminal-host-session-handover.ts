import { spawnProcess } from '@orca/process-host'
import type { ClaimedAgentPtyOwnerRegistry } from '../../../shared/agent-session/lifecycle/leases/claimed-agent-pty-owner'
import type { Session } from '../sessions/session'

/** Transfers all live Unix PTY master FDs to a target `orca-terminal-host` via SCM_RIGHTS without killing children. */
export async function exportTerminalHostSessions(
  sessions: Map<string, Session>,
  targetSocketPath: string,
  targetToken: string,
  senderBinPath: string | undefined,
  agentSessionOwners: ClaimedAgentPtyOwnerRegistry
): Promise<{ exported: number; sessionIds: string[] }> {
  if (process.platform === 'win32') {
    throw new Error('Live PTY FD handover is only supported on Unix')
  }
  if (!senderBinPath) {
    throw new Error('missing senderBinPath for Node live PTY handover')
  }
  const live = [...sessions.values()].filter((session) => session.isAlive)
  const exportable = live.map((session) => {
    const fd = session.getMasterFd()
    if (fd === null) {
      throw new Error('Cannot export a live terminal without its PTY descriptor')
    }
    return { session, fd }
  })
  const prepared: { session: Session; fd: number; meta: Record<string, unknown> }[] = []
  try {
    for (const { session, fd } of exportable) {
      if (session.pauseProducer('handover') !== true) {
        throw new Error('Could not pause the terminal for handover')
      }
      await session.flushParsedOutput()
      const snap = session.getSnapshot()
      const size = session.getAppliedSize() ?? { cols: snap?.cols ?? 80, rows: snap?.rows ?? 24 }
      prepared.push({
        session,
        fd,
        meta: {
          sessionId: session.sessionId,
          incarnationId: session.incarnationId,
          pid: session.pid,
          cols: size.cols,
          rows: size.rows,
          createdAt: Date.now(),
          cwd: snap?.cwd ?? session.getCwd(),
          launchAgent: session.launchAgent,
          paneKey: null,
          launchNote: null,
          snapshotAnsi: snap?.snapshotAnsi ?? '',
          scrollbackAnsi: snap?.scrollbackAnsi ?? '',
          rehydrateSequences: snap?.rehydrateSequences ?? '',
          pendingEscapeTailAnsi: snap?.pendingEscapeTailAnsi ?? '',
          outputSequence: snap?.outputSequence ?? 0,
          agentOwners: agentSessionOwners.listForPty(session.sessionId)
        }
      })
    }
    if (prepared.length === 0) {
      return { exported: 0, sessionIds: [] }
    }
    const manifest = prepared.map((item, idx) => ({
      fd: 3 + idx,
      ...item.meta
    }))
    const stdio: ('pipe' | number)[] = ['pipe', 'pipe', 'pipe', ...prepared.map((p) => p.fd)]
    await new Promise<void>((resolve, reject) => {
      const helper = spawnProcess({
        program: senderBinPath,
        args: [
          '--send-handover',
          '--target-socket',
          targetSocketPath,
          '--target-token',
          targetToken
        ],
        stdio
      })
      let stderr = ''
      helper.stderr?.on('data', (chunk: Buffer) => {
        stderr += chunk.toString('utf8')
      })
      helper.once('error', reject)
      helper.once('exit', (code) => {
        if (code === 0) {
          resolve()
        } else {
          reject(new Error(`handover helper exited with code ${code}: ${stderr.trim()}`))
        }
      })
      helper.stdin?.end(JSON.stringify(manifest))
    })
  } catch (error) {
    for (const { session } of exportable) {
      session.resumeProducer('handover')
    }
    throw error
  }
  const sessionIds: string[] = []
  for (const item of prepared) {
    sessionIds.push(item.session.sessionId)
    sessions.delete(item.session.sessionId)
    agentSessionOwners.release(item.session.sessionId)
    item.session.finishHandover()
  }
  return { exported: sessionIds.length, sessionIds }
}
