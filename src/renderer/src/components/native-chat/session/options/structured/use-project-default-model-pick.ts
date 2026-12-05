import { useCallback, useContext, useLayoutEffect, useRef, useState } from 'react'
import { ConfirmationDialogContext } from '@/components/dismiss/confirmation/confirmation-dialog-context'
import { useTranslate } from '@/i18n/use-translate'
import type { SessionOptionDescriptor } from '../../../../../../../shared/native-chat/input/native-chat-session-options'
import type { StructuredAgentSessionOptionState } from '../../../../../../../shared/agent-session/options/structured-agent-session-options'

type Pick = { identity: string; model: string }

export function knownProjectModel(state: StructuredAgentSessionOptionState, newLaunch: boolean) {
  const models = state.catalog?.models ?? []
  const reported = state.record.values.model
  if (
    reported?.source === 'reported' &&
    models.some((model) => model.id === reported.value && model.projectDefaultOnPick)
  ) {
    return typeof reported.value === 'string'
      ? { value: reported.value, source: 'reported' as const }
      : undefined
  }
  const unstarted = state.sessionNeverStarted ?? newLaunch
  const listed =
    !state.catalogSignedOut &&
    unstarted &&
    models.find((model) => model.isDefault && model.projectDefaultOnPick)
  return listed ? { value: listed.id, source: 'default' as const } : undefined
}

/** A project default change belongs to the next send, never to a saved picker preference. */
export function useProjectDefaultModelPick(identity: string) {
  const t = useTranslate()
  const confirm = useContext(ConfirmationDialogContext)
  const pending = useRef<Pick | null>(null)
  const [shown, setShown] = useState<Pick | null>(null)
  const currentIdentity = useRef(identity)
  useLayoutEffect(() => {
    currentIdentity.current = identity
    if (pending.current && pending.current.identity !== identity) {
      pending.current = null
      setShown(null)
    }
  }, [identity])
  const pick = useCallback(
    async (model: string, label: string, stillOffered: () => boolean): Promise<boolean> => {
      if (!confirm || !stillOffered()) {
        return false
      }
      if (
        !(await confirm({
          title: t('nativeChat.projectModel.title', 'Change project model?'),
          description: t(
            'nativeChat.projectModel.description',
            'Your next message will use {{model}} and make it the default for future chats in this project.',
            { model: label }
          ),
          confirmLabel: t('nativeChat.projectModel.confirm', 'Use on next message'),
          initialFocus: 'cancel',
          aboveMenus: true
        })) ||
        currentIdentity.current !== identity ||
        !stillOffered()
      ) {
        return false
      }
      const selected = { identity, model }
      pending.current = selected
      setShown(selected)
      return true
    },
    [confirm, identity, t]
  )
  const consume = useCallback((): string | undefined => {
    if (pending.current?.identity !== identity) {
      return undefined
    }
    const { model } = pending.current
    pending.current = null
    setShown(null)
    return model
  }, [identity])
  const show = useCallback(
    (
      snapshot: SessionOptionDescriptor[],
      baseline: ReturnType<typeof knownProjectModel>,
      afterPick = false
    ): SessionOptionDescriptor[] => {
      const selection = afterPick ? pending.current : shown
      if (selection?.identity !== identity && !baseline) {
        return snapshot
      }
      return snapshot.map((row) => {
        if (row.id !== 'model' || row.kind.type !== 'select') {
          return row
        }
        if (
          selection?.identity === identity &&
          row.kind.choices.some(({ value }) => value === selection.model)
        ) {
          return {
            ...row,
            valueSource: 'dispatched',
            projectDefaultPending: true,
            kind: { ...row.kind, currentValue: selection.model }
          }
        }
        return baseline
          ? {
              ...row,
              valueSource: baseline.source,
              kind: { ...row.kind, currentValue: baseline.value }
            }
          : row
      })
    },
    [identity, shown]
  )
  return { pick, consume, show }
}
