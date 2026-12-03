import { useState } from 'react'
import { Copy, FolderOpen } from 'lucide-react'
import { toast } from 'sonner'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '../../ui/button'

type ComputerUseManualFallbackRowProps = {
  helperAppPath: string
  disabled: boolean
  onHelperAppPathUpdated: (path: string) => void
}

async function revealHelperAndReport(
  fallbackError: string,
  onHelperAppPathUpdated: (path: string) => void
): Promise<void> {
  try {
    const result = await window.api.computerUsePermissions.revealHelper()
    if (result.helperAppPath) {
      onHelperAppPathUpdated(result.helperAppPath)
    }
    if (!result.revealed) {
      toast.error(fallbackError)
    }
  } catch (error) {
    toast.error(error instanceof Error ? error.message : fallbackError)
  }
}

async function copyHelperPathAndReport(
  helperAppPath: string,
  successMessage: string,
  errorMessage: string
): Promise<void> {
  try {
    await navigator.clipboard.writeText(helperAppPath)
    toast.message(successMessage)
  } catch {
    toast.error(errorMessage)
  }
}

export function ComputerUseManualFallbackRow({
  helperAppPath,
  disabled,
  onHelperAppPathUpdated
}: ComputerUseManualFallbackRowProps): React.JSX.Element {
  const t = useTranslate()
  const [revealingHelper, setRevealingHelper] = useState(false)

  const handleReveal = (): void => {
    setRevealingHelper(true)
    const fallbackError = t(
      'auto.components.settings.ComputerUsePane.revealHelperFailed',
      'Could not reveal Orca Computer Use in Finder'
    )
    void revealHelperAndReport(fallbackError, onHelperAppPathUpdated).then(() => {
      setRevealingHelper(false)
    })
  }

  const handleCopyPath = (): void => {
    void copyHelperPathAndReport(
      helperAppPath,
      t(
        'auto.components.settings.ComputerUsePane.copyHelperPathSuccess',
        'Copied Orca Computer Use path. Click + in System Settings, press ⌘⇧G, and paste.'
      ),
      t(
        'auto.components.settings.ComputerUsePane.copyHelperPathFailed',
        'Could not copy Orca Computer Use path'
      )
    )
  }

  return (
    <div data-settings-row="" className="flex flex-wrap items-center justify-between gap-3 py-3">
      <p className="min-w-0 flex-1 text-xs text-muted-foreground">
        {t(
          'auto.components.settings.ComputerUsePane.manualFallbackHint',
          "Can't drag into System Settings? Show Orca Computer Use in Finder or copy its path, then click + and press ⌘⇧G to paste."
        )}
      </p>
      <div className="flex shrink-0 items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={disabled || revealingHelper}
          onClick={handleReveal}
          className="gap-1.5"
        >
          <FolderOpen className="size-3.5" />
          {t('auto.components.settings.ComputerUsePane.showInFinderButton', 'Show in Finder')}
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={disabled}
          onClick={handleCopyPath}
          className="gap-1.5"
        >
          <Copy className="size-3.5" />
          {t('auto.components.settings.ComputerUsePane.copyPathButton', 'Copy path')}
        </Button>
      </div>
    </div>
  )
}
