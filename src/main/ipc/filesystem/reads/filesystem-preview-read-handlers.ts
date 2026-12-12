import { grantRemoteFilePreview } from '../../../media/media-preview-protocol'
import { readPreviewGrantRange } from '../../../media/preview-grant-range-read'
import { parseRemoteFilePreviewAddress } from '../../../../shared/file-preview/remote-file-preview-address'
import type { IpcHandleRegistrar } from '../../lazy-ipc-handle-group'
import type { FilesystemHandlerContext } from '../filesystem-handler-context'

export function registerFilesystemPreviewReadHandlers(
  { store }: FilesystemHandlerContext,
  ipc: IpcHandleRegistrar
): void {
  ipc.handle(
    'fs:readPreviewRange',
    (event, args: { url: string; offset: number; length: number }) =>
      readPreviewGrantRange(event.sender, String(args?.url), args?.offset, args?.length)
  )

  ipc.handle('fs:grantRuntimeFilePreview', (event, args: unknown) => {
    const remote = parseRemoteFilePreviewAddress(args)
    if (!remote) {
      throw new Error('Invalid preview path')
    }
    return grantRemoteFilePreview(event, remote, store)
  })
}
