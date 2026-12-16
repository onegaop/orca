import { useAppStoreKey } from '@/store/use-app-store-keys'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { useSyncExternalStore } from 'react'
import { readBotHostAvatarDefaultPack, subscribeToBotChanges } from '@/lib/bot-catalog-snapshot'
import { hashBotAvatarCharacter } from '../../../../../shared/bots/avatar-packs/avatar-pack-catalog-selection'
import { parseBotAvatar } from '../../../../../shared/bot-avatar'
import {
  LOCAL_EXECUTION_HOST_ID,
  type ExecutionHostId
} from '../../../../../shared/execution-host/execution-host'
import {
  resolveAvatarPackCharacterIndex,
  resolveAvatarPackId,
  useAvatarPackCatalog
} from './avatar-pack-catalog'
import type { AvatarAnimationState } from './avatar-pack-types'
import { useBotAnimationState } from './use-bot-animation-state'

type ResolvedAvatarPack = { state: AvatarAnimationState } & (
  | { source: 'paired'; defaultPack: string | null }
  | { source: 'local'; pack: string; charIndex: number }
)

export function useResolvedAvatarPack(
  bot: {
    id: string
    avatar?: string | null
    hostId?: ExecutionHostId
    paused?: boolean
    folderWorkspaceId?: string | null
  },
  animationState?: AvatarAnimationState
): ResolvedAvatarPack | null {
  const settings = useAppStoreKey('settings')
  const packsEnabled = settings?.avatarPacksEnabled ?? false
  const defaultPack = settings?.avatarDefaultPack

  const parsed = parseBotAvatar(bot.avatar ?? null)
  const hostId = bot.hostId ?? LOCAL_EXECUTION_HOST_ID
  const paired = hostId !== LOCAL_EXECUTION_HOST_ID || isWebClientLocation()
  const readDefault = () => (paired ? readBotHostAvatarDefaultPack(hostId) : null)
  const pairedDefaultPack = useSyncExternalStore(subscribeToBotChanges, readDefault, readDefault)
  const wantsPack =
    parsed?.kind === 'avatar-pack' ||
    (parsed?.kind !== 'upload' && (paired ? pairedDefaultPack !== null : packsEnabled))
  const { catalog } = useAvatarPackCatalog(wantsPack && !paired)
  const liveState = useBotAnimationState(bot, wantsPack && animationState === undefined)
  const state = animationState ?? liveState

  if (paired) {
    return wantsPack ? { source: 'paired', state, defaultPack: pairedDefaultPack } : null
  }
  if (parsed?.kind === 'avatar-pack') {
    if (!catalog || !catalog[parsed.pack]) {
      return null
    }
    return {
      source: 'local',
      pack: parsed.pack,
      charIndex: resolveAvatarPackCharacterIndex(catalog, parsed.pack, parsed.charIndex),
      state
    }
  }

  if (packsEnabled && parsed?.kind !== 'upload' && catalog) {
    const pack = resolveAvatarPackId(catalog, defaultPack)
    if (!pack) {
      return null
    }
    return {
      source: 'local',
      pack,
      charIndex: resolveAvatarPackCharacterIndex(catalog, pack, hashBotAvatarCharacter(bot.id)),
      state
    }
  }

  return null
}
