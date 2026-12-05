import { createServer, type Server, type Socket } from 'node:net'
import type { DaemonEndpointLifecycle } from '../endpoint/publication/daemon-endpoint-lifecycle'
import type { DaemonFileLog } from '../observability/daemon-file-log'

export function rebindDaemonServer({
  params,
  handleConnection,
  endpoint,
  log,
  adopt,
  retirePrevious
}: {
  params: { socketPath: string; tokenPath: string; pidPath?: string }
  handleConnection: (socket: Socket) => void
  endpoint: DaemonEndpointLifecycle
  log: DaemonFileLog
  adopt: (server: Server) => void
  retirePrevious: () => void
}): Promise<void> {
  const cleanupOldArtifacts = endpoint.rebindTarget(params)
  return new Promise<void>((resolve, reject) => {
    const nextServer = createServer(handleConnection)
    let settled = false
    nextServer.on('error', (error: Error) => {
      if (!settled) {
        settled = true
        reject(error)
      } else {
        log.log('server-error', { message: error.message })
      }
    })
    const bindPath = endpoint.bindPath()
    nextServer.listen(bindPath, () => {
      endpoint.secureBindPath(bindPath)
      void endpoint.publish(bindPath).then(
        () => {
          adopt(nextServer)
          cleanupOldArtifacts()
          retirePrevious()
          settled = true
          resolve()
        },
        (error) => {
          settled = true
          nextServer.close()
          endpoint.abandonBindPath(bindPath)
          reject(error)
        }
      )
    })
  })
}
