import { createServer, type Socket, type Server } from 'node:net'
import type { DaemonEndpointLifecycle } from '../endpoint/publication/daemon-endpoint-lifecycle'
import type { DaemonFileLog } from '../observability/daemon-file-log'
export function listenAndPublish(
  { endpoint, log }: { endpoint: DaemonEndpointLifecycle; log: DaemonFileLog },
  handleConnection: (socket: Socket) => void
): Promise<Server> {
  return new Promise((resolve, reject) => {
    const server = createServer(handleConnection)
    let settled = false
    let failedError: unknown = null
    let publishing = false
    const settle = (err?: unknown): void => {
      if (!settled) {
        settled = true
        if (err) {
          reject(err)
        } else {
          resolve(server)
        }
      }
    }
    server.on('error', (error: Error) => {
      if (settled) {
        log.log('server-error', { message: error.message })
        console.warn(`[daemon] Socket server error: ${error.message}`)
        return
      }
      failedError ??= error
      // If publish() is in flight, wait for it to observe isCancelled and exit before rejecting/restoring.
      if (!publishing) {
        settle(error)
      }
    })
    const bindPath = endpoint.bindPath()
    const failBind = (err: unknown): void => {
      server.close()
      endpoint.abandonBindPath(bindPath)
      settle(err)
    }
    server.listen(bindPath, () => {
      if (failedError !== null) {
        failBind(failedError)
        return
      }
      endpoint.secureBindPath(bindPath)
      publishing = true
      endpoint.publish(bindPath, { isCancelled: () => failedError !== null }).then(
        () => (failedError !== null ? failBind(failedError) : settle()),
        (error: unknown) => failBind(failedError ?? error)
      )
    })
  })
}
