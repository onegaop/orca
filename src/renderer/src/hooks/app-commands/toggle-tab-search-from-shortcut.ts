import { useAppStore } from '@/store'

export function toggleTabSearchFromShortcut(): void {
  const store = useAppStore.getState()
  if (store.activeModal === 'tab-search') {
    store.closeModal()
    return
  }
  store.openModal('tab-search')
}
