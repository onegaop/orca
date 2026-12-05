import { hashBotAvatarCharacter } from '../../../../shared/bots/avatar-packs/avatar-pack-catalog-selection'
import { parseBotAvatar } from '../../../../shared/bot-avatar'
import { BotAvatarAnimation } from '../../../../shared/rpc-contract/bot-avatar-params'
import { loadMobileAvatarPackAnimation } from '../../../avatar-packs/avatar-pack-mobile-animation'
import { defineMethod } from '../core'

export const BOT_AVATAR_ANIMATION_METHOD = defineMethod({
  name: 'bots.avatar.animation',
  permission: 'workspace',
  share: 'not-shared',
  params: BotAvatarAnimation,
  handler: async ({ botId, state }, { runtime }) => {
    const bot = runtime.bots.list().find((entry) => entry.id === botId)
    if (!bot) {
      return null
    }
    const avatar = parseBotAvatar(bot.avatar)
    const settings = runtime.requireStore().getSettings()
    const selection =
      avatar?.kind === 'avatar-pack'
        ? avatar
        : settings.avatarPacksEnabled && avatar?.kind !== 'upload'
          ? {
              defaultPack: settings.avatarDefaultPack,
              charIndex: hashBotAvatarCharacter(bot.id)
            }
          : null
    return selection
      ? loadMobileAvatarPackAnimation(selection, state, { getSettings: () => settings })
      : null
  }
})
