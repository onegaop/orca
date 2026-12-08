import { ImageOff, X } from 'lucide-react'
import { translate } from '@/i18n/i18n'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { basename } from '@/lib/path'
import { isNativeChatPastedImagePath } from '../../../../../../shared/native-chat/attachments/native-chat-image-label'
import { nativeChatImageNumberLabel } from '../../composer/editor/NativeChatImageReferencePill'

export function ImageNumberBadge({ number }: { number?: number }): React.JSX.Element | null {
  if (number === undefined) {
    return null
  }
  return (
    <span
      aria-hidden
      className="pointer-events-none absolute bottom-0.5 left-0.5 rounded-full bg-background/85 px-1 text-3xs font-medium text-foreground tabular-nums"
    >
      #{number}
    </span>
  )
}

export function numberedLabel(number: number | undefined, label: string, t?: Translate): string {
  return number === undefined ? label : `${nativeChatImageNumberLabel(number, t)}: ${label}`
}

export function attachmentLabel(path: string, t: Translate = translate): string {
  return isNativeChatPastedImagePath(path)
    ? t('components.native-chat.composer.pastedImageLabel', 'Pasted image')
    : basename(path)
}

export function RemoveAttachmentButton({ onRemove }: { onRemove: () => void }): React.JSX.Element {
  const t = useTranslate()
  return (
    <button
      type="button"
      onClick={onRemove}
      aria-label={t('components.native-chat.composer.removeAttachment', 'Remove attachment')}
      className="absolute -right-1.5 -top-1.5 flex size-4 items-center justify-center rounded-full border border-border bg-chat-canvas text-muted-foreground shadow-xs transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <X className="size-3" />
    </button>
  )
}

/** Missing files can be reattached; a new paste cannot recover a missing pasted image, so offer removal only. */
export function NativeChatUnavailableImageChip({
  id,
  name,
  number,
  onRemove
}: {
  id: string
  name: string
  number?: number
  onRemove?: (id: string) => void
}): React.JSX.Element {
  const t = useTranslate()
  const pasted = isNativeChatPastedImagePath(name)
  const label = attachmentLabel(name, t)
  const explanation = pasted
    ? t(
        'components.native-chat.composer.pastedImageNotBroughtBack',
        "This pasted image couldn't be brought back with this draft. Remove it, and paste it again if you still need it."
      )
    : t(
        'components.native-chat.composer.imageNotBroughtBack',
        "{{name}} couldn't be brought back with this draft. Attach it again or remove it.",
        { name: label }
      )
  const hint = pasted
    ? t('components.native-chat.composer.pastedImageNotKeptLabel', 'Not kept')
    : t('components.native-chat.composer.imageAttachAgainLabel', 'Attach again')
  return (
    <div className="relative h-14 max-w-40 shrink-0">
      <div
        role="img"
        aria-label={numberedLabel(number, explanation, t)}
        title={explanation}
        className="flex h-full items-center gap-2 rounded-md border border-dashed border-border bg-background px-2"
      >
        <ImageOff className="size-4 shrink-0 text-muted-foreground" />
        <div className="flex min-w-0 flex-col text-xs">
          <span className="truncate text-foreground">{label}</span>
          <span className="truncate text-muted-foreground">{hint}</span>
        </div>
        <ImageNumberBadge number={number} />
      </div>
      {onRemove ? <RemoveAttachmentButton onRemove={() => onRemove(id)} /> : null}
    </div>
  )
}
