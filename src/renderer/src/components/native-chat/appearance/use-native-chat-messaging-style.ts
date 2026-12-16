import { useAppStoreKey } from '@/store/use-app-store-keys'

export function useNativeChatMessagingStyle(): boolean {
  return useAppStoreKey(
    'settings',
    (value) => value?.nativeChatAppearance?.messageStyle === 'messaging'
  )
}
