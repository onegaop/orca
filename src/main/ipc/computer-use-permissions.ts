import { ipcMain, shell } from 'electron'
import type { IpcHandleRegistrar } from './lazy-ipc-handle-group'
import type {
  ComputerUsePermissionId,
  ComputerUsePermissionResetResult,
  ComputerUsePermissionRevealHelperResult,
  ComputerUsePermissionSetupResult,
  ComputerUsePermissionStatusResult
} from '../../shared/computer/computer-use-permissions-types'
import { assertTeamAllowsComputerUse } from '../computer/computer-team-policy'
import { computerUsePermissionStatusGate } from '../computer/macos-permissions/macos-computer-use-permission-status-gate'
import { mainI18n } from '../i18n/main-i18n'

export function registerComputerUsePermissionHandlers(ipc: IpcHandleRegistrar = ipcMain): void {
  ipc.handle(
    'computerUsePermissions:openSetup',
    async (
      _event,
      args?: { id?: ComputerUsePermissionId }
    ): Promise<ComputerUsePermissionSetupResult> => {
      const { openComputerUsePermissions } =
        await import('../computer/macos-permissions/macos-computer-use-permissions')
      return openComputerUsePermissions(args?.id, {
        locale: mainI18n.resolvedLanguage ?? mainI18n.language
      })
    }
  )
  ipc.handle('computerUsePermissions:getStatus', (): Promise<ComputerUsePermissionStatusResult> =>
    computerUsePermissionStatusGate.read()
  )
  ipc.handle(
    'computerUsePermissions:reset',
    async (): Promise<ComputerUsePermissionResetResult> => {
      const { resetComputerUsePermissions } =
        await import('../computer/macos-permissions/macos-computer-use-permissions')
      return resetComputerUsePermissions()
    }
  )
  ipc.handle(
    'computerUsePermissions:revealHelper',
    async (): Promise<ComputerUsePermissionRevealHelperResult> => {
      assertTeamAllowsComputerUse()
      if (process.platform !== 'darwin') {
        return { platform: process.platform, helperAppPath: null, revealed: false }
      }
      const status = await computerUsePermissionStatusGate.peek()
      if (status.helperUnavailableReason || !status.helperAppPath) {
        throw new Error(status.helperUnavailableReason ?? 'Orca Computer Use.app was not found')
      }
      shell.showItemInFolder(status.helperAppPath)
      return {
        platform: process.platform,
        helperAppPath: status.helperAppPath,
        revealed: true
      }
    }
  )
}
