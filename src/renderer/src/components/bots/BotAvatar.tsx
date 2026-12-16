import { PairedBotAvatarAnimation } from './avatar-packs/PairedBotAvatarAnimation'
import { cn } from '@/lib/class-names'
import type { Bot } from '../../../../shared/bot-types'
import { useBotAvatarLook } from './bot-avatar-image'
import type { BotOnHost } from '@/lib/bot-hosts'
import { botFallback } from '../../../../shared/bots/bot-avatar-fallback'
import { parseBotAvatar, type BotMascotId } from '../../../../shared/bot-avatar'
import { wornBotOutfit } from '../../../../shared/bots/bot-avatar-outfit'
import type { BotOutfitArt, BotPictureSize } from './bot-mascot-look'
import {
  BotMascotBitmapTile,
  BotPictureGeneratingVeil,
  DressedBotMascotTile,
  OutfitArt
} from './BotMascotBitmapTile'
import { useBotPictureGenerating } from './avatar-generation-requests'
import { AnimatedBotAvatar } from './avatar-packs/AnimatedBotAvatar'
import type { AvatarAnimationState } from './avatar-packs/avatar-pack-types'
import { useResolvedAvatarPack } from './avatar-packs/use-resolved-avatar-pack'

type BotAvatarBot = Pick<Bot, 'id' | 'name' | 'avatar' | 'avatarColor' | 'avatarOutfit'> &
  BotOnHost & { paused?: boolean; folderWorkspaceId?: string | null }

function BotMascotAvatar({
  bot,
  id,
  size,
  className,
  style
}: {
  bot: BotAvatarBot
  id: BotMascotId
  size?: BotPictureSize
  className?: string
  style?: React.CSSProperties
}): React.JSX.Element {
  return (
    <DressedBotMascotTile
      id={id}
      color={bot.avatarColor}
      outfit={wornBotOutfit(bot.avatarOutfit)}
      size={size}
      generating={useBotPictureGenerating(bot)}
      className={cn('size-6 rounded-md', className)}
      style={style}
    />
  )
}

function BotCustomAvatar({
  bot,
  size,
  className,
  style,
  animationState
}: {
  bot: Pick<Bot, 'id' | 'name' | 'avatar' | 'avatarColor' | 'avatarOutfit'> &
    BotOnHost & { paused?: boolean; folderWorkspaceId?: string | null }
  /** 'large' for a picture over about 48 px, so an outfit draws its large art. */
  size?: BotPictureSize
  className?: string
  style?: React.CSSProperties
  animationState?: AvatarAnimationState
}): React.JSX.Element {
  const look = useBotAvatarLook(bot, size)
  const generating = useBotPictureGenerating(bot)
  const animatedPack = useResolvedAvatarPack(bot, animationState)
  const fallbackText = botFallback(bot)

  if (animatedPack) {
    const fallback = look.src ? (
      <img src={look.src} alt="" draggable={false} className="size-full object-cover" />
    ) : (
      <span className="flex size-full items-center justify-center rounded-[inherit] border border-border bg-muted">
        {fallbackText}
      </span>
    )
    return (
      <span
        aria-hidden
        style={style}
        className={cn(
          'relative flex size-6 shrink-0 items-center justify-center overflow-hidden rounded-md border-0 bg-transparent text-xs font-semibold text-foreground',
          className
        )}
      >
        {animatedPack.source === 'paired' ? (
          <PairedBotAvatarAnimation
            bot={bot}
            state={animatedPack.state}
            defaultPack={animatedPack.defaultPack}
            fallback={fallback}
          />
        ) : (
          <AnimatedBotAvatar
            pack={animatedPack.pack}
            charIndex={animatedPack.charIndex}
            state={animatedPack.state}
            className="size-full"
            fallback={fallback}
          />
        )}
        {generating ? <BotPictureGeneratingVeil /> : null}
      </span>
    )
  }

  return (
    <BotAvatarTile
      src={look.src}
      outfit={look.outfit}
      fallback={fallbackText}
      className={className}
      style={style}
      generating={generating}
    />
  )
}

/** The bot's picture, else its emoji, else its initial; veiled with a spinner while a new one is being
 *  made for it, from a picker open or closed. */
export function BotAvatar({
  animationState,
  bot,
  size,
  className,
  style
}: {
  bot: BotAvatarBot
  animationState?: AvatarAnimationState
  /** 'large' for a picture over about 48 px, so an outfit draws its large art. */
  size?: BotPictureSize
  className?: string
  style?: React.CSSProperties
}): React.JSX.Element {
  const parsed = parseBotAvatar(bot.avatar)
  if (parsed?.kind === 'mascot') {
    return (
      <BotMascotAvatar bot={bot} id={parsed.id} size={size} className={className} style={style} />
    )
  }
  return (
    <BotCustomAvatar
      animationState={animationState}
      bot={bot}
      size={size}
      className={className}
      style={style}
    />
  )
}

/** A bot on another computer, by the avatar its mail carried: its mascot or emoji, else its initial
 *  (an upload stays on that computer). */
export function CarriedBotAvatar({
  name,
  avatar,
  className
}: {
  name: string
  avatar: string | null
  className?: string
}): React.JSX.Element {
  const parsed = parseBotAvatar(avatar)
  const fallbackText = botFallback({ name, avatar })
  if (parsed?.kind === 'avatar-pack') {
    return (
      <span
        aria-hidden
        className={cn(
          'relative flex size-6 shrink-0 items-center justify-center overflow-hidden rounded-md border-0 bg-transparent text-xs font-semibold text-foreground',
          className
        )}
      >
        <AnimatedBotAvatar
          pack={parsed.pack}
          charIndex={parsed.charIndex}
          state="idle"
          className="size-full"
          fallback={
            <span className="flex size-full items-center justify-center rounded-[inherit] border border-border bg-muted">
              {fallbackText}
            </span>
          }
        />
      </span>
    )
  }
  if (parsed?.kind === 'mascot') {
    return (
      <BotMascotBitmapTile
        id={parsed.id}
        color={null}
        className={cn('size-6 rounded-md', className)}
      />
    )
  }
  return <BotAvatarTile src={null} fallback={fallbackText} className={className} />
}

/** The tile itself, for a picture not yet saved to a bot (the New bot dialog); `outfit` draws over it. */
export function BotAvatarTile({
  src,
  fallback,
  outfit,
  className,
  style,
  generating = false
}: {
  src: string | null
  fallback: React.ReactNode
  outfit?: BotOutfitArt | null
  className?: string
  style?: React.CSSProperties
  /** A new picture is being made: a light veil with a spinner, the current face still showing. */
  generating?: boolean
}): React.JSX.Element {
  return (
    <span
      aria-hidden
      style={style}
      className={cn(
        'relative flex size-6 shrink-0 items-center justify-center overflow-hidden rounded-md border border-border bg-muted text-xs font-semibold text-foreground',
        src && 'border-0 bg-transparent',
        className
      )}
    >
      {src ? (
        <img
          src={src}
          alt=""
          decoding="async"
          draggable={false}
          className="size-full object-cover"
        />
      ) : (
        fallback
      )}
      {src && outfit ? <OutfitArt art={outfit} /> : null}
      {generating ? <BotPictureGeneratingVeil /> : null}
    </span>
  )
}
