import { useMobileTranslation } from '../../i18n/use-mobile-translation'
import { HostUpdateNotice } from '../../host-update-notice/HostUpdateNotice'
import { MobileStateView } from '../../components/feedback/MobileStateView'
import { TaskProviderLogo } from '../../components/icons/TaskProviderLogo'
import { useMobileColors } from '../../theme/use-mobile-color-scheme'

type Props = {
  credentialError: string | null
  unavailableReason: string | null
  disabled: boolean
  onCheckAgain: () => void
  bottomInset?: number
}

// Jira credentials are managed on the paired desktop.
export function JiraConnectPrompt({
  credentialError,
  unavailableReason,
  disabled,
  onCheckAgain,
  bottomInset
}: Props) {
  const colors = useMobileColors()
  const t = useMobileTranslation()
  if (unavailableReason) {
    return (
      <HostUpdateNotice
        variant="screen"
        feature={t('components.jiraConnectPrompt.needsNewerOrca', 'Jira needs a newer version.')}
        {...(bottomInset !== undefined ? { bottomInset } : {})}
      />
    )
  }
  return (
    <MobileStateView
      iconElement={<TaskProviderLogo provider="jira" size={24} color={colors.textMuted} />}
      title={t('components.jiraConnectPrompt.connectOnDesktop', 'Connect Jira on your desktop')}
      message={
        credentialError
          ? t(
              'components.jiraConnectPrompt.credentialUnreadable',
              'Jira is saved but unreadable: {{credentialError}}',
              { credentialError }
            )
          : t(
              'components.jiraConnectPrompt.connectHint',
              'Add your Jira site in Orca desktop under Settings → Integrations, then check again.'
            )
      }
      action={
        disabled
          ? null
          : {
              label: t('components.jiraConnectPrompt.checkAgain', 'Check again'),
              onPress: onCheckAgain
            }
      }
      bottomInset={bottomInset}
    />
  )
}
