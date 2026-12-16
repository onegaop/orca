import { useAppStoreKey } from '@/store/use-app-store-keys'
import { useEffect, useState, useSyncExternalStore } from 'react'
import * as z from 'zod'
import { botTarget, callBotRpc, type BotRef } from '@/lib/bot-hosts'
import { useBotHostGeneration } from '@/lib/bot-host-link-read'
import { onRuntimeEnvironmentRevisionsPublished } from '@/runtime/rpc/environment-revisions/runtime-environment-revision'
import { botReadAuthorityKey, captureBotReadAuthority } from '../bot-read-authority'
import { useBotHostOffline } from '@/lib/bot-host-views'
import { BoundedMap } from '../../../../../shared/collections/bounded-map'
import { AnimatedBotAvatarRenderer } from './AnimatedBotAvatarRenderer'
import { sanitizeAvatarPackAnimation } from './avatar-pack-svg'
import type { AvatarAnimationState, AvatarPackAnimationResponse } from './avatar-pack-types'

const response = z.object({
  animation: z.unknown(),
  textures: z.record(z.string(), z.string().regex(/^data:image\/(?:webp|png);base64,/i))
})

const reads = new BoundedMap<string, Promise<AvatarPackAnimationResponse | null>>({
  maxEntries: 16
})

function readAnimation(
  key: string,
  bot: BotRef,
  state: AvatarAnimationState
): Promise<AvatarPackAnimationResponse | null> {
  const cached = reads.get(key)
  if (cached) {
    return cached
  }
  const pending = callBotRpc<unknown>(bot, 'bots.avatar.animation', { botId: bot.id, state })
    .then((raw) => {
      const result = response.safeParse(raw)
      if (!result.success) {
        return null
      }
      const animation = sanitizeAvatarPackAnimation(result.data.animation)
      return animation ? { animation, textures: result.data.textures } : null
    })
    .catch(() => null)
    .then((data) => {
      if (!data && reads.peek(key) === pending) {
        reads.delete(key)
      }
      return data
    })
  reads.set(key, pending)
  return pending
}

export function PairedBotAvatarAnimation({
  bot,
  state,
  defaultPack,
  fallback
}: {
  bot: BotRef & { avatar: string | null }
  state: AvatarAnimationState
  defaultPack: string | null
  fallback: React.ReactNode
}): React.JSX.Element {
  const { hostId, id } = bot
  const generation = useBotHostGeneration(hostId)
  const offline = useBotHostOffline(hostId)
  const authority = useSyncExternalStore(onRuntimeEnvironmentRevisionsPublished, () =>
    botReadAuthorityKey(captureBotReadAuthority(botTarget(bot)))
  )
  const packsDir = useAppStoreKey('settings', (value) => value?.avatarPacksDir)
  const key = JSON.stringify([authority, id, bot.avatar, state, generation, packsDir, defaultPack])
  const [loaded, setLoaded] = useState<{ key: string; data: AvatarPackAnimationResponse } | null>(
    null
  )
  useEffect(() => {
    if (offline) {
      return
    }
    let active = true
    void readAnimation(key, { hostId, id }, state).then((data) => {
      if (active && data) {
        setLoaded({ key, data })
      }
    })
    return () => {
      active = false
    }
  }, [key, hostId, id, state, offline])

  return loaded?.key === key ? (
    <AnimatedBotAvatarRenderer {...loaded.data} className="size-full" />
  ) : (
    <>{fallback}</>
  )
}
