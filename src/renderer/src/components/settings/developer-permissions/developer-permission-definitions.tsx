import type { ReactNode } from 'react'
import {
  Accessibility,
  Bluetooth,
  Camera,
  HardDrive,
  Mic,
  MonitorUp,
  Network,
  Usb,
  Workflow
} from 'lucide-react'
import type { DeveloperPermissionId } from '../../../../../shared/app-lifecycle/permissions/developer-permissions-types'
import { translate } from '@/i18n/i18n'

export type DeveloperPermissionDefinition = {
  id: DeveloperPermissionId
  label: string
  description: string
  actionLabel: string
  icon: ReactNode
}

export const DEVELOPER_PERMISSION_DEFINITIONS: DeveloperPermissionDefinition[] = [
  {
    id: 'microphone',
    get label() {
      return translate('auto.components.settings.DeveloperPermissionsPane.16381e040a', 'Microphone')
    },
    get description() {
      return translate(
        'auto.components.settings.DeveloperPermissionsPane.cc8151d9fa',
        'Voice input, transcription, audio recording, sox, ffmpeg, and Whisper CLIs.'
      )
    },
    get actionLabel() {
      return translate('auto.components.settings.DeveloperPermissionsPane.actionRequest', 'Request')
    },
    icon: <Mic className="size-4" />
  },
  {
    id: 'camera',
    get label() {
      return translate('auto.components.settings.DeveloperPermissionsPane.e5b5f3d6b9', 'Camera')
    },
    get description() {
      return translate(
        'auto.components.settings.DeveloperPermissionsPane.550cfa3750',
        'Webcam capture and camera-driven local test apps.'
      )
    },
    get actionLabel() {
      return translate('auto.components.settings.DeveloperPermissionsPane.actionRequest', 'Request')
    },
    icon: <Camera className="size-4" />
  },
  {
    id: 'screen',
    get label() {
      return translate(
        'auto.components.settings.DeveloperPermissionsPane.515baa0f5c',
        'Screen recording'
      )
    },
    get description() {
      return translate(
        'auto.components.settings.DeveloperPermissionsPane.0639db5496',
        'Screenshot, visual automation, and UI inspection tools.'
      )
    },
    get actionLabel() {
      return translate(
        'auto.components.settings.DeveloperPermissionsPane.b8cd05701d',
        'Open settings'
      )
    },
    icon: <MonitorUp className="size-4" />
  },
  {
    id: 'accessibility',
    get label() {
      return translate(
        'auto.components.settings.DeveloperPermissionsPane.5b2f22ca2d',
        'Accessibility'
      )
    },
    get description() {
      return translate(
        'auto.components.settings.DeveloperPermissionsPane.9f35980756',
        'Keystroke injection, window control, and UI automation tools.'
      )
    },
    get actionLabel() {
      return translate('auto.components.settings.DeveloperPermissionsPane.actionRequest', 'Request')
    },
    icon: <Accessibility className="size-4" />
  },
  {
    id: 'full-disk-access',
    get label() {
      return translate(
        'auto.components.settings.DeveloperPermissionsPane.c566bca278',
        'Full Disk Access'
      )
    },
    get description() {
      return translate(
        'auto.components.settings.DeveloperPermissionsPane.7ca17b62c8',
        "macOS names Orca when the agents it runs read other apps' data, because Orca is the responsible process for terminal commands. Grant this to Orca to reduce those prompts. Then quit and reopen Orca."
      )
    },
    get actionLabel() {
      return translate(
        'auto.components.settings.DeveloperPermissionsPane.b8cd05701d',
        'Open settings'
      )
    },
    icon: <HardDrive className="size-4" />
  },
  {
    id: 'automation',
    get label() {
      return translate('auto.components.settings.DeveloperPermissionsPane.e119f0d66b', 'Automation')
    },
    get description() {
      return translate(
        'auto.components.settings.DeveloperPermissionsPane.4a73f5217a',
        'Apple Events for scripts that control other local apps.'
      )
    },
    get actionLabel() {
      return translate(
        'auto.components.settings.DeveloperPermissionsPane.28350e590b',
        'Trigger prompt'
      )
    },
    icon: <Workflow className="size-4" />
  },
  {
    id: 'local-network',
    get label() {
      return translate(
        'auto.components.settings.DeveloperPermissionsPane.78b1e0b9d4',
        'Local network'
      )
    },
    get description() {
      return translate(
        'auto.components.settings.DeveloperPermissionsPane.f903bf20b5',
        "Allows terminals and development tools to connect to services on your local network. macOS does not report this permission's current status to Orca."
      )
    },
    get actionLabel() {
      return translate(
        'auto.components.settings.DeveloperPermissionsPane.e2596159f6',
        'Request access'
      )
    },
    icon: <Network className="size-4" />
  },
  {
    id: 'usb',
    get label() {
      return translate(
        'auto.components.settings.DeveloperPermissionsPane.91f887e323',
        'USB devices'
      )
    },
    get description() {
      return translate(
        'auto.components.settings.DeveloperPermissionsPane.dfbc12c8c8',
        'Hardware debugging and device tools that talk to USB devices.'
      )
    },
    get actionLabel() {
      return translate(
        'auto.components.settings.DeveloperPermissionsPane.b8cd05701d',
        'Open settings'
      )
    },
    icon: <Usb className="size-4" />
  },
  {
    id: 'bluetooth',
    get label() {
      return translate('auto.components.settings.DeveloperPermissionsPane.b2210b1b4f', 'Bluetooth')
    },
    get description() {
      return translate(
        'auto.components.settings.DeveloperPermissionsPane.4cfaa7e98a',
        'Bluetooth device tools and local hardware experiments.'
      )
    },
    get actionLabel() {
      return translate(
        'auto.components.settings.DeveloperPermissionsPane.b8cd05701d',
        'Open settings'
      )
    },
    icon: <Bluetooth className="size-4" />
  }
]
