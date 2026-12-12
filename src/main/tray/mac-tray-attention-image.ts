import { translateMain } from '../i18n/main-i18n'
import type { NativeImage } from 'electron'
import { composeTrayAttentionIcon, tintTrayTemplateForAttention } from './tray-attention-icon'

export function createMacTrayAttentionIcon(
  baseTrayImage: NativeImage,
  useLightGlyph: boolean
): NativeImage {
  const attentionImage = composeTrayAttentionIcon(
    tintTrayTemplateForAttention(baseTrayImage, useLightGlyph)
  )
  if (baseTrayImage.getScaleFactors().includes(2)) {
    // toBitmap reads 1x only; explicitly rebuild the 2x representation for Retina.
    const retinaAttentionImage = composeTrayAttentionIcon(
      tintTrayTemplateForAttention(baseTrayImage, useLightGlyph, 2)
    )
    attentionImage.addRepresentation({
      scaleFactor: 2,
      dataURL: retinaAttentionImage.toDataURL()
    })
  }
  attentionImage.setTemplateImage(false)
  return attentionImage
}

export function macTrayAttentionTooltip(devTooltip: string | null): string {
  return devTooltip !== null
    ? `${devTooltip} - ${translateMain('tray.activityWaitingSuffix', 'activity waiting')}`
    : translateMain('tray.activityWaiting', 'Orca - activity waiting')
}
